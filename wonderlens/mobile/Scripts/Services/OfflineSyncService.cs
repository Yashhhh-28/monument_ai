using System;
using System.Collections;
using System.Collections.Generic;
using System.Text;
using UnityEngine;
using UnityEngine.Networking;
using SQLite;

namespace WonderLens.Services
{
    /// <summary>
    /// Offline-first data service using local SQLite cache + Supabase/Cloudinary sync.
    /// 
    /// Architecture:
    ///   Read path:  SQLite cache → Supabase REST (if online) → cache write
    ///   Write path: Queue locally → sync when reconnected
    ///   Media:      Cloudinary CDN URLs (signed 24h) cached locally after first download
    /// </summary>
    public class OfflineSyncService : MonoBehaviour
    {
        public static OfflineSyncService Instance { get; private set; }

        private SQLiteConnection _db;
        private const string DB_NAME = "wonderlens_cache.db";
        private List<SyncQueueItem> _syncQueue = new();
        private bool _isSyncing = false;

        // ─── SQLite Table Models ───────────────────────────────────────────────────

        [Table("monuments_cache")]
        public class MonumentCache
        {
            [PrimaryKey] public string id { get; set; }
            public string name { get; set; }
            public string country { get; set; }
            public string city { get; set; }
            public string description { get; set; }
            public string historical_period { get; set; }
            public int year_built { get; set; }
            public string fun_facts_json { get; set; }
            public string thumbnail_url { get; set; }          // Cloudinary optimized URL
            public string thumbnail_placeholder_url { get; set; } // 20px blur placeholder
            public string model_3d_url { get; set; }           // Cloudinary signed URL (raw)
            public string narrations_json { get; set; }        // { "en": "signed_url", ... }
            public string panorama_url { get; set; }           // Cloudinary 2K panorama URL
            public string pack_download_url { get; set; }      // Cloudinary signed pack URL
            public string pack_checksum { get; set; }
            public int pack_version { get; set; }
            public long url_expires_at { get; set; }           // Unix timestamp — when Cloudinary signed URLs expire
            public double latitude { get; set; }
            public double longitude { get; set; }
            public int xp_reward { get; set; }
            public string status { get; set; }
            public long cached_at { get; set; }
        }

        [Table("downloaded_assets")]
        public class DownloadedAsset
        {
            [PrimaryKey, AutoIncrement] public int id { get; set; }
            public string monument_id { get; set; }
            public string asset_type { get; set; }   // "model_3d", "narration", "panorama", "thumbnail"
            public string language { get; set; }
            public string local_path { get; set; }   // Application.persistentDataPath relative
            public string cloudinary_public_id { get; set; }
            public int asset_version { get; set; }   // Incremented when re-uploaded to Cloudinary
            public long downloaded_at { get; set; }
            public long file_size_bytes { get; set; }
        }

        [Table("sync_queue")]
        public class SyncQueueItem
        {
            [PrimaryKey, AutoIncrement] public int id { get; set; }
            public string action { get; set; }     // "xp_award", "experience_save", "chat_message"
            public string payload_json { get; set; }
            public long queued_at { get; set; }
            public int retry_count { get; set; }
        }

        [Table("user_cache")]
        public class UserCache
        {
            [PrimaryKey] public string id { get; set; }
            public int xp { get; set; }
            public int level { get; set; }
            public int streak { get; set; }
            public string explored_ids_json { get; set; }
            public long last_synced_at { get; set; }
        }

        // ─── Lifecycle ────────────────────────────────────────────────────────────

        private void Awake()
        {
            if (Instance != null && Instance != this) { Destroy(gameObject); return; }
            Instance = this;
            DontDestroyOnLoad(gameObject);
        }

        private void Start()
        {
            InitDatabase();
            NetworkManager.OnNetworkStatusChanged += OnNetworkStatusChanged;
        }

        private void InitDatabase()
        {
            var dbPath = System.IO.Path.Combine(Application.persistentDataPath, DB_NAME);
            _db = new SQLiteConnection(dbPath);
            _db.CreateTable<MonumentCache>();
            _db.CreateTable<DownloadedAsset>();
            _db.CreateTable<SyncQueueItem>();
            _db.CreateTable<UserCache>();
            Debug.Log($"[OfflineSync] SQLite initialized: {dbPath}");
        }

        // ─── Monument Cache ────────────────────────────────────────────────────────

        /// <summary>
        /// Fetch monument with offline-first strategy + Cloudinary URL refresh.
        /// If cached Cloudinary signed URLs are about to expire, triggers a refresh.
        /// </summary>
        public IEnumerator GetMonument(string monumentId, Action<MonumentCache> callback)
        {
            var cached = _db.Find<MonumentCache>(monumentId);
            var now = DateTimeOffset.UtcNow.ToUnixTimeSeconds();
            bool cacheValid = cached != null && (now - cached.cached_at) < 86400; // 24h data TTL
            bool urlsValid  = cached != null && cached.url_expires_at > (now + 3600); // 1h buffer

            // Return from cache if both data and URLs are valid
            if (cacheValid && urlsValid)
            {
                Debug.Log($"[OfflineSync] Cache hit (URLs valid): {monumentId}");
                callback?.Invoke(cached);
                yield break;
            }

            // Serve stale cache while offline
            if (!NetworkManager.Instance.IsOnline)
            {
                Debug.LogWarning($"[OfflineSync] Offline — serving stale cache for: {monumentId}");
                callback?.Invoke(cached);
                yield break;
            }

            // Fetch fresh data + Cloudinary URLs from WonderLens backend API
            // The backend generates signed Cloudinary URLs with 24h expiry on each request
            var url = $"{AppConfig.ApiBaseUrl}/monuments/{monumentId}";
            using var request = UnityWebRequest.Get(url);
            request.SetRequestHeader("Authorization", $"Bearer {SupabaseAuthService.Instance.AccessToken}");
            request.SetRequestHeader("Content-Type", "application/json");

            yield return request.SendWebRequest();

            if (request.result != UnityWebRequest.Result.Success)
            {
                Debug.LogWarning($"[OfflineSync] Fetch failed: {request.error}");
                callback?.Invoke(cached); // Fallback to stale
                yield break;
            }

            var monument = ParseMonumentFromApiResponse(request.downloadHandler.text);
            if (monument != null)
            {
                monument.cached_at = now;
                // Cloudinary signed URLs are 24h; store expiry for refresh logic
                monument.url_expires_at = now + 86400;
                _db.InsertOrReplace(monument);
                callback?.Invoke(monument);
            }
        }

        /// <summary>
        /// Bulk cache monuments for offline use (called after offline pack sync).
        /// </summary>
        public void CacheMonuments(List<MonumentCache> monuments)
        {
            var now = DateTimeOffset.UtcNow.ToUnixTimeSeconds();
            foreach (var m in monuments)
            {
                m.cached_at = now;
                m.url_expires_at = now + 86400;
                _db.InsertOrReplace(m);
            }
            Debug.Log($"[OfflineSync] Cached {monuments.Count} monuments to SQLite");
        }

        // ─── Cloudinary Asset Download & Cache ────────────────────────────────────

        /// <summary>
        /// Download a Cloudinary asset (model, narration, panorama) to local storage.
        /// Checks local copy first — only re-downloads if version changed.
        /// </summary>
        public IEnumerator DownloadAsset(
            string monumentId,
            string assetType,
            string language,
            string cloudinaryUrl,
            string cloudinaryPublicId,
            int assetVersion,
            Action<string> onComplete,
            Action<float> onProgress = null)
        {
            // Check if already downloaded at current version
            var existing = _db.Table<DownloadedAsset>()
                .Where(a => a.monument_id == monumentId
                         && a.asset_type == assetType
                         && a.language == language
                         && a.asset_version == assetVersion)
                .FirstOrDefault();

            if (existing != null && System.IO.File.Exists(existing.local_path))
            {
                Debug.Log($"[OfflineSync] Asset already downloaded: {assetType}/{language} v{assetVersion}");
                onComplete?.Invoke(existing.local_path);
                yield break;
            }

            if (!NetworkManager.Instance.IsOnline)
            {
                // Return old version if available
                var oldVersion = _db.Table<DownloadedAsset>()
                    .Where(a => a.monument_id == monumentId && a.asset_type == assetType && a.language == language)
                    .FirstOrDefault();

                if (oldVersion != null && System.IO.File.Exists(oldVersion.local_path))
                {
                    Debug.LogWarning($"[OfflineSync] Offline — using old v{oldVersion.asset_version}");
                    onComplete?.Invoke(oldVersion.local_path);
                }
                else
                {
                    onComplete?.Invoke(null);
                }
                yield break;
            }

            // Download from Cloudinary CDN
            using var request = UnityWebRequest.Get(cloudinaryUrl);
            request.downloadHandler = new DownloadHandlerBuffer();

            var asyncOp = request.SendWebRequest();
            while (!asyncOp.isDone)
            {
                onProgress?.Invoke(request.downloadProgress);
                yield return null;
            }

            if (request.result != UnityWebRequest.Result.Success)
            {
                Debug.LogError($"[OfflineSync] Download failed for {assetType}: {request.error}");
                onComplete?.Invoke(null);
                yield break;
            }

            // Determine extension from asset type
            string ext = assetType switch
            {
                "model_3d"  => ".glb",
                "narration" => ".mp3",
                "panorama"  => ".jpg",
                "thumbnail" => ".webp",
                _           => ".bin",
            };

            string langSuffix = string.IsNullOrEmpty(language) || language == "en" ? "" : $"_{language}";
            string fileName = $"{monumentId}_{assetType}{langSuffix}_v{assetVersion}{ext}";
            string localPath = System.IO.Path.Combine(Application.persistentDataPath, "assets", fileName);

            // Ensure directory exists
            System.IO.Directory.CreateDirectory(System.IO.Path.GetDirectoryName(localPath));
            System.IO.File.WriteAllBytes(localPath, request.downloadHandler.data);

            // Remove old version record
            _db.Table<DownloadedAsset>()
               .Delete(a => a.monument_id == monumentId && a.asset_type == assetType && a.language == language);

            // Record new download
            _db.Insert(new DownloadedAsset
            {
                monument_id = monumentId,
                asset_type = assetType,
                language = language ?? "en",
                local_path = localPath,
                cloudinary_public_id = cloudinaryPublicId,
                asset_version = assetVersion,
                downloaded_at = DateTimeOffset.UtcNow.ToUnixTimeSeconds(),
                file_size_bytes = request.downloadHandler.data.LongLength,
            });

            Debug.Log($"[OfflineSync] Downloaded {assetType} ({request.downloadHandler.data.Length / 1024}KB): {localPath}");
            onComplete?.Invoke(localPath);
        }

        /// <summary>
        /// Get local path for a downloaded asset, or null if not downloaded.
        /// </summary>
        public string GetLocalAssetPath(string monumentId, string assetType, string language = "en")
        {
            var record = _db.Table<DownloadedAsset>()
                .Where(a => a.monument_id == monumentId && a.asset_type == assetType && a.language == language)
                .FirstOrDefault();

            if (record != null && System.IO.File.Exists(record.local_path))
                return record.local_path;

            return null;
        }

        /// <summary>
        /// Get the best URL for an asset — local file path if downloaded, otherwise Cloudinary URL.
        /// </summary>
        public string GetAssetUrl(string monumentId, string assetType, string cloudinaryUrl, string language = "en")
        {
            var localPath = GetLocalAssetPath(monumentId, assetType, language);
            return localPath != null ? $"file://{localPath}" : cloudinaryUrl;
        }

        // ─── Sync Queue ────────────────────────────────────────────────────────────

        /// <summary>
        /// Queue an action to sync when internet is available.
        /// </summary>
        public void QueueAction(string action, object payload)
        {
            var item = new SyncQueueItem
            {
                action = action,
                payload_json = JsonUtility.ToJson(payload),
                queued_at = DateTimeOffset.UtcNow.ToUnixTimeSeconds(),
                retry_count = 0,
            };
            _db.Insert(item);

            if (NetworkManager.Instance.IsOnline && !_isSyncing)
                StartCoroutine(ProcessSyncQueue());
        }

        private void OnNetworkStatusChanged(bool isOnline)
        {
            if (isOnline && !_isSyncing)
            {
                Debug.Log("[OfflineSync] Network restored — flushing sync queue");
                StartCoroutine(ProcessSyncQueue());
            }
        }

        private IEnumerator ProcessSyncQueue()
        {
            if (_isSyncing) yield break;
            _isSyncing = true;

            var pending = _db.Table<SyncQueueItem>()
                             .Where(q => q.retry_count < 3)
                             .OrderBy(q => q.queued_at)
                             .ToList();

            Debug.Log($"[OfflineSync] Processing {pending.Count} queued actions");

            foreach (var item in pending)
                yield return StartCoroutine(SyncItem(item));

            _isSyncing = false;
        }

        private IEnumerator SyncItem(SyncQueueItem item)
        {
            string url = item.action switch
            {
                "xp_award"        => $"{AppConfig.ApiBaseUrl}/gamification/xp",
                "experience_save" => $"{AppConfig.ApiBaseUrl}/experiences",
                "chat_message"    => $"{AppConfig.ApiBaseUrl}/chat",
                _                 => null,
            };

            if (url == null) { _db.Delete(item); yield break; }

            using var request = new UnityWebRequest(url, "POST");
            request.uploadHandler   = new UploadHandlerRaw(Encoding.UTF8.GetBytes(item.payload_json));
            request.downloadHandler = new DownloadHandlerBuffer();
            request.SetRequestHeader("Content-Type", "application/json");
            request.SetRequestHeader("Authorization", $"Bearer {SupabaseAuthService.Instance.AccessToken}");

            yield return request.SendWebRequest();

            if (request.result == UnityWebRequest.Result.Success)
            {
                _db.Delete(item);
                Debug.Log($"[OfflineSync] Synced: {item.action}");
            }
            else
            {
                item.retry_count++;
                _db.Update(item);
                Debug.LogWarning($"[OfflineSync] Sync failed ({item.retry_count}/3): {item.action}");
            }
        }

        // ─── User Cache ────────────────────────────────────────────────────────────

        public UserCache GetCachedUser(string userId) => _db.Find<UserCache>(userId);

        public void UpdateCachedUserXP(string userId, int xpDelta)
        {
            var user = _db.Find<UserCache>(userId);
            if (user != null) { user.xp += xpDelta; _db.Update(user); }
        }

        public void CacheUser(UserCache user)
        {
            user.last_synced_at = DateTimeOffset.UtcNow.ToUnixTimeSeconds();
            _db.InsertOrReplace(user);
        }

        // ─── Cache Management ──────────────────────────────────────────────────────

        public void ClearExpiredCache(int maxAgeDays = 7)
        {
            var cutoff = DateTimeOffset.UtcNow.AddDays(-maxAgeDays).ToUnixTimeSeconds();
            _db.Execute("DELETE FROM monuments_cache WHERE cached_at < ?", cutoff);
        }

        /// <summary>
        /// Remove all downloaded assets for a monument (free up storage space).
        /// </summary>
        public void ClearDownloadedAssets(string monumentId)
        {
            var records = _db.Table<DownloadedAsset>()
                .Where(a => a.monument_id == monumentId)
                .ToList();

            foreach (var r in records)
            {
                if (System.IO.File.Exists(r.local_path))
                    System.IO.File.Delete(r.local_path);
            }

            _db.Table<DownloadedAsset>().Delete(a => a.monument_id == monumentId);
            Debug.Log($"[OfflineSync] Cleared downloaded assets for: {monumentId}");
        }

        public long GetCacheSizeBytes()
        {
            var dbInfo = new System.IO.FileInfo(
                System.IO.Path.Combine(Application.persistentDataPath, DB_NAME));
            long dbSize = dbInfo.Exists ? dbInfo.Length : 0;

            // Also count downloaded asset files
            var assetsDir = System.IO.Path.Combine(Application.persistentDataPath, "assets");
            long assetSize = 0;
            if (System.IO.Directory.Exists(assetsDir))
            {
                foreach (var f in System.IO.Directory.GetFiles(assetsDir))
                    assetSize += new System.IO.FileInfo(f).Length;
            }

            return dbSize + assetSize;
        }

        // ─── JSON Parsing ──────────────────────────────────────────────────────────

        /// <summary>
        /// Parse a monument from the WonderLens API /monuments/:id response.
        /// The API now returns Cloudinary URLs in the media object.
        /// </summary>
        private MonumentCache ParseMonumentFromApiResponse(string json)
        {
            try
            {
                // Use Newtonsoft.Json or a lightweight approach
                // Here we rely on the API's offline sync endpoint which returns a flat structure
                // compatible with the MonumentCache model
                return JsonUtility.FromJson<MonumentCache>(json);
            }
            catch (Exception e)
            {
                Debug.LogWarning($"[OfflineSync] JSON parse error: {e.Message}");
                return null;
            }
        }

        private void OnDestroy()
        {
            _db?.Close();
            NetworkManager.OnNetworkStatusChanged -= OnNetworkStatusChanged;
        }
    }
}
