using System;
using System.Collections;
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.UI;

namespace WonderLens.Scanner
{
    /// <summary>
    /// Camera controller for monument scanning.
    /// Handles camera permissions, capture, gallery upload, 
    /// and communicates with the backend AI detection API.
    /// </summary>
    public class CameraController : MonoBehaviour
    {
        [Header("UI References")]
        [SerializeField] private RawImage cameraPreviewImage;
        [SerializeField] private GameObject scanButton;
        [SerializeField] private GameObject galleryButton;
        [SerializeField] private GameObject loadingPanel;
        [SerializeField] private GameObject errorPanel;
        [SerializeField] private Text errorText;
        [SerializeField] private ConfidenceScoreUI confidenceUI;
        [SerializeField] private GameObject scanReticle;

        [Header("Scan Settings")]
        [SerializeField] private int captureWidth = 1024;
        [SerializeField] private int captureHeight = 768;
        [SerializeField] private int jpegQuality = 85;

        private WebCamTexture webCamTexture;
        private bool isScanning = false;
        private MonumentDetector detector;

        private void Start()
        {
            detector = GetComponent<MonumentDetector>() ?? gameObject.AddComponent<MonumentDetector>();
            RequestCameraPermission();
        }

        private void RequestCameraPermission()
        {
#if UNITY_ANDROID
            if (!UnityEngine.Android.Permission.HasUserAuthorizedPermission(UnityEngine.Android.Permission.Camera))
            {
                UnityEngine.Android.Permission.RequestUserPermission(UnityEngine.Android.Permission.Camera);
            }
            else StartCamera();
#elif UNITY_IOS
            StartCamera();
#else
            StartCamera();
#endif
        }

        private void StartCamera()
        {
            if (WebCamTexture.devices.Length == 0)
            {
                ShowError("No camera found on this device");
                return;
            }

            // Prefer rear camera
            WebCamDevice? rearCamera = null;
            foreach (var device in WebCamTexture.devices)
            {
                if (!device.isFrontFacing)
                {
                    rearCamera = device;
                    break;
                }
            }

            string deviceName = rearCamera?.name ?? WebCamTexture.devices[0].name;
            webCamTexture = new WebCamTexture(deviceName, captureWidth, captureHeight, 30);
            cameraPreviewImage.texture = webCamTexture;
            webCamTexture.Play();
        }

        /// <summary>Capture current camera frame and send for detection</summary>
        public void OnScanButtonPressed()
        {
            if (isScanning || webCamTexture == null || !webCamTexture.isPlaying) return;
            StartCoroutine(CaptureAndDetect());
        }

        private IEnumerator CaptureAndDetect()
        {
            isScanning = true;
            scanButton.SetActive(false);
            loadingPanel.SetActive(true);

            // Flash effect for capture feedback
            yield return CaptureFlashEffect();

            // Capture frame
            var texture = new Texture2D(webCamTexture.width, webCamTexture.height, TextureFormat.RGB24, false);
            texture.SetPixels(webCamTexture.GetPixels());
            texture.Apply();

            // Compress to JPEG
            byte[] imageBytes = texture.EncodeToJPG(jpegQuality);
            Destroy(texture);

            // Send to backend
            yield return detector.DetectMonument(
                imageBytes,
                onSuccess: (result) => HandleDetectionResult(result),
                onError: (error) => HandleDetectionError(error)
            );
        }

        private IEnumerator CaptureFlashEffect()
        {
            // Brief flash UI animation
            if (scanReticle != null)
            {
                var image = scanReticle.GetComponent<Image>();
                if (image != null)
                {
                    image.color = Color.white;
                    yield return new WaitForSeconds(0.1f);
                    image.color = new Color(1f, 1f, 1f, 0f);
                }
            }
            yield return null;
        }

        private void HandleDetectionResult(DetectionResult result)
        {
            isScanning = false;
            loadingPanel.SetActive(false);
            scanButton.SetActive(true);

            if (!result.detected || result.confidence < 0.3f)
            {
                ShowError("Monument not recognized. Please try again with better lighting or angle.");
                return;
            }

            confidenceUI.ShowConfidence(result.confidence, result.tier);

            // Navigate to AR experience
            AppManager.Instance.StartCoroutine(NavigateToARExperience(result));
        }

        private IEnumerator NavigateToARExperience(DetectionResult result)
        {
            yield return new WaitForSeconds(1.5f); // Brief pause to show confidence
            EventBus.Publish(EventTypes.MONUMENT_DETECTED, result);
            SceneTransitionManager.LoadScene(AppManager.SCENE_AR, result);
        }

        private void HandleDetectionError(string error)
        {
            isScanning = false;
            loadingPanel.SetActive(false);
            scanButton.SetActive(true);
            ShowError(error);
        }

        /// <summary>Open gallery to pick an image</summary>
        public void OnGalleryButtonPressed()
        {
            NativeGallery.GetImageFromGallery((path) =>
            {
                if (path != null)
                {
                    StartCoroutine(LoadAndDetectFromPath(path));
                }
            }, "Select a Monument Photo");
        }

        private IEnumerator LoadAndDetectFromPath(string path)
        {
            loadingPanel.SetActive(true);
            galleryButton.SetActive(false);

            byte[] imageBytes = System.IO.File.ReadAllBytes(path);

            yield return detector.DetectMonument(
                imageBytes,
                onSuccess: HandleDetectionResult,
                onError: HandleDetectionError
            );
        }

        private void ShowError(string message)
        {
            if (errorPanel != null)
            {
                errorPanel.SetActive(true);
                if (errorText != null) errorText.text = message;
                StartCoroutine(HideErrorAfterDelay(4f));
            }
            Debug.LogWarning($"[Camera] {message}");
        }

        private IEnumerator HideErrorAfterDelay(float delay)
        {
            yield return new WaitForSeconds(delay);
            if (errorPanel != null) errorPanel.SetActive(false);
        }

        private void OnDestroy()
        {
            webCamTexture?.Stop();
        }
    }
}
