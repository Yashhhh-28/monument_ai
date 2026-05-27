'use client';

import { useState, useEffect } from 'react';
import { collection, getDocs, orderBy, query } from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { BarChart3, Users, Eye, MessageSquare, TrendingUp, Calendar } from 'lucide-react';
import {
  AreaChart, Area, XAxis, YAxis, Tooltip, ResponsiveContainer,
  BarChart, Bar, PieChart, Pie, Cell, Legend
} from 'recharts';

const COLORS = ['hsl(258, 90%, 65%)', 'hsl(195, 100%, 55%)', 'hsl(142, 76%, 45%)', 'hsl(38, 92%, 55%)', 'hsl(0, 84%, 60%)'];

const MONTHLY_DATA = [
  { month: 'Jan', users: 1200, scans: 3400, sessions: 890 },
  { month: 'Feb', users: 1900, scans: 5200, sessions: 1200 },
  { month: 'Mar', users: 2400, scans: 6800, sessions: 1600 },
  { month: 'Apr', users: 3100, scans: 8900, sessions: 2100 },
  { month: 'May', users: 4200, scans: 12400, sessions: 2800 },
  { month: 'Jun', users: 5800, scans: 16900, sessions: 3600 },
];

export default function AnalyticsPage() {
  const [topMonuments, setTopMonuments] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const fetch = async () => {
      try {
        const snap = await getDocs(collection(db, 'monuments'));
        const data = snap.docs
          .map(d => ({ name: d.data().name, scans: d.data().scanCount || 0, country: d.data().country }))
          .sort((a, b) => b.scans - a.scans)
          .slice(0, 8);
        setTopMonuments(data);
      } catch (e) { console.error(e); }
      finally { setLoading(false); }
    };
    fetch();
  }, []);

  const PIE_DATA = [
    { name: 'Monument Scan', value: 45 },
    { name: 'AR Experience', value: 28 },
    { name: 'Chatbot', value: 15 },
    { name: 'Narration', value: 12 },
  ];

  const CustomTooltip = ({ active, payload, label }: any) => {
    if (!active || !payload?.length) return null;
    return (
      <div className="rounded-xl p-3 shadow-xl" style={{ background: 'hsl(220 22% 10%)', border: '1px solid hsl(220 15% 18%)' }}>
        <p className="text-xs font-semibold mb-2" style={{ color: 'hsl(210 20% 95%)' }}>{label}</p>
        {payload.map((p: any) => (
          <p key={p.name} className="text-xs" style={{ color: p.color }}>
            {p.name}: {p.value.toLocaleString()}
          </p>
        ))}
      </div>
    );
  };

  return (
    <div className="space-y-5 animate-fade-in-up">
      <div>
        <h1 className="text-xl font-bold" style={{ color: 'hsl(210 20% 95%)' }}>Analytics</h1>
        <p className="text-sm mt-0.5" style={{ color: 'hsl(210 10% 45%)' }}>Platform performance metrics</p>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-4 gap-4">
        {[
          { icon: Users, label: 'Monthly Active Users', value: '5,847', change: '+28%', color: 'hsl(258 90% 65%)' },
          { icon: Eye, label: 'Total Scans', value: '53.7k', change: '+41%', color: 'hsl(195 100% 55%)' },
          { icon: MessageSquare, label: 'Chat Sessions', value: '12.4k', change: '+33%', color: 'hsl(142 76% 45%)' },
          { icon: TrendingUp, label: 'Avg Session', value: '8.2 min', change: '+12%', color: 'hsl(38 92% 55%)' },
        ].map(({ icon: Icon, label, value, change, color }) => (
          <div key={label} className="glass-card p-4">
            <div className="flex items-center gap-2 mb-2">
              <div className="w-8 h-8 rounded-lg flex items-center justify-center" style={{ background: `${color}20` }}>
                <Icon size={15} style={{ color }} />
              </div>
              <span className="text-xs px-2 py-0.5 rounded-full"
                    style={{ background: 'hsl(142 76% 45% / 0.1)', color: 'hsl(142 76% 55%)' }}>
                {change}
              </span>
            </div>
            <div className="text-xl font-bold" style={{ color: 'hsl(210 20% 95%)' }}>{value}</div>
            <div className="text-xs mt-0.5" style={{ color: 'hsl(210 10% 45%)' }}>{label}</div>
          </div>
        ))}
      </div>

      {/* Growth Chart */}
      <div className="glass-card p-5">
        <h3 className="text-sm font-semibold mb-4" style={{ color: 'hsl(210 20% 95%)' }}>
          Platform Growth (Monthly)
        </h3>
        <ResponsiveContainer width="100%" height={240}>
          <AreaChart data={MONTHLY_DATA}>
            <defs>
              <linearGradient id="usersGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="hsl(258, 90%, 65%)" stopOpacity={0.3} />
                <stop offset="95%" stopColor="hsl(258, 90%, 65%)" stopOpacity={0} />
              </linearGradient>
              <linearGradient id="scansGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="hsl(195, 100%, 55%)" stopOpacity={0.3} />
                <stop offset="95%" stopColor="hsl(195, 100%, 55%)" stopOpacity={0} />
              </linearGradient>
            </defs>
            <XAxis dataKey="month" tick={{ fill: 'hsl(210, 10%, 45%)', fontSize: 12 }} axisLine={false} tickLine={false} />
            <YAxis tick={{ fill: 'hsl(210, 10%, 45%)', fontSize: 12 }} axisLine={false} tickLine={false} />
            <Tooltip content={<CustomTooltip />} />
            <Area type="monotone" dataKey="users" name="Users" stroke="hsl(258, 90%, 65%)" strokeWidth={2} fill="url(#usersGrad)" />
            <Area type="monotone" dataKey="scans" name="Scans" stroke="hsl(195, 100%, 55%)" strokeWidth={2} fill="url(#scansGrad)" />
          </AreaChart>
        </ResponsiveContainer>
      </div>

      <div className="grid grid-cols-2 gap-4">
        {/* Top Monuments Bar Chart */}
        <div className="glass-card p-5">
          <h3 className="text-sm font-semibold mb-4" style={{ color: 'hsl(210 20% 95%)' }}>
            Top Monuments by Scans
          </h3>
          {loading ? (
            <div className="h-48 skeleton rounded" />
          ) : (
            <ResponsiveContainer width="100%" height={220}>
              <BarChart data={topMonuments} layout="vertical">
                <XAxis type="number" tick={{ fill: 'hsl(210, 10%, 45%)', fontSize: 11 }} axisLine={false} tickLine={false} />
                <YAxis type="category" dataKey="name" width={100} tick={{ fill: 'hsl(210, 15%, 65%)', fontSize: 11 }} axisLine={false} tickLine={false} />
                <Tooltip content={<CustomTooltip />} />
                <Bar dataKey="scans" fill="hsl(258, 90%, 65%)" radius={[0, 4, 4, 0]} />
              </BarChart>
            </ResponsiveContainer>
          )}
        </div>

        {/* Feature Usage Pie */}
        <div className="glass-card p-5">
          <h3 className="text-sm font-semibold mb-4" style={{ color: 'hsl(210 20% 95%)' }}>
            Feature Usage Breakdown
          </h3>
          <ResponsiveContainer width="100%" height={220}>
            <PieChart>
              <Pie data={PIE_DATA} cx="50%" cy="50%" innerRadius={55} outerRadius={90} paddingAngle={3} dataKey="value">
                {PIE_DATA.map((_, i) => <Cell key={i} fill={COLORS[i % COLORS.length]} />)}
              </Pie>
              <Tooltip formatter={(v: any) => `${v}%`}
                       contentStyle={{ background: 'hsl(220, 22%, 10%)', border: '1px solid hsl(220, 15%, 18%)', borderRadius: '8px', color: 'hsl(210, 20%, 95%)' }} />
              <Legend wrapperStyle={{ fontSize: '12px', color: 'hsl(210, 15%, 65%)' }} />
            </PieChart>
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  );
}
