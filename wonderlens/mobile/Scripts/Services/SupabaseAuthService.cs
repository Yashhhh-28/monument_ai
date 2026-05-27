using System;
using System.Collections;
using System.Collections.Generic;
using System.Text;
using UnityEngine;
using UnityEngine.Networking;

namespace WonderLens.Services
{
    /// <summary>
    /// Supabase authentication service for Unity.
    /// Replaces Firebase Auth with Supabase Auth REST API.
    /// Handles: email/password login, Google OAuth (via deep link), session persistence,
    /// JWT refresh, profile sync, and guest mode.
    /// </summary>
    public class SupabaseAuthService : MonoBehaviour
    {
        // ─── Constants ───────────────────────────────────────────────────────────
        private const string SUPABASE_URL_KEY = "supabase_url";
        private const string SUPABASE_ANON_KEY_KEY = "supabase_anon_key";
        private const string ACCESS_TOKEN_KEY = "sb_access_token";
        private const string REFRESH_TOKEN_KEY = "sb_refresh_token";
        private const string USER_PROFILE_KEY = "sb_user_profile";

        // ─── Properties ──────────────────────────────────────────────────────────
        public static SupabaseAuthService Instance { get; private set; }
        public bool IsAuthenticated => !string.IsNullOrEmpty(AccessToken);
        public string AccessToken { get; private set; }
        public string UserId { get; private set; }
        public UserProfile CurrentUser { get; private set; }

        private string _supabaseUrl;
        private string _supabaseAnonKey;
        private float _tokenRefreshInterval = 300f; // 5 minutes
        private Coroutine _refreshCoroutine;

        // ─── Events ──────────────────────────────────────────────────────────────
        public static event Action<UserProfile> OnSignedIn;
        public static event Action OnSignedOut;
        public static event Action<string> OnAuthError;
        public static event Action<UserProfile> OnProfileUpdated;

        // ─── Lifecycle ───────────────────────────────────────────────────────────
        private void Awake()
        {
            if (Instance != null && Instance != this)
            {
                Destroy(gameObject);
                return;
            }
            Instance = this;
            DontDestroyOnLoad(gameObject);
        }

        private void Start()
        {
            _supabaseUrl = AppConfig.SupabaseUrl;
            _supabaseAnonKey = AppConfig.SupabaseAnonKey;
            RestoreSession();
        }

        // ─── Session Management ──────────────────────────────────────────────────

        private void RestoreSession()
        {
            AccessToken = PlayerPrefs.GetString(ACCESS_TOKEN_KEY, null);
            var refreshToken = PlayerPrefs.GetString(REFRESH_TOKEN_KEY, null);
            var profileJson = PlayerPrefs.GetString(USER_PROFILE_KEY, null);

            if (!string.IsNullOrEmpty(AccessToken) && !string.IsNullOrEmpty(refreshToken))
            {
                if (!string.IsNullOrEmpty(profileJson))
                {
                    CurrentUser = JsonUtility.FromJson<UserProfile>(profileJson);
                    UserId = CurrentUser?.id;
                    EventBus.Publish(EventBus.USER_SIGNED_IN, CurrentUser);
                    OnSignedIn?.Invoke(CurrentUser);
                }

                // Proactively refresh token
                StartCoroutine(RefreshToken(refreshToken));
            }
        }

        private void PersistSession(string accessToken, string refreshToken, UserProfile profile)
        {
            AccessToken = accessToken;
            UserId = profile?.id;
            CurrentUser = profile;
            PlayerPrefs.SetString(ACCESS_TOKEN_KEY, accessToken);
            PlayerPrefs.SetString(REFRESH_TOKEN_KEY, refreshToken);
            PlayerPrefs.SetString(USER_PROFILE_KEY, JsonUtility.ToJson(profile));
            PlayerPrefs.Save();

            // Start auto-refresh
            if (_refreshCoroutine != null) StopCoroutine(_refreshCoroutine);
            _refreshCoroutine = StartCoroutine(AutoRefreshToken(refreshToken));
        }

        // ─── Sign In ─────────────────────────────────────────────────────────────

        public void SignInWithEmailPassword(string email, string password,
            Action<UserProfile> onSuccess, Action<string> onError)
        {
            StartCoroutine(DoSignIn(email, password, onSuccess, onError));
        }

        private IEnumerator DoSignIn(string email, string password,
            Action<UserProfile> onSuccess, Action<string> onError)
        {
            var url = $"{_supabaseUrl}/auth/v1/token?grant_type=password";
            var body = JsonUtility.ToJson(new { email, password });
            var request = new UnityWebRequest(url, "POST");
            request.uploadHandler = new UploadHandlerRaw(Encoding.UTF8.GetBytes(body));
            request.downloadHandler = new DownloadHandlerBuffer();
            request.SetRequestHeader("Content-Type", "application/json");
            request.SetRequestHeader("apikey", _supabaseAnonKey);

            yield return request.SendWebRequest();

            if (request.result != UnityWebRequest.Result.Success)
            {
                var err = ParseSupabaseError(request.downloadHandler.text);
                onError?.Invoke(err);
                OnAuthError?.Invoke(err);
                yield break;
            }

            var authData = JsonUtility.FromJson<SupabaseAuthResponse>(request.downloadHandler.text);
            yield return StartCoroutine(FetchAndSetProfile(authData, onSuccess, onError));
        }

        // ─── Google OAuth ─────────────────────────────────────────────────────────

        public void SignInWithGoogle()
        {
            var redirectUrl = Uri.EscapeDataString("wonderlens://auth/callback");
            var authUrl = $"{_supabaseUrl}/auth/v1/authorize?provider=google&redirect_to={redirectUrl}";
            Application.OpenURL(authUrl);
            // Deep link callback handled by AppManager.HandleDeepLink
        }

        public void HandleOAuthCallback(string code)
        {
            StartCoroutine(ExchangeOAuthCode(code));
        }

        private IEnumerator ExchangeOAuthCode(string code)
        {
            var url = $"{_supabaseUrl}/auth/v1/token?grant_type=pkce";
            var body = JsonUtility.ToJson(new { auth_code = code });
            var request = new UnityWebRequest(url, "POST");
            request.uploadHandler = new UploadHandlerRaw(Encoding.UTF8.GetBytes(body));
            request.downloadHandler = new DownloadHandlerBuffer();
            request.SetRequestHeader("Content-Type", "application/json");
            request.SetRequestHeader("apikey", _supabaseAnonKey);

            yield return request.SendWebRequest();

            if (request.result != UnityWebRequest.Result.Success)
            {
                var err = ParseSupabaseError(request.downloadHandler.text);
                OnAuthError?.Invoke(err);
                yield break;
            }

            var authData = JsonUtility.FromJson<SupabaseAuthResponse>(request.downloadHandler.text);
            yield return StartCoroutine(FetchAndSetProfile(authData, null, null));
        }

        // ─── Token Refresh ────────────────────────────────────────────────────────

        private IEnumerator RefreshToken(string refreshToken)
        {
            var url = $"{_supabaseUrl}/auth/v1/token?grant_type=refresh_token";
            var body = JsonUtility.ToJson(new { refresh_token = refreshToken });
            var request = new UnityWebRequest(url, "POST");
            request.uploadHandler = new UploadHandlerRaw(Encoding.UTF8.GetBytes(body));
            request.downloadHandler = new DownloadHandlerBuffer();
            request.SetRequestHeader("Content-Type", "application/json");
            request.SetRequestHeader("apikey", _supabaseAnonKey);

            yield return request.SendWebRequest();

            if (request.result == UnityWebRequest.Result.Success)
            {
                var authData = JsonUtility.FromJson<SupabaseAuthResponse>(request.downloadHandler.text);
                if (!string.IsNullOrEmpty(authData.access_token))
                {
                    AccessToken = authData.access_token;
                    PlayerPrefs.SetString(ACCESS_TOKEN_KEY, authData.access_token);
                    PlayerPrefs.SetString(REFRESH_TOKEN_KEY, authData.refresh_token);
                    PlayerPrefs.Save();
                    Debug.Log("[SupabaseAuth] Token refreshed");
                }
            }
        }

        private IEnumerator AutoRefreshToken(string refreshToken)
        {
            while (true)
            {
                yield return new WaitForSeconds(_tokenRefreshInterval);
                yield return StartCoroutine(RefreshToken(refreshToken));
            }
        }

        // ─── Profile ─────────────────────────────────────────────────────────────

        private IEnumerator FetchAndSetProfile(SupabaseAuthResponse authData,
            Action<UserProfile> onSuccess, Action<string> onError)
        {
            if (string.IsNullOrEmpty(authData.access_token))
            {
                onError?.Invoke("Invalid auth response");
                yield break;
            }

            // Fetch profile from users table via REST API
            var url = $"{_supabaseUrl}/rest/v1/users?id=eq.{authData.user.id}&select=*";
            var request = UnityWebRequest.Get(url);
            request.SetRequestHeader("apikey", _supabaseAnonKey);
            request.SetRequestHeader("Authorization", $"Bearer {authData.access_token}");

            yield return request.SendWebRequest();

            UserProfile profile = null;
            if (request.result == UnityWebRequest.Result.Success)
            {
                var json = request.downloadHandler.text;
                // Parse array response
                if (json.StartsWith("[") && json.Length > 2)
                {
                    var inner = json.Substring(1, json.Length - 2);
                    profile = JsonUtility.FromJson<UserProfile>(inner);
                }
            }

            if (profile == null)
            {
                // Auto-create profile
                profile = new UserProfile
                {
                    id = authData.user.id,
                    email = authData.user.email,
                    display_name = authData.user.email?.Split('@')[0] ?? "Explorer",
                    role = "user",
                    xp = 0,
                    level = 1,
                    streak = 0,
                };

                yield return StartCoroutine(CreateProfile(profile, authData.access_token));
            }

            PersistSession(authData.access_token, authData.refresh_token, profile);
            EventBus.Publish(EventBus.USER_SIGNED_IN, profile);
            OnSignedIn?.Invoke(profile);
            onSuccess?.Invoke(profile);
        }

        private IEnumerator CreateProfile(UserProfile profile, string accessToken)
        {
            var url = $"{_supabaseUrl}/rest/v1/users";
            var body = JsonUtility.ToJson(profile);
            var request = new UnityWebRequest(url, "POST");
            request.uploadHandler = new UploadHandlerRaw(Encoding.UTF8.GetBytes(body));
            request.downloadHandler = new DownloadHandlerBuffer();
            request.SetRequestHeader("Content-Type", "application/json");
            request.SetRequestHeader("apikey", _supabaseAnonKey);
            request.SetRequestHeader("Authorization", $"Bearer {accessToken}");
            request.SetRequestHeader("Prefer", "return=representation");

            yield return request.SendWebRequest();
            if (request.result != UnityWebRequest.Result.Success)
            {
                Debug.LogWarning($"[SupabaseAuth] Profile creation warning: {request.downloadHandler.text}");
            }
        }

        // ─── Sign Out ─────────────────────────────────────────────────────────────

        public void SignOut()
        {
            if (_refreshCoroutine != null) StopCoroutine(_refreshCoroutine);

            AccessToken = null;
            UserId = null;
            CurrentUser = null;
            PlayerPrefs.DeleteKey(ACCESS_TOKEN_KEY);
            PlayerPrefs.DeleteKey(REFRESH_TOKEN_KEY);
            PlayerPrefs.DeleteKey(USER_PROFILE_KEY);
            PlayerPrefs.Save();

            EventBus.Publish(EventBus.USER_SIGNED_OUT, null);
            OnSignedOut?.Invoke();
        }

        // ─── Guest Mode ───────────────────────────────────────────────────────────

        public void ContinueAsGuest()
        {
            CurrentUser = new UserProfile
            {
                id = "guest-" + SystemInfo.deviceUniqueIdentifier,
                display_name = "Guest Explorer",
                role = "user",
                xp = 0,
                level = 1,
                streak = 0,
            };
            EventBus.Publish(EventBus.USER_SIGNED_IN, CurrentUser);
            OnSignedIn?.Invoke(CurrentUser);
        }

        // ─── Helpers ─────────────────────────────────────────────────────────────

        private string ParseSupabaseError(string json)
        {
            try
            {
                var err = JsonUtility.FromJson<SupabaseError>(json);
                return err.error_description ?? err.msg ?? err.message ?? "Authentication failed";
            }
            catch { return "Authentication failed. Please try again."; }
        }

        // ─── DTOs ─────────────────────────────────────────────────────────────────

        [Serializable]
        public class SupabaseAuthResponse
        {
            public string access_token;
            public string refresh_token;
            public int expires_in;
            public SupabaseUser user;
        }

        [Serializable]
        public class SupabaseUser
        {
            public string id;
            public string email;
        }

        [Serializable]
        public class SupabaseError
        {
            public string error;
            public string error_description;
            public string message;
            public string msg;
        }

        [Serializable]
        public class UserProfile
        {
            public string id;
            public string email;
            public string display_name;
            public string photo_url;
            public string role;
            public int xp;
            public int level;
            public int streak;
            public string language;
            public string country;
        }
    }
}
