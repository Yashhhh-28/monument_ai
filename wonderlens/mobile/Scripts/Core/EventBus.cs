using System;
using System.Collections.Generic;
using UnityEngine;

namespace WonderLens.Core
{
    /// <summary>
    /// Lightweight publish-subscribe event bus for decoupled component communication.
    /// Avoids tight coupling between AR, UI, and service components.
    /// </summary>
    public static class EventBus
    {
        private static readonly Dictionary<string, List<Action<object>>> subscribers
            = new Dictionary<string, List<Action<object>>>();

        public static void Subscribe(string eventType, Action<object> handler)
        {
            if (!subscribers.ContainsKey(eventType))
                subscribers[eventType] = new List<Action<object>>();
            subscribers[eventType].Add(handler);
        }

        public static void Unsubscribe(string eventType, Action<object> handler)
        {
            if (subscribers.ContainsKey(eventType))
                subscribers[eventType].Remove(handler);
        }

        public static void Publish(string eventType, object data)
        {
            if (!subscribers.ContainsKey(eventType)) return;
            // Copy list to avoid modification during iteration
            var handlers = new List<Action<object>>(subscribers[eventType]);
            foreach (var handler in handlers)
            {
                try { handler?.Invoke(data); }
                catch (Exception e) { Debug.LogError($"[EventBus] Handler error for {eventType}: {e}"); }
            }
        }

        public static void Clear() => subscribers.Clear();
    }

    /// <summary>All application-wide event type constants</summary>
    public static class EventTypes
    {
        public const string USER_AUTHENTICATED = "user.authenticated";
        public const string USER_SIGNED_OUT = "user.signed_out";
        public const string MONUMENT_DETECTED = "monument.detected";
        public const string MONUMENT_PLACED_IN_AR = "monument.placed_in_ar";
        public const string NARRATION_STARTED = "narration.started";
        public const string NARRATION_PAUSED = "narration.paused";
        public const string NARRATION_COMPLETED = "narration.completed";
        public const string XP_AWARDED = "gamification.xp_awarded";
        public const string LEVEL_UP = "gamification.level_up";
        public const string BADGE_EARNED = "gamification.badge_earned";
        public const string NETWORK_CONNECTED = "network.connected";
        public const string NETWORK_DISCONNECTED = "network.disconnected";
        public const string PACK_DOWNLOAD_STARTED = "offline.download_started";
        public const string PACK_DOWNLOAD_COMPLETED = "offline.download_completed";
        public const string PACK_DOWNLOAD_FAILED = "offline.download_failed";
        public const string SCENE_LOADING = "scene.loading";
        public const string SCENE_LOADED = "scene.loaded";
    }
}
