'use client';

import { useState, useEffect } from 'react';
import { supabase } from '@/lib/supabase';
import { Map, Users, Eye, MessageSquare, TrendingUp, ArrowUpRight, Telescope, Database } from 'lucide-react';
import { AreaChart, Area, XAxis, YAxis, Tooltip, ResponsiveContainer, BarChart, Bar } from 'recharts';

const WEEKLY_DATA = [
  { day: 'Mon', scans: 234 }, { day: 'Tue', scans: 345 },
  { day: 'Wed', scans: 289 }, { day: 'Thu', scans: 467 },
  { day: 'Fri', scans: 512 }, { day: 'Sat', scans: 623 },
  { day: 'Sun', scans: 498 },
];

const COUNTRY_DATA = [
  { country: 'India', users: 4821 }, { country: 'France', users: 3204 },
  { country: 'Italy', users: 2871 }, { country: 'Mexico', users: 1943 },
  { country: 'Egypt', users: 1502 },
];

interface Stats {
  monuments: number;
  users: number;
  scans: number;
  chatSessions: number;
}

export default function DashboardPage() {
  const [stats, setStats] = useState<Stats>({ monuments: 0, users: 0, scans: 0, chatSessions: 0 });
  const [topMonuments, setTopMonuments] = useState<any[]>([]);
  const [recentActivity, setRecentActivity] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const fetchDashboardData = async () => {
      try {
        const [
          { count: monumentCount },
          { count: userCount },
          { count: scanCount },
          { count: chatCount },
          { data: topM },
          { data: recent },
        ] = await Promise.all([
          supabase().from('monuments').select('id', { count: 'exact', head: true }).eq('status', 'active'),
          supabase().from('users').select('id', { count: 'exact', head: true }),
          supabase().from('analytics_events').select('id', { count: 'exact', head: true }).eq('event_type', 'monument_scan'),
          supabase().from('chat_sessions').select('id', { count: 'exact', head: true }),
          supabase().from('monuments').select('id, name, city, country, scan_count, status, xp_reward, thumbnail_url')
            .eq('status', 'active').order('scan_count', { ascending: false }).limit(5),
          supabase().from('analytics_events').select('event_type, created_at, monument_id')
            .order('created_at', { ascending: false }).limit(8),
        ]);

        setStats({
          monuments: monumentCount || 0,
          users: userCount || 0,
          scans: scanCount || 0,
          chatSessions: chatCount || 0,
        });
        setTopMonuments(topM || []);
        setRecentActivity(recent || []);
      } catch (e) {
        console.error('Dashboard data fetch failed:', e);
      } finally {
        setLoading(false);
      }
    };

    fetchDashboardData();

    // Real-time subscription for live scan count
    const channel = supabase()
      .channel('analytics-realtime')
      .on('postgres_changes', {
        event: 'INSERT',
        schema: 'public',
        table: 'analytics_events',
        filter: 'event_type=eq.monument_scan',
      }, () => {
        setStats(prev => ({ ...prev, scans: prev.scans + 1 }));
      })
      .subscribe();

    return () => { supabase().removeChannel(channel); };
  }, []);

  const STAT_CARDS = [
    { icon: Map, label: 'Active Monuments', value: stats.monuments, change: '+3 this week', color: 'hsl(258 90% 65%)' },
    { icon: Users, label: 'Total Users', value: stats.users.toLocaleString(), change: '+127 this week', color: 'hsl(195 100% 55%)' },
    { icon: Eye, label: 'Monument Scans', value: stats.scans.toLocaleString(), change: 'Live via Realtime', color: 'hsl(142 76% 45%)' },
    { icon: MessageSquare, label: 'Chat Sessions', value: stats.chatSessions.toLocaleString(), change: '+89 today', color: 'hsl(38 92% 55%)' },
  ];

  const CustomTooltip = ({ active, payload, label }: any) => {
    if (!active || !payload?.length) return null;
    return (
      <div className="rounded-xl p-3 shadow-xl"
           style={{ background: 'hsl(220 22% 10%)', border: '1px solid hsl(220 15% 18%)' }}>
        <p className="text-xs font-semibold mb-1" style={{ color: 'hsl(210 20% 95%)' }}>{label}</p>
        <p className="text-xs" style={{ color: 'hsl(258 90% 75%)' }}>{payload[0]?.value} scans</p>
      </div>
    );
  };

  return (
    <div className="space-y-6 animate-fade-in-up">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold" style={{ color: 'hsl(210 20% 95%)' }}>Overview</h1>
          <p className="text-sm mt-0.5" style={{ color: 'hsl(210 15% 55%)' }}>
            Real-time platform metrics via Supabase
          </p>
        </div>
        <div className="flex items-center gap-2 text-xs px-3 py-1.5 rounded-full"
             style={{ background: 'hsl(142 76% 45% / 0.1)', border: '1px solid hsl(142 76% 45% / 0.3)', color: 'hsl(142 76% 55%)' }}>
          <div className="w-1.5 h-1.5 rounded-full bg-green-400 animate-pulse" />
          Realtime active
        </div>
      </div>

      {/* Stats */}
      {loading ? (
        <div className="grid grid-cols-2 xl:grid-cols-4 gap-4">
          {Array(4).fill(0).map((_, i) => <div key={i} className="glass-card p-5 h-28 skeleton" />)}
        </div>
      ) : (
        <div className="grid grid-cols-2 xl:grid-cols-4 gap-4">
          {STAT_CARDS.map(({ icon: Icon, label, value, change, color }) => (
            <div key={label} className="glass-card p-5 group">
              <div className="flex items-start justify-between mb-3">
                <div className="w-10 h-10 rounded-xl flex items-center justify-center transition-all"
                     style={{ background: `${color}20` }}>
                  <Icon size={18} style={{ color }} />
                </div>
                <div className="flex items-center gap-1 text-xs" style={{ color: 'hsl(142 76% 55%)' }}>
                  <ArrowUpRight size={12} />
                  <span className="truncate max-w-24">{change}</span>
                </div>
              </div>
              <div className="text-2xl font-bold mb-0.5" style={{ color: 'hsl(210 20% 95%)' }}>{value}</div>
              <div className="text-xs" style={{ color: 'hsl(210 15% 55%)' }}>{label}</div>
            </div>
          ))}
        </div>
      )}

      {/* Charts */}
      <div className="grid grid-cols-3 gap-4">
        <div className="glass-card p-5 col-span-2">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="text-sm font-semibold" style={{ color: 'hsl(210 20% 95%)' }}>Monument Scans</h3>
              <p className="text-xs mt-0.5" style={{ color: 'hsl(210 10% 40%)' }}>Daily activity this week</p>
            </div>
            <div className="flex items-center gap-1 text-xs" style={{ color: 'hsl(258 90% 75%)' }}>
              <TrendingUp size={12} /> +18.4%
            </div>
          </div>
          <ResponsiveContainer width="100%" height={180}>
            <AreaChart data={WEEKLY_DATA}>
              <defs>
                <linearGradient id="scanGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="hsl(258, 90%, 65%)" stopOpacity={0.35} />
                  <stop offset="95%" stopColor="hsl(258, 90%, 65%)" stopOpacity={0} />
                </linearGradient>
              </defs>
              <XAxis dataKey="day" tick={{ fill: 'hsl(210, 10%, 40%)', fontSize: 12 }} axisLine={false} tickLine={false} />
              <YAxis tick={{ fill: 'hsl(210, 10%, 40%)', fontSize: 12 }} axisLine={false} tickLine={false} />
              <Tooltip content={<CustomTooltip />} />
              <Area type="monotone" dataKey="scans" stroke="hsl(258, 90%, 65%)" strokeWidth={2} fill="url(#scanGrad)" />
            </AreaChart>
          </ResponsiveContainer>
        </div>

        {/* Country breakdown */}
        <div className="glass-card p-5">
          <h3 className="text-sm font-semibold mb-4" style={{ color: 'hsl(210 20% 95%)' }}>Top Countries</h3>
          <div className="space-y-3">
            {COUNTRY_DATA.map(({ country, users }, i) => (
              <div key={country}>
                <div className="flex justify-between text-xs mb-1">
                  <span style={{ color: 'hsl(210 15% 55%)' }}>{country}</span>
                  <span style={{ color: 'hsl(210 20% 95%)' }}>{users.toLocaleString()}</span>
                </div>
                <div className="h-1.5 rounded-full overflow-hidden" style={{ background: 'hsl(220 15% 18%)' }}>
                  <div className="h-full rounded-full transition-all duration-700"
                       style={{
                         width: `${(users / COUNTRY_DATA[0].users) * 100}%`,
                         background: `linear-gradient(90deg, hsl(${258 - i * 18} 90% 65%), hsl(${195 - i * 12} 100% 55%))`,
                       }} />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Bottom row */}
      <div className="grid grid-cols-3 gap-4">
        {/* Top Monuments */}
        <div className="glass-card p-5 col-span-2">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-sm font-semibold" style={{ color: 'hsl(210 20% 95%)' }}>Top Monuments</h3>
            <a href="/dashboard/monuments" className="text-xs" style={{ color: 'hsl(258 90% 75%)' }}>View all →</a>
          </div>
          {loading ? (
            <div className="space-y-2">{Array(5).fill(0).map((_, i) => <div key={i} className="h-10 skeleton rounded" />)}</div>
          ) : topMonuments.length === 0 ? (
            <div className="text-center py-8">
              <Telescope size={32} style={{ color: 'hsl(210 10% 35%)', margin: '0 auto 8px' }} />
              <p className="text-sm" style={{ color: 'hsl(210 10% 40%)' }}>No monuments yet</p>
              <a href="/dashboard/monuments/new" className="text-xs mt-2 block" style={{ color: 'hsl(258 90% 75%)' }}>
                Add your first monument →
              </a>
            </div>
          ) : (
            <div className="space-y-2">
              {topMonuments.map((m, i) => (
                <div key={m.id} className="flex items-center gap-3 p-2.5 rounded-lg"
                     style={{ background: 'hsl(220 22% 12%)' }}>
                  <div className="w-6 h-6 rounded-md flex items-center justify-center text-xs font-bold flex-shrink-0"
                       style={{ background: 'hsl(258 90% 65% / 0.2)', color: 'hsl(258 90% 75%)' }}>
                    {i + 1}
                  </div>
                  {m.thumbnail_url && (
                    <img src={m.thumbnail_url} alt={m.name} className="w-8 h-8 rounded-md object-cover flex-shrink-0" />
                  )}
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-medium truncate" style={{ color: 'hsl(210 20% 95%)' }}>{m.name}</div>
                    <div className="text-xs" style={{ color: 'hsl(210 10% 40%)' }}>{m.city}, {m.country}</div>
                  </div>
                  <div className="text-right">
                    <div className="text-sm font-semibold" style={{ color: 'hsl(258 90% 75%)' }}>
                      {(m.scan_count || 0).toLocaleString()}
                    </div>
                    <div className="text-xs" style={{ color: 'hsl(210 10% 40%)' }}>scans</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Recent Activity */}
        <div className="glass-card p-5">
          <h3 className="text-sm font-semibold mb-4" style={{ color: 'hsl(210 20% 95%)' }}>
            Recent Activity
            <span className="ml-2 text-xs px-1.5 py-0.5 rounded-full"
                  style={{ background: 'hsl(142 76% 45% / 0.15)', color: 'hsl(142 76% 55%)' }}>
              Live
            </span>
          </h3>
          <div className="space-y-2">
            {recentActivity.slice(0, 6).map((e, i) => (
              <div key={i} className="flex items-center gap-2 text-xs">
                <div className="w-1.5 h-1.5 rounded-full flex-shrink-0"
                     style={{ background: eventColor(e.event_type) }} />
                <span style={{ color: 'hsl(210 15% 65%)' }}>{eventLabel(e.event_type)}</span>
                <span className="ml-auto" style={{ color: 'hsl(210 10% 40%)' }}>
                  {formatRelative(e.created_at)}
                </span>
              </div>
            ))}
            {recentActivity.length === 0 && (
              <p className="text-xs text-center py-4" style={{ color: 'hsl(210 10% 40%)' }}>
                No recent activity
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

const eventLabel = (type: string) => ({
  monument_scan: '🏛️ Monument scanned',
  quiz_complete: '🎯 Quiz completed',
  chat_message: '💬 Chat message',
  narration_play: '🔊 Narration played',
  ar_placement: '📱 AR placed',
  daily_login: '👋 User logged in',
}[type] || `📊 ${type}`);

const eventColor = (type: string) => ({
  monument_scan: 'hsl(258 90% 65%)',
  quiz_complete: 'hsl(142 76% 45%)',
  chat_message: 'hsl(195 100% 55%)',
  narration_play: 'hsl(38 92% 55%)',
}[type] || 'hsl(210 15% 55%)');

const formatRelative = (ts: string) => {
  const diff = Date.now() - new Date(ts).getTime();
  const m = Math.floor(diff / 60000);
  const h = Math.floor(m / 60);
  if (m < 1) return 'just now';
  if (m < 60) return `${m}m ago`;
  return `${h}h ago`;
};
