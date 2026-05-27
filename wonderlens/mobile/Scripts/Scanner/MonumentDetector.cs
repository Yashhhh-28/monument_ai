using System;
using System.Collections;
using UnityEngine;
using WonderLens.Core;

namespace WonderLens.Scanner
{
    /// <summary>
    /// Handles monument detection API calls with retry logic
    /// and confidence scoring.
    /// </summary>
    public class MonumentDetector : MonoBehaviour
    {
        private const string DETECT_ENDPOINT = "/monuments/detect";

        public IEnumerator DetectMonument(byte[] imageBytes, Action<DetectionResult> onSuccess, Action<string> onError)
        {
            var network = ServiceLocator.Get<NetworkManager>();

            yield return network.PostImage<DetectionResult>(
                DETECT_ENDPOINT,
                imageBytes,
                "image",
                (result) =>
                {
                    Debug.Log($"[Detector] Monument detected: {result.name} ({result.confidence:P0} confidence)");
                    onSuccess?.Invoke(result);
                },
                (error) =>
                {
                    Debug.LogError($"[Detector] Detection failed: {error}");
                    onError?.Invoke(error);
                }
            );
        }
    }

    [Serializable]
    public class DetectionResult
    {
        public bool detected;
        public float confidence;
        public string tier;         // "confirmed", "probable", "not_recognized"
        public string name;
        public string monumentId;
        public string description;
        public string historicalBackground;
        public string culturalSignificance;
        public string architecturalStyle;
        public string yearBuilt;
        public string[] funFacts;
        public string thumbnailUrl;
        public string modelUrl;
        public string panoramaUrl;
        public bool isOfflineAvailable;
        public int xpReward;
        public LocationData location;
        public TimelineEvent[] timeline;
    }

    [Serializable]
    public class LocationData
    {
        public string city;
        public string country;
        public float lat;
        public float lng;
    }

    [Serializable]
    public class TimelineEvent
    {
        public int year;
        public string eventDescription;
    }
}
