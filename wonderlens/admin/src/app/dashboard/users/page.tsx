'use client';

import { useState, useEffect } from 'react';
import { collection, getDocs, orderBy, query } from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { Search, Shield, Mail, Calendar, Trophy } from 'lucide-react';

export default function UsersPage() {
  const [users, setUsers] = useState<any[]>([]);
  const [filtered, setFiltered] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');

  useEffect(() => {
    const fetch = async () => {
      try {
        const snap = await getDocs(query(collection(db, 'users'), orderBy('createdAt', 'desc')));
        const data = snap.docs.map(d => ({ id: d.id, ...d.data() }));
        setUsers(data);
        setFiltered(data);
      } catch (e) { console.error(e); }
      finally { setLoading(false); }
    };
    fetch();
  }, []);

  useEffect(() => {
    if (!search) return setFiltered(users);
    const q = search.toLowerCase();
    setFiltered(users.filter(u =>
      u.displayName?.toLowerCase().includes(q) ||
      u.email?.toLowerCase().includes(q)
    ));
  }, [search, users]);

  return (
    <div className="space-y-5 animate-fade-in-up">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold" style={{ color: 'hsl(210 20% 95%)' }}>Users</h1>
          <p className="text-sm mt-0.5" style={{ color: 'hsl(210 10% 45%)' }}>
            {filtered.length} registered explorers
          </p>
        </div>
      </div>

      <div className="glass-card p-4">
        <div className="relative">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2" style={{ color: 'hsl(210 10% 45%)' }} />
          <input className="input-field pl-8" placeholder="Search users..." value={search}
                 onChange={e => setSearch(e.target.value)} />
        </div>
      </div>

      <div className="glass-card overflow-hidden">
        {loading ? (
          <div className="p-8 space-y-3">{Array(8).fill(0).map((_, i) => <div key={i} className="h-14 skeleton rounded" />)}</div>
        ) : (
          <table className="data-table">
            <thead>
              <tr>
                <th>User</th>
                <th>Role</th>
                <th>XP / Level</th>
                <th>Streak</th>
                <th>Monuments</th>
                <th>Badges</th>
                <th>Joined</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map(u => (
                <tr key={u.id}>
                  <td>
                    <div className="flex items-center gap-3">
                      <div className="w-9 h-9 rounded-full flex items-center justify-center text-sm font-bold flex-shrink-0"
                           style={{ background: 'linear-gradient(135deg, hsl(258 90% 65%), hsl(195 100% 55%))' }}>
                        {u.displayName?.[0]?.toUpperCase() || '?'}
                      </div>
                      <div>
                        <div className="font-medium text-sm" style={{ color: 'hsl(210 20% 95%)' }}>
                          {u.displayName || 'Explorer'}
                        </div>
                        <div className="text-xs" style={{ color: 'hsl(210 10% 45%)' }}>{u.email}</div>
                      </div>
                    </div>
                  </td>
                  <td>
                    {u.role === 'admin' ? (
                      <span className="flex items-center gap-1.5 text-xs font-semibold"
                            style={{ color: 'hsl(258 90% 75%)' }}>
                        <Shield size={12} /> Admin
                      </span>
                    ) : (
                      <span className="text-xs" style={{ color: 'hsl(210 10% 45%)' }}>User</span>
                    )}
                  </td>
                  <td>
                    <div className="font-semibold text-sm" style={{ color: 'hsl(258 90% 75%)' }}>
                      {(u.xp || 0).toLocaleString()} XP
                    </div>
                    <div className="text-xs" style={{ color: 'hsl(210 10% 45%)' }}>Level {u.level || 1}</div>
                  </td>
                  <td>
                    <span className="flex items-center gap-1 text-sm font-medium"
                          style={{ color: u.streak > 0 ? 'hsl(38 92% 65%)' : 'hsl(210 10% 45%)' }}>
                      🔥 {u.streak || 0}
                    </span>
                  </td>
                  <td>
                    <span className="text-sm" style={{ color: 'hsl(210 15% 65%)' }}>
                      {(u.exploredMonuments || []).length}
                    </span>
                  </td>
                  <td>
                    <div className="flex gap-1">
                      {(u.badges || []).slice(0, 3).map((b: string) => (
                        <span key={b} className="text-base" title={b}>
                          {b === 'world_explorer' ? '🌍' : b === 'history_buff' ? '🏛️' : b === 'streak_king' ? '🔥' : '⭐'}
                        </span>
                      ))}
                      {(u.badges || []).length > 3 && (
                        <span className="text-xs" style={{ color: 'hsl(210 10% 45%)' }}>+{u.badges.length - 3}</span>
                      )}
                    </div>
                  </td>
                  <td>
                    <span className="text-xs" style={{ color: 'hsl(210 10% 45%)' }}>
                      {u.createdAt?.toDate?.()?.toLocaleDateString() || '—'}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
