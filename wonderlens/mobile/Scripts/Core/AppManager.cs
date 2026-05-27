using System;
using System.Collections.Generic;
using UnityEngine;

namespace WonderLens.Core
{
    /// <summary>
    /// Central application manager — singleton that persists across scenes.
    /// Manages app-wide state, scene transitions, and service initialization.
    /// </summary>
    public class AppManager : MonoBehaviour
    {
        public static AppManager Instance { get; private set; }

        [Header("App Configuration")]
        [SerializeField] private string apiBaseUrl = "https://api.wonderlens.app/v1";
        [SerializeField] private bool enableOfflineMode = true;
        [SerializeField] private bool enableAnalytics = true;

        // Current app state
        public AppState CurrentState { get; private set; } = AppState.Initializing;
        public string CurrentUserId { get; private set; }
        public string AuthToken { get; private set; }
        public UserProfile CurrentUser { get; private set; }

        // Scene names
        public const string SCENE_SPLASH = "SplashScene";
        public const string SCENE_AUTH = "AuthScene";
        public const string SCENE_HOME = "HomeScene";
        public const string SCENE_SCAN = "ScanScene";
        public const string SCENE_AR = "ARExperienceScene";
        public const string SCENE_MAP = "MapScene";
        public const string SCENE_CHATBOT = "ChatbotScene";
        public const string SCENE_PROFILE = "ProfileScene";
        public const string SCENE_SETTINGS = "SettingsScene";
        public const string SCENE_DOWNLOAD = "DownloadScene";

        private void Awake()
        {
            // Singleton enforcement
            if (Instance != null && Instance != this)
            {
                Destroy(gameObject);
                return;
            }
            Instance = this;
            DontDestroyOnLoad(gameObject);

            InitializeServices();
        }

        private void InitializeServices()
        {
            // Initialize core services
            ServiceLocator.Register<NetworkManager>(FindObjectOfType<NetworkManager>() ?? gameObject.AddComponent<NetworkManager>());
            ServiceLocator.Register<CacheManager>(FindObjectOfType<CacheManager>() ?? gameObject.AddComponent<CacheManager>());
            ServiceLocator.Register<OfflineService>(FindObjectOfType<OfflineService>() ?? gameObject.AddComponent<OfflineService>());

            Debug.Log("[AppManager] Services initialized");
        }

        public void SetAuthenticated(string userId, string token, UserProfile profile)
        {
            CurrentUserId = userId;
            AuthToken = token;
            CurrentUser = profile;
            CurrentState = AppState.Authenticated;

            PlayerPrefs.SetString("auth_token", token);
            PlayerPrefs.SetString("user_id", userId);
            PlayerPrefs.Save();

            EventBus.Publish(EventTypes.USER_AUTHENTICATED, profile);
        }

        public void SignOut()
        {
            CurrentUserId = null;
            AuthToken = null;
            CurrentUser = null;
            CurrentState = AppState.Unauthenticated;

            PlayerPrefs.DeleteKey("auth_token");
            PlayerPrefs.DeleteKey("user_id");

            EventBus.Publish(EventTypes.USER_SIGNED_OUT, null);
            SceneTransitionManager.LoadScene(SCENE_AUTH);
        }

        public string GetApiUrl(string path) => $"{apiBaseUrl}{path}";
        public bool IsAuthenticated => !string.IsNullOrEmpty(AuthToken);
    }

    public enum AppState { Initializing, Unauthenticated, Authenticated, Offline }

    /// <summary>Simple service locator for dependency injection in Unity</summary>
    public static class ServiceLocator
    {
        private static readonly Dictionary<Type, object> services = new Dictionary<Type, object>();

        public static void Register<T>(T service) where T : class
        {
            services[typeof(T)] = service;
        }

        public static T Get<T>() where T : class
        {
            if (services.TryGetValue(typeof(T), out var service))
                return service as T;
            throw new Exception($"Service {typeof(T).Name} not registered");
        }
    }
}
