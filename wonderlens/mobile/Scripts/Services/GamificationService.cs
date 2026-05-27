using System;
using System.Collections;
using UnityEngine;
using UnityEngine.UI;
using System.Collections.Generic;
using WonderLens.Core;

namespace WonderLens.Services
{
    /// <summary>
    /// Gamification service managing XP, levels, badges, streaks, and leaderboard.
    /// Handles local state with server sync for offline resilience.
    /// </summary>
    public class GamificationService : MonoBehaviour
    {
        public static GamificationService Instance { get; private set; }

        // Cached user stats
        public int CurrentXP { get; private set; }
        public int CurrentLevel { get; private set; }
        public int CurrentStreak { get; private set; }
        public List<string> EarnedBadges { get; private set; } = new List<string>();

        private static readonly int[] LEVEL_THRESHOLDS = { 0, 100, 250, 500, 900, 1500, 2300, 3400, 5000, 7000, 10000 };

        private void Awake()
        {
            Instance = this;
            LoadLocalState();
        }

        private void LoadLocalState()
        {
            CurrentXP = PlayerPrefs.GetInt("user_xp", 0);
            CurrentLevel = CalculateLevel(CurrentXP);
            CurrentStreak = PlayerPrefs.GetInt("user_streak", 0);
        }

        /// <summary>Award XP for a user action, with local-first and server sync</summary>
        public IEnumerator AwardXP(string action, string monumentId = null)
        {
            var xpRewards = new Dictionary<string, int>
            {
                { "monument_scan", 20 },
                { "complete_narration", 15 },
                { "first_ar_placement", 30 },
                { "share_monument", 10 },
                { "download_pack", 5 },
                { "daily_login", 10 },
            };

            if (!xpRewards.TryGetValue(action, out int xpAmount)) yield break;

            int oldLevel = CurrentLevel;
            CurrentXP += xpAmount;
            CurrentLevel = CalculateLevel(CurrentXP);

            // Persist locally
            PlayerPrefs.SetInt("user_xp", CurrentXP);
            PlayerPrefs.Save();

            // Show XP popup
            ShowXPPopup(xpAmount);

            // Level up notification
            if (CurrentLevel > oldLevel)
            {
                ShowLevelUpEffect(CurrentLevel);
                EventBus.Publish(EventTypes.LEVEL_UP, CurrentLevel);
            }

            EventBus.Publish(EventTypes.XP_AWARDED, new XPEvent { amount = xpAmount, action = action });

            // Sync to server if online
            if (ServiceLocator.Get<NetworkManager>().IsOnline)
            {
                var body = new { action, monumentId };
                yield return ServiceLocator.Get<NetworkManager>().Post<XPResponse>(
                    "/gamification/xp",
                    body,
                    (resp) =>
                    {
                        // Update with server-authoritative values
                        if (resp.newBadges?.Length > 0)
                        {
                            foreach (var badge in resp.newBadges)
                            {
                                EarnedBadges.Add(badge);
                                EventBus.Publish(EventTypes.BADGE_EARNED, badge);
                            }
                        }
                    },
                    (error) => Debug.LogWarning($"[Gamification] XP sync failed: {error}")
                );
            }
        }

        private void ShowXPPopup(int amount)
        {
            // Trigger XP floating text animation via UI event
            // Implementation depends on your UI system
            Debug.Log($"[Gamification] +{amount} XP awarded");
        }

        private void ShowLevelUpEffect(int newLevel)
        {
            Debug.Log($"[Gamification] 🎉 Level Up! Now level {newLevel}");
            // Play level-up particle effect and sound
        }

        public int CalculateLevel(int xp)
        {
            for (int i = LEVEL_THRESHOLDS.Length - 1; i >= 0; i--)
            {
                if (xp >= LEVEL_THRESHOLDS[i]) return i + 1;
            }
            return 1;
        }

        public int XPToNextLevel()
        {
            if (CurrentLevel >= LEVEL_THRESHOLDS.Length) return 0;
            return LEVEL_THRESHOLDS[CurrentLevel] - CurrentXP;
        }

        public float LevelProgress()
        {
            int start = LEVEL_THRESHOLDS[CurrentLevel - 1];
            int end = CurrentLevel < LEVEL_THRESHOLDS.Length ? LEVEL_THRESHOLDS[CurrentLevel] : LEVEL_THRESHOLDS[^1];
            return (float)(CurrentXP - start) / (end - start);
        }

        [Serializable]
        public class XPEvent { public int amount; public string action; }

        [Serializable]
        private class XPResponse
        {
            public int xpAwarded;
            public int totalXP;
            public int level;
            public bool leveledUp;
            public string[] newBadges;
        }
    }
}
