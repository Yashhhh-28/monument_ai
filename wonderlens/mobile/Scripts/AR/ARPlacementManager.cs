using System;
using System.Collections;
using UnityEngine;
using UnityEngine.XR.ARFoundation;
using UnityEngine.XR.ARSubsystems;
using System.Collections.Generic;

namespace WonderLens.AR
{
    /// <summary>
    /// Manages the complete AR session — plane detection, monument model placement,
    /// interaction handling, and hotspot rendering.
    /// Compatible with ARCore (Android) and ARKit (iOS) via ARFoundation.
    /// </summary>
    [RequireComponent(typeof(ARSessionOrigin))]
    [RequireComponent(typeof(ARRaycastManager))]
    [RequireComponent(typeof(ARPlaneManager))]
    public class ARPlacementManager : MonoBehaviour
    {
        [Header("AR Components")]
        [SerializeField] private ARSessionOrigin sessionOrigin;
        [SerializeField] private ARRaycastManager raycastManager;
        [SerializeField] private ARPlaneManager planeManager;

        [Header("Placement")]
        [SerializeField] private GameObject placementIndicatorPrefab;
        [SerializeField] private float defaultModelScale = 0.1f;
        [SerializeField] private float minScale = 0.02f;
        [SerializeField] private float maxScale = 2.0f;

        [Header("UI")]
        [SerializeField] private GameObject scanSurfacePrompt;
        [SerializeField] private GameObject tapToPlacePrompt;
        [SerializeField] private GameObject interactionPanel;

        // State
        private PlacementState state = PlacementState.ScanningForSurface;
        private GameObject placementIndicator;
        private GameObject placedMonument;
        private Pose placementPose;
        private bool isValidPlacement = false;

        // Touch interaction
        private float initialPinchDistance;
        private float initialScale;
        private Vector2 lastRotationTouch;

        // Raycast hits list (reused for GC efficiency)
        private static readonly List<ARRaycastHit> hits = new List<ARRaycastHit>();

        private void Start()
        {
            placementIndicator = Instantiate(placementIndicatorPrefab);
            placementIndicator.SetActive(false);
            UpdateUI();
        }

        private void Update()
        {
            UpdatePlacementPose();

            if (state == PlacementState.ReadyToPlace || state == PlacementState.ScanningForSurface)
            {
                HandlePlacementInput();
            }
            else if (state == PlacementState.Placed)
            {
                HandleModelInteraction();
            }
        }

        private void UpdatePlacementPose()
        {
            var screenCenter = Camera.main.ViewportToScreenPoint(new Vector3(0.5f, 0.5f));

            if (raycastManager.Raycast(screenCenter, hits, TrackableType.PlaneWithinPolygon))
            {
                placementPose = hits[0].pose;
                isValidPlacement = true;

                if (!placementIndicator.activeSelf)
                {
                    placementIndicator.SetActive(true);
                    if (state == PlacementState.ScanningForSurface)
                    {
                        state = PlacementState.ReadyToPlace;
                        UpdateUI();
                    }
                }

                // Orient indicator to face camera
                var cameraForward = Camera.main.transform.forward;
                var cameraBearing = new Vector3(cameraForward.x, 0, cameraForward.z).normalized;
                placementPose.rotation = Quaternion.LookRotation(cameraBearing);
                placementIndicator.transform.SetPositionAndRotation(placementPose.position, placementPose.rotation);
            }
            else
            {
                isValidPlacement = false;
            }
        }

        private void HandlePlacementInput()
        {
            if (Input.touchCount == 1 && Input.GetTouch(0).phase == TouchPhase.Began && isValidPlacement)
            {
                PlaceMonument();
            }
        }

        /// <summary>Place the 3D monument model at the detected surface</summary>
        public void PlaceMonument()
        {
            if (placedMonument != null) Destroy(placedMonument);

            // Get the loaded model from MonumentModelLoader
            var loader = FindObjectOfType<MonumentModelLoader>();
            if (loader?.LoadedModel == null)
            {
                Debug.LogError("[ARPlacementManager] No monument model loaded yet");
                return;
            }

            placedMonument = Instantiate(loader.LoadedModel, placementPose.position, placementPose.rotation);
            placedMonument.transform.localScale = Vector3.one * defaultModelScale;

            placementIndicator.SetActive(false);
            planeManager.enabled = false; // Hide planes after placement

            state = PlacementState.Placed;
            UpdateUI();

            EventBus.Publish(EventTypes.MONUMENT_PLACED_IN_AR, placedMonument);
        }

        private void HandleModelInteraction()
        {
            if (Input.touchCount == 0) return;

            // Two-finger pinch to scale
            if (Input.touchCount == 2)
            {
                var touch0 = Input.GetTouch(0);
                var touch1 = Input.GetTouch(1);

                if (touch0.phase == TouchPhase.Began || touch1.phase == TouchPhase.Began)
                {
                    initialPinchDistance = Vector2.Distance(touch0.position, touch1.position);
                    initialScale = placedMonument.transform.localScale.x;
                }
                else
                {
                    float currentDistance = Vector2.Distance(touch0.position, touch1.position);
                    float scaleFactor = currentDistance / initialPinchDistance;
                    float newScale = Mathf.Clamp(initialScale * scaleFactor, minScale, maxScale);
                    placedMonument.transform.localScale = Vector3.one * newScale;
                }
            }
            // Single finger — rotate model
            else if (Input.touchCount == 1)
            {
                var touch = Input.GetTouch(0);
                if (touch.phase == TouchPhase.Moved)
                {
                    placedMonument.transform.Rotate(Vector3.up, -touch.deltaPosition.x * 0.5f, Space.World);
                }
            }
        }

        public void ResetPlacement()
        {
            if (placedMonument != null)
            {
                Destroy(placedMonument);
                placedMonument = null;
            }

            planeManager.enabled = true;
            placementIndicator.SetActive(false);
            state = PlacementState.ScanningForSurface;
            UpdateUI();
        }

        private void UpdateUI()
        {
            if (scanSurfacePrompt != null)
                scanSurfacePrompt.SetActive(state == PlacementState.ScanningForSurface);
            if (tapToPlacePrompt != null)
                tapToPlacePrompt.SetActive(state == PlacementState.ReadyToPlace);
            if (interactionPanel != null)
                interactionPanel.SetActive(state == PlacementState.Placed);
        }

        public enum PlacementState { ScanningForSurface, ReadyToPlace, Placed }
    }
}
