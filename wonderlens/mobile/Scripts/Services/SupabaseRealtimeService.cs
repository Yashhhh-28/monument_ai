using System;
using System.Collections;
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.Networking;
using System.Text;

namespace WonderLens.Services
{
    /// <summary>
    /// Supabase Realtime client for Unity.
    /// Uses WebSocket to subscribe to PostgreSQL change events.
    /// Features: monument scan leaderboard updates, live quiz battles, tour sync.
    /// </summary>
    public class SupabaseRealtimeService : MonoBehaviour
    {
        public static SupabaseRealtimeService Instance { get; private set; }

        private WebSocket _ws;
        private bool _isConnected = false;
        private string _realtimeUrl;
        private Dictionary<string, Action<string>> _channelHandlers = new();
        private float _heartbeatInterval = 20f;
        private Coroutine _heartbeatCoroutine;

        public static event Action<LeaderboardEntry> OnLeaderboardUpdate;
        public static event Action<QuizEvent> OnQuizEvent;
        public static event Action<ScanEvent> OnScanEvent;

        // ─── Lifecycle ───────────────────────────────────────────────────────────

        private void Awake()
        {
            if (Instance != null && Instance != this) { Destroy(gameObject); return; }
            Instance = this;
            DontDestroyOnLoad(gameObject);
        }

        private void Start()
        {
            // Convert https:// to wss://
            var baseUrl = AppConfig.SupabaseUrl.Replace("https://", "wss://").Replace("http://", "ws://");
            _realtimeUrl = $"{baseUrl}/realtime/v1/websocket?apikey={AppConfig.SupabaseAnonKey}&vsn=1.0.0";
            Connect();
        }

        // ─── Connection ──────────────────────────────────────────────────────────

        private void Connect()
        {
            _ws = new WebSocket(_realtimeUrl);
            _ws.OnOpen += OnOpen;
            _ws.OnMessage += OnMessage;
            _ws.OnError += OnError;
            _ws.OnClose += OnClose;
            _ws.Connect();
        }

        private void OnOpen()
        {
            _isConnected = true;
            Debug.Log("[Realtime] Connected to Supabase Realtime");

            // Subscribe to key channels after connecting
            SubscribeToLeaderboard();
            SubscribeToAnalyticsEvents();

            // Start heartbeat
            _heartbeatCoroutine = StartCoroutine(SendHeartbeat());
        }

        private void OnClose(WebSocketCloseCode code)
        {
            _isConnected = false;
            Debug.Log($"[Realtime] Connection closed: {code}");
            if (_heartbeatCoroutine != null) StopCoroutine(_heartbeatCoroutine);

            // Reconnect after 5s
            StartCoroutine(ReconnectAfterDelay(5f));
        }

        private void OnError(string error)
        {
            Debug.LogWarning($"[Realtime] Error: {error}");
        }

        private IEnumerator ReconnectAfterDelay(float delay)
        {
            yield return new WaitForSeconds(delay);
            if (!_isConnected) Connect();
        }

        // ─── Subscriptions ────────────────────────────────────────────────────────

        private void SubscribeToLeaderboard()
        {
            // Subscribe to users table for XP updates (leaderboard changes)
            var msg = JsonUtility.ToJson(new RealtimeMessage
            {
                topic = "realtime:public:users",
                @event = "phx_join",
                payload = new RealtimePayload
                {
                    config = new RealtimeConfig
                    {
                        broadcast = new BroadcastConfig { self = false },
                        presence = new PresenceConfig { key = "" },
                        postgres_changes = new PostgresChange[]
                        {
                            new PostgresChange { @event = "UPDATE", schema = "public", table = "users", filter = "xp=gte.0" }
                        }
                    }
                },
                @ref = "leaderboard",
            });
            _ws?.Send(msg);
        }

        private void SubscribeToAnalyticsEvents()
        {
            var msg = JsonUtility.ToJson(new RealtimeMessage
            {
                topic = "realtime:public:analytics_events",
                @event = "phx_join",
                payload = new RealtimePayload
                {
                    config = new RealtimeConfig
                    {
                        postgres_changes = new PostgresChange[]
                        {
                            new PostgresChange { @event = "INSERT", schema = "public", table = "analytics_events" }
                        }
                    }
                },
                @ref = "analytics",
            });
            _ws?.Send(msg);
        }

        /// <summary>
        /// Subscribe to a shared quiz battle channel.
        /// </summary>
        public void SubscribeToQuizBattle(string quizBattleId, Action<QuizEvent> handler)
        {
            var channelKey = $"quiz_battle:{quizBattleId}";
            var msg = JsonUtility.ToJson(new BroadcastMessage
            {
                topic = $"realtime:{channelKey}",
                @event = "phx_join",
                payload = new object(),
                @ref = quizBattleId,
            });
            _ws?.Send(msg);

            _channelHandlers[channelKey] = (payload) => {
                var quizEvent = JsonUtility.FromJson<QuizEvent>(payload);
                handler?.Invoke(quizEvent);
            };
        }

        /// <summary>
        /// Broadcast your quiz answer to the battle channel.
        /// </summary>
        public void BroadcastQuizAnswer(string battleId, string questionId, string answer, int timeMs)
        {
            var msg = JsonUtility.ToJson(new BroadcastPayloadMessage
            {
                topic = $"realtime:quiz_battle:{battleId}",
                @event = "broadcast",
                payload = new BroadcastPayloadMessage.BroadcastData
                {
                    type = "quiz_answer",
                    event = "answer",
                    payload = JsonUtility.ToJson(new
                    {
                        questionId,
                        answer,
                        timeMs,
                        userId = SupabaseAuthService.Instance.UserId,
                    })
                },
                @ref = null,
            });
            _ws?.Send(msg);
        }

        // ─── Message Handling ─────────────────────────────────────────────────────

        private void OnMessage(string data)
        {
            try
            {
                var msg = JsonUtility.FromJson<RealtimeIncoming>(data);
                if (msg?.@event == null) return;

                switch (msg.@event)
                {
                    case "postgres_changes":
                        HandlePostgresChange(msg);
                        break;
                    case "broadcast":
                        HandleBroadcast(msg);
                        break;
                    case "phx_reply":
                        Debug.Log($"[Realtime] Channel joined: {msg.topic}");
                        break;
                }
            }
            catch (Exception e)
            {
                Debug.LogWarning($"[Realtime] Message parse error: {e.Message}");
            }
        }

        private void HandlePostgresChange(RealtimeIncoming msg)
        {
            if (msg.topic.Contains("analytics_events"))
            {
                // Fire on Unity main thread
                UnityMainThreadDispatcher.Instance.Enqueue(() =>
                {
                    var scanEvent = new ScanEvent { timestamp = DateTime.UtcNow };
                    OnScanEvent?.Invoke(scanEvent);
                });
            }
            else if (msg.topic.Contains("users"))
            {
                UnityMainThreadDispatcher.Instance.Enqueue(() =>
                {
                    var entry = JsonUtility.FromJson<LeaderboardEntry>(msg.payload ?? "{}");
                    OnLeaderboardUpdate?.Invoke(entry);
                });
            }
        }

        private void HandleBroadcast(RealtimeIncoming msg)
        {
            foreach (var kvp in _channelHandlers)
            {
                if (msg.topic.Contains(kvp.Key))
                {
                    UnityMainThreadDispatcher.Instance.Enqueue(() =>
                    {
                        kvp.Value?.Invoke(msg.payload ?? "{}");
                    });
                }
            }
        }

        // ─── Heartbeat ────────────────────────────────────────────────────────────

        private IEnumerator SendHeartbeat()
        {
            while (_isConnected)
            {
                yield return new WaitForSeconds(_heartbeatInterval);
                if (_isConnected)
                {
                    _ws?.Send("{\"topic\":\"phoenix\",\"event\":\"heartbeat\",\"payload\":{},\"ref\":null}");
                }
            }
        }

        private void OnDestroy()
        {
            _ws?.Close();
        }

        // ─── DTOs ─────────────────────────────────────────────────────────────────

        [Serializable] public class RealtimeMessage { public string topic; public string @event; public RealtimePayload payload; public string @ref; }
        [Serializable] public class RealtimePayload { public RealtimeConfig config; }
        [Serializable] public class RealtimeConfig { public BroadcastConfig broadcast; public PresenceConfig presence; public PostgresChange[] postgres_changes; }
        [Serializable] public class BroadcastConfig { public bool self; }
        [Serializable] public class PresenceConfig { public string key; }
        [Serializable] public class PostgresChange { public string @event; public string schema; public string table; public string filter; }
        [Serializable] public class BroadcastMessage { public string topic; public string @event; public object payload; public string @ref; }
        [Serializable] public class BroadcastPayloadMessage { public string topic; public string @event; public BroadcastData payload; public string @ref; [Serializable] public class BroadcastData { public string type; public string @event; public string payload; } }
        [Serializable] public class RealtimeIncoming { public string topic; public string @event; public string payload; public string @ref; }
        [Serializable] public class LeaderboardEntry { public string user_id; public string display_name; public int xp; public int rank; }
        [Serializable] public class QuizEvent { public string type; public string userId; public string answer; public int timeMs; }
        [Serializable] public class ScanEvent { public DateTime timestamp; }
    }
}
