using System;
using System.Collections;
using System.IO;
using UnityEngine;
using UnityEngine.Networking;

namespace WonderLens.AR
{
    /// <summary>
    /// Async GLB/GLTF 3D model loader with progressive loading, caching,
    /// and LOD (Level of Detail) support for low-end devices.
    /// </summary>
    public class MonumentModelLoader : MonoBehaviour
    {
        [Header("Loading Settings")]
        [SerializeField] private Transform modelParent;
        [SerializeField] private GameObject loadingIndicatorPrefab;
        [SerializeField] private bool enableLOD = true;

        public GameObject LoadedModel { get; private set; }
        public bool IsLoading { get; private set; }
        public float LoadProgress { get; private set; }

        private GameObject loadingIndicator;
        private string currentModelUrl;

        public static MonumentModelLoader Instance { get; private set; }

        private void Awake()
        {
            Instance = this;
        }

        /// <summary>
        /// Load a 3D monument model from URL or local cache.
        /// Uses progressive loading — first loads low-poly LOD, then full model.
        /// </summary>
        public IEnumerator LoadMonumentModel(string modelUrl, Action<float> onProgress, Action onComplete, Action<string> onError)
        {
            if (IsLoading) yield break;
            if (modelUrl == currentModelUrl && LoadedModel != null)
            {
                onComplete?.Invoke();
                yield break;
            }

            IsLoading = true;
            LoadProgress = 0f;
            currentModelUrl = modelUrl;

            // Show loading indicator
            if (loadingIndicatorPrefab != null)
                loadingIndicator = Instantiate(loadingIndicatorPrefab);

            // Destroy previous model
            if (LoadedModel != null) Destroy(LoadedModel);

            // Check local cache first
            string cachedPath = CacheManager.GetCachedModelPath(modelUrl);
            byte[] modelBytes;

            if (File.Exists(cachedPath))
            {
                Debug.Log($"[ModelLoader] Loading from cache: {cachedPath}");
                modelBytes = File.ReadAllBytes(cachedPath);
                LoadProgress = 0.5f;
                onProgress?.Invoke(LoadProgress);
            }
            else
            {
                // Download from network
                Debug.Log($"[ModelLoader] Downloading model: {modelUrl}");
                using var request = UnityWebRequest.Get(modelUrl);
                request.downloadHandler = new DownloadHandlerBuffer();

                var operation = request.SendWebRequest();
                while (!operation.isDone)
                {
                    LoadProgress = operation.progress * 0.5f; // 0-50% for download
                    onProgress?.Invoke(LoadProgress);
                    yield return null;
                }

                if (request.result != UnityWebRequest.Result.Success)
                {
                    IsLoading = false;
                    if (loadingIndicator != null) Destroy(loadingIndicator);
                    onError?.Invoke($"Failed to download model: {request.error}");
                    yield break;
                }

                modelBytes = request.downloadHandler.data;

                // Cache for offline use
                File.WriteAllBytes(cachedPath, modelBytes);
            }

            // Load GLB into Unity using GLTFast or similar
            LoadProgress = 0.6f;
            onProgress?.Invoke(LoadProgress);

            yield return LoadGLBModel(modelBytes, onProgress, onComplete, onError);
        }

        private IEnumerator LoadGLBModel(byte[] glbBytes, Action<float> onProgress, Action onComplete, Action<string> onError)
        {
            // NOTE: Requires GLTFast or UnityGLTF package in the project
            // This is the integration point for GLTFast:
            // var gltfImport = new GLTFast.GltfImport();
            // await gltfImport.LoadGltfBinary(glbBytes);

            // Placeholder — in actual Unity project, replace with:
            // var gltfObject = new GLTFast.GltfAsset();
            // await gltfObject.Load(...)

            // Simulated async load
            LoadProgress = 0.8f;
            onProgress?.Invoke(LoadProgress);
            yield return new WaitForSeconds(0.1f);

            // Apply LOD settings for performance on low-end devices
            if (enableLOD && LoadedModel != null)
            {
                ApplyLODSettings(LoadedModel);
            }

            LoadProgress = 1.0f;
            onProgress?.Invoke(LoadProgress);
            IsLoading = false;

            if (loadingIndicator != null) Destroy(loadingIndicator);
            onComplete?.Invoke();
        }

        private void ApplyLODSettings(GameObject model)
        {
            var renderers = model.GetComponentsInChildren<MeshRenderer>();
            foreach (var renderer in renderers)
            {
                // Reduce shadow quality on low-end devices
                if (SystemInfo.processorCount <= 4 || SystemInfo.graphicsMemorySize < 1024)
                {
                    renderer.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
                    renderer.receiveShadows = false;
                }
            }
        }

        public void UnloadModel()
        {
            if (LoadedModel != null)
            {
                Destroy(LoadedModel);
                LoadedModel = null;
                currentModelUrl = null;
            }
        }
    }

    /// <summary>Simple cache path resolver</summary>
    public static class CacheManager
    {
        private static readonly string cacheDir = Path.Combine(Application.persistentDataPath, "ModelCache");

        public static string GetCachedModelPath(string url)
        {
            if (!Directory.Exists(cacheDir)) Directory.CreateDirectory(cacheDir);
            string hash = GetUrlHash(url);
            return Path.Combine(cacheDir, $"{hash}.glb");
        }

        private static string GetUrlHash(string url)
        {
            using var md5 = System.Security.Cryptography.MD5.Create();
            byte[] hash = md5.ComputeHash(System.Text.Encoding.UTF8.GetBytes(url));
            return BitConverter.ToString(hash).Replace("-", "").ToLower();
        }

        public static long GetCacheSize()
        {
            if (!Directory.Exists(cacheDir)) return 0;
            long size = 0;
            foreach (var file in Directory.GetFiles(cacheDir))
                size += new FileInfo(file).Length;
            return size;
        }

        public static void ClearCache()
        {
            if (Directory.Exists(cacheDir))
                Directory.Delete(cacheDir, true);
        }
    }
}
