'use client';

import { useState, useEffect } from 'react';
import { collection, getDocs, orderBy, query, doc, updateDoc } from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { Plus, Search, Filter, MoreHorizontal, Edit2, Archive, Eye, Globe, Upload } from 'lucide-react';
import Link from 'next/link';

const STATUS_OPTIONS = ['all', 'active', 'draft', 'archived'];

export default function MonumentsPage() {
  const [monuments, setMonuments] = useState<any[]>([]);
  const [filtered, setFiltered] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [actionMenu, setActionMenu] = useState<string | null>(null);

  useEffect(() => {
    const fetchMonuments = async () => {
      try {
        const snap = await getDocs(query(collection(db, 'monuments'), orderBy('createdAt', 'desc')));
        const data = snap.docs.map(d => ({ id: d.id, ...d.data() }));
        setMonuments(data);
        setFiltered(data);
      } catch (e) {
        console.error(e);
      } finally {
        setLoading(false);
      }
    };
    fetchMonuments();
  }, []);

  useEffect(() => {
    let result = monuments;
    if (statusFilter !== 'all') result = result.filter(m => m.status === statusFilter);
    if (search) {
      const q = search.toLowerCase();
      result = result.filter(m =>
        m.name?.toLowerCase().includes(q) ||
        m.country?.toLowerCase().includes(q) ||
        m.city?.toLowerCase().includes(q)
      );
    }
    setFiltered(result);
  }, [search, statusFilter, monuments]);

  const archiveMonument = async (id: string) => {
    await updateDoc(doc(db, 'monuments', id), { status: 'archived', updatedAt: new Date() });
    setMonuments(prev => prev.map(m => m.id === id ? { ...m, status: 'archived' } : m));
    setActionMenu(null);
  };

  const publishMonument = async (id: string) => {
    await updateDoc(doc(db, 'monuments', id), { status: 'active', updatedAt: new Date() });
    setMonuments(prev => prev.map(m => m.id === id ? { ...m, status: 'active' } : m));
    setActionMenu(null);
  };

  return (
    <div className="space-y-5 animate-fade-in-up">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold" style={{ color: 'hsl(210 20% 95%)' }}>Monuments</h1>
          <p className="text-sm mt-0.5" style={{ color: 'hsl(210 10% 45%)' }}>
            {filtered.length} monuments total
          </p>
        </div>
        <Link href="/dashboard/monuments/new" className="btn-primary">
          <Plus size={16} /> Add Monument
        </Link>
      </div>

      {/* Filters */}
      <div className="glass-card p-4 flex items-center gap-3 flex-wrap">
        <div className="relative flex-1 min-w-48">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2" style={{ color: 'hsl(210 10% 45%)' }} />
          <input
            className="input-field pl-8"
            placeholder="Search monuments, countries..."
            value={search}
            onChange={e => setSearch(e.target.value)}
          />
        </div>
        <div className="flex gap-1.5">
          {STATUS_OPTIONS.map(s => (
            <button
              key={s}
              onClick={() => setStatusFilter(s)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-all capitalize ${statusFilter === s ? 'btn-primary py-1.5' : 'btn-secondary py-1.5'}`}
            >
              {s}
            </button>
          ))}
        </div>
      </div>

      {/* Table */}
      <div className="glass-card overflow-hidden">
        {loading ? (
          <div className="p-8 space-y-3">
            {Array(6).fill(0).map((_, i) => <div key={i} className="h-12 skeleton rounded" />)}
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-12 text-center">
            <Globe size={40} style={{ color: 'hsl(210 10% 35%)', margin: '0 auto 12px' }} />
            <p className="text-sm font-medium" style={{ color: 'hsl(210 15% 65%)' }}>No monuments found</p>
            <p className="text-xs mt-1" style={{ color: 'hsl(210 10% 45%)' }}>
              {search ? 'Try a different search term' : 'Add your first monument to get started'}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Monument</th>
                  <th>Location</th>
                  <th>Status</th>
                  <th>Scans</th>
                  <th>Model</th>
                  <th>Narration</th>
                  <th>XP</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {filtered.map(m => (
                  <tr key={m.id}>
                    <td>
                      <div className="flex items-center gap-3">
                        <div className="w-9 h-9 rounded-lg flex-shrink-0 overflow-hidden"
                             style={{ background: 'hsl(220 22% 15%)' }}>
                          {m.thumbnailUrl ? (
                            <img src={m.thumbnailUrl} alt={m.name} className="w-full h-full object-cover" />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center text-lg">🏛️</div>
                          )}
                        </div>
                        <div>
                          <div className="font-medium text-sm" style={{ color: 'hsl(210 20% 95%)' }}>
                            {m.name}
                          </div>
                          <div className="text-xs" style={{ color: 'hsl(210 10% 45%)' }}>
                            {m.historicalPeriod || 'Unknown period'}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td>
                      <div className="text-sm">{m.city}</div>
                      <div className="text-xs" style={{ color: 'hsl(210 10% 45%)' }}>{m.country}</div>
                    </td>
                    <td>
                      <span className={`badge-${m.status || 'draft'}`}>{m.status || 'draft'}</span>
                    </td>
                    <td>
                      <span className="font-semibold text-sm" style={{ color: 'hsl(258 90% 75%)' }}>
                        {(m.scanCount || 0).toLocaleString()}
                      </span>
                    </td>
                    <td>
                      {m.modelUrl ? (
                        <span className="flex items-center gap-1 text-xs" style={{ color: 'hsl(142 76% 55%)' }}>
                          ✓ Uploaded
                        </span>
                      ) : (
                        <span className="text-xs" style={{ color: 'hsl(0 84% 65%)' }}>Missing</span>
                      )}
                    </td>
                    <td>
                      {Object.keys(m.narrationUrls || {}).length > 0 ? (
                        <span className="text-xs" style={{ color: 'hsl(142 76% 55%)' }}>
                          {Object.keys(m.narrationUrls).join(', ')}
                        </span>
                      ) : (
                        <span className="text-xs" style={{ color: 'hsl(0 84% 65%)' }}>None</span>
                      )}
                    </td>
                    <td>
                      <span className="text-sm font-medium" style={{ color: 'hsl(38 92% 65%)' }}>
                        +{m.xpReward || 20}
                      </span>
                    </td>
                    <td>
                      <div className="relative">
                        <button
                          onClick={() => setActionMenu(actionMenu === m.id ? null : m.id)}
                          className="p-1.5 rounded-lg transition-colors"
                          style={{ color: 'hsl(210 10% 45%)' }}
                        >
                          <MoreHorizontal size={16} />
                        </button>
                        {actionMenu === m.id && (
                          <div className="absolute right-0 top-8 z-20 w-44 rounded-xl p-1 shadow-xl"
                               style={{ background: 'hsl(220 22% 12%)', border: '1px solid hsl(220 15% 20%)' }}>
                            <Link href={`/dashboard/monuments/${m.id}`}
                               className="flex items-center gap-2 px-3 py-2 text-sm rounded-lg transition-colors"
                               style={{ color: 'hsl(210 15% 65%)' }}
                               onClick={() => setActionMenu(null)}>
                              <Edit2 size={13} /> Edit
                            </Link>
                            <Link href={`/dashboard/models/upload?monumentId=${m.id}`}
                               className="flex items-center gap-2 px-3 py-2 text-sm rounded-lg transition-colors"
                               style={{ color: 'hsl(210 15% 65%)' }}
                               onClick={() => setActionMenu(null)}>
                              <Upload size={13} /> Upload Model
                            </Link>
                            {m.status !== 'active' && (
                              <button onClick={() => publishMonument(m.id)}
                                      className="flex items-center gap-2 px-3 py-2 text-sm rounded-lg w-full text-left transition-colors"
                                      style={{ color: 'hsl(142 76% 55%)' }}>
                                <Eye size={13} /> Publish
                              </button>
                            )}
                            {m.status !== 'archived' && (
                              <button onClick={() => archiveMonument(m.id)}
                                      className="flex items-center gap-2 px-3 py-2 text-sm rounded-lg w-full text-left transition-colors"
                                      style={{ color: 'hsl(0 84% 65%)' }}>
                                <Archive size={13} /> Archive
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
