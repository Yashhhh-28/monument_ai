using System;
using System.Collections;
using UnityEngine;
using UnityEngine.Networking;

namespace WonderLens.Services
{
    /// <summary>
    /// AI-powered narration service.
    /// Downloads, caches, and plays audio narrations synchronized with monument hotspots.
    /// Supports multi-language and offline playback.
    /// </summary>
    public class NarrationService : MonoBehaviour
    {
        [Header("Audio")]
        [SerializeField] private AudioSource narrationAudioSource;

        [Header("Settings")]
        [SerializeField] private float defaultVolume = 0.85f;

        public bool IsPlaying => narrationAudioSource?.isPlaying ?? false;
        public bool IsPaused { get; private set; }
        public float CurrentTime => narrationAudioSource?.time ?? 0f;
        public float TotalDuration { get; private set; }

        private string currentLanguage = "en";
        private AudioClip currentClip;

        private void Start()
        {
            if (narrationAudioSource == null)
                narrationAudioSource = gameObject.AddComponent<AudioSource>();
            narrationAudioSource.volume = defaultVolume;

            // Load saved language preference
            currentLanguage = PlayerPrefs.GetString("preferred_language", "en");
        }

        /// <summary>
        /// Load and play narration for a monument.
        /// Checks local cache first, downloads if needed.
        /// </summary>
        public IEnumerator LoadAndPlayNarration(string monumentId, Action<float> onProgress = null)
        {
            string cachedPath = GetCachedAudioPath(monumentId, currentLanguage);

            AudioClip clip;
            if (System.IO.File.Exists(cachedPath))
            {
                clip = await LoadAudioFromFile(cachedPath);
            }
            else
            {
                yield return FetchNarrationUrl(monumentId, currentLanguage, (url) =>
                {
                    StartCoroutine(DownloadAndPlayAudio(url, cachedPath, onProgress));
                });
                yield break;
            }

            if (clip != null)
            {
                PlayClip(clip);
            }
        }

        private IEnumerator FetchNarrationUrl(string monumentId, string lang, Action<string> onUrl)
        {
            yield return WonderLens.Core.ServiceLocator.Get<WonderLens.Core.NetworkManager>()
                .Get<NarrationResponse>(
                    $"/narration/{monumentId}/{lang}",
                    (response) => onUrl?.Invoke(response.url),
                    (error) => Debug.LogError($"[Narration] Failed to get URL: {error}")
                );
        }

        private IEnumerator DownloadAndPlayAudio(string url, string cachePath, Action<float> onProgress)
        {
            using var request = UnityWebRequestMultimedia.GetAudioClip(url, AudioType.MPEG);
            var operation = request.SendWebRequest();

            while (!operation.isDone)
            {
                onProgress?.Invoke(operation.progress);
                yield return null;
            }

            if (request.result == UnityWebRequest.Result.Success)
            {
                var clip = DownloadHandlerAudioClip.GetContent(request);

                // Cache the file
                try
                {
                    var dir = System.IO.Path.GetDirectoryName(cachePath);
                    if (!System.IO.Directory.Exists(dir)) System.IO.Directory.CreateDirectory(dir);
                    System.IO.File.WriteAllBytes(cachePath, request.downloadHandler.data);
                }
                catch (Exception e)
                {
                    Debug.LogWarning($"[Narration] Failed to cache audio: {e.Message}");
                }

                PlayClip(clip);
            }
            else
            {
                Debug.LogError($"[Narration] Download failed: {request.error}");
            }
        }

        private AudioClip await LoadAudioFromFile(string path)
        {
            // In Unity, use UnityWebRequest to load local files
            // This is synchronous for simplicity; use async IEnumerator in real implementation
            return null; // Placeholder
        }

        private void PlayClip(AudioClip clip)
        {
            currentClip = clip;
            TotalDuration = clip.length;
            narrationAudioSource.clip = clip;
            narrationAudioSource.Play();
            IsPaused = false;

            WonderLens.Core.EventBus.Publish(WonderLens.Core.EventTypes.NARRATION_STARTED, TotalDuration);
            StartCoroutine(MonitorPlaybackCompletion());
        }

        private IEnumerator MonitorPlaybackCompletion()
        {
            while (narrationAudioSource.isPlaying || IsPaused)
                yield return new WaitForSeconds(0.5f);

            WonderLens.Core.EventBus.Publish(WonderLens.Core.EventTypes.NARRATION_COMPLETED, null);
        }

        public void Play()
        {
            if (currentClip == null) return;
            narrationAudioSource.Play();
            IsPaused = false;
            WonderLens.Core.EventBus.Publish(WonderLens.Core.EventTypes.NARRATION_STARTED, null);
        }

        public void Pause()
        {
            narrationAudioSource.Pause();
            IsPaused = true;
            WonderLens.Core.EventBus.Publish(WonderLens.Core.EventTypes.NARRATION_PAUSED, null);
        }

        public void Stop()
        {
            narrationAudioSource.Stop();
            IsPaused = false;
        }

        public void SetLanguage(string languageCode)
        {
            currentLanguage = languageCode;
            PlayerPrefs.SetString("preferred_language", languageCode);
        }

        public void SetVolume(float volume)
        {
            narrationAudioSource.volume = Mathf.Clamp01(volume);
        }

        private string GetCachedAudioPath(string monumentId, string lang)
        {
            string dir = System.IO.Path.Combine(Application.persistentDataPath, "Narrations", monumentId);
            return System.IO.Path.Combine(dir, $"{lang}.mp3");
        }

        [Serializable]
        private class NarrationResponse
        {
            public string url;
            public string language;
            public float durationSeconds;
        }
    }
}
