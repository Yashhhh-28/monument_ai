using System;
using System.Collections;
using System.Collections.Generic;
using System.Text;
using UnityEngine;
using UnityEngine.Networking;

namespace WonderLens.Core
{
    /// <summary>
    /// Centralized HTTP client for all API communication.
    /// Handles auth headers, retries, offline detection, and error parsing.
    /// </summary>
    public class NetworkManager : MonoBehaviour
    {
        private const int MAX_RETRIES = 3;
        private const float RETRY_DELAY = 1.5f;
        private const float TIMEOUT_SECONDS = 30f;

        public bool IsOnline { get; private set; } = true;

        public static NetworkManager Instance => ServiceLocator.Get<NetworkManager>();

        private void Start()
        {
            StartCoroutine(CheckConnectivityRoutine());
        }

        private IEnumerator CheckConnectivityRoutine()
        {
            while (true)
            {
                yield return new WaitForSeconds(10f);
                yield return CheckConnectivity();
            }
        }

        private IEnumerator CheckConnectivity()
        {
            using var request = UnityWebRequest.Head("https://www.google.com");
            request.timeout = 5;
            yield return request.SendWebRequest();
            bool wasOnline = IsOnline;
            IsOnline = request.result == UnityWebRequest.Result.Success;

            if (wasOnline != IsOnline)
            {
                EventBus.Publish(IsOnline ? EventTypes.NETWORK_CONNECTED : EventTypes.NETWORK_DISCONNECTED, null);
                Debug.Log($"[NetworkManager] Network status: {(IsOnline ? "Online" : "Offline")}");
            }
        }

        /// <summary>Generic GET request with automatic auth and retry</summary>
        public IEnumerator Get<T>(string endpoint, Action<T> onSuccess, Action<string> onError)
        {
            yield return SendRequest<T>(endpoint, "GET", null, onSuccess, onError);
        }

        /// <summary>Generic POST request with JSON body</summary>
        public IEnumerator Post<T>(string endpoint, object body, Action<T> onSuccess, Action<string> onError)
        {
            string json = JsonUtility.ToJson(body);
            yield return SendRequest<T>(endpoint, "POST", json, onSuccess, onError);
        }

        /// <summary>Upload image bytes to an endpoint</summary>
        public IEnumerator PostImage<T>(string endpoint, byte[] imageBytes, string fieldName,
            Action<T> onSuccess, Action<string> onError)
        {
            string url = AppManager.Instance.GetApiUrl(endpoint);
            var form = new WWWForm();
            form.AddBinaryData(fieldName, imageBytes, "scan.jpg", "image/jpeg");

            using var request = UnityWebRequest.Post(url, form);
            request.timeout = (int)TIMEOUT_SECONDS;
            AddAuthHeader(request);

            yield return request.SendWebRequest();
            HandleResponse(request, onSuccess, onError);
        }

        private IEnumerator SendRequest<T>(string endpoint, string method, string json,
            Action<T> onSuccess, Action<string> onError, int retryCount = 0)
        {
            if (!IsOnline)
            {
                onError?.Invoke("No internet connection");
                yield break;
            }

            string url = AppManager.Instance.GetApiUrl(endpoint);

            using var request = new UnityWebRequest(url, method);
            request.timeout = (int)TIMEOUT_SECONDS;
            request.downloadHandler = new DownloadHandlerBuffer();
            AddAuthHeader(request);

            if (!string.IsNullOrEmpty(json))
            {
                byte[] bodyRaw = Encoding.UTF8.GetBytes(json);
                request.uploadHandler = new UploadHandlerRaw(bodyRaw);
                request.SetRequestHeader("Content-Type", "application/json");
            }

            yield return request.SendWebRequest();

            if (request.result == UnityWebRequest.Result.ConnectionError && retryCount < MAX_RETRIES)
            {
                Debug.LogWarning($"[NetworkManager] Request failed, retry {retryCount + 1}/{MAX_RETRIES}: {endpoint}");
                yield return new WaitForSeconds(RETRY_DELAY * (retryCount + 1));
                yield return SendRequest<T>(endpoint, method, json, onSuccess, onError, retryCount + 1);
                yield break;
            }

            HandleResponse(request, onSuccess, onError);
        }

        private void HandleResponse<T>(UnityWebRequest request, Action<T> onSuccess, Action<string> onError)
        {
            if (request.result == UnityWebRequest.Result.Success)
            {
                try
                {
                    var wrapper = JsonUtility.FromJson<ApiResponse<T>>(request.downloadHandler.text);
                    if (wrapper.success)
                        onSuccess?.Invoke(wrapper.data);
                    else
                        onError?.Invoke(wrapper.error ?? "Unknown error");
                }
                catch (Exception e)
                {
                    onError?.Invoke($"Parse error: {e.Message}");
                }
            }
            else
            {
                string errorMsg = $"HTTP {request.responseCode}: {request.error}";
                Debug.LogError($"[NetworkManager] {errorMsg}");
                onError?.Invoke(errorMsg);
            }
        }

        private void AddAuthHeader(UnityWebRequest request)
        {
            if (AppManager.Instance?.IsAuthenticated == true)
            {
                request.SetRequestHeader("Authorization", $"Bearer {AppManager.Instance.AuthToken}");
            }
        }
    }

    [Serializable]
    public class ApiResponse<T>
    {
        public bool success;
        public T data;
        public string error;
    }
}
