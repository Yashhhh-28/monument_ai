'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { collection, addDoc } from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { ArrowLeft, Save, Plus, Trash2 } from 'lucide-react';
import Link from 'next/link';

export default function NewMonumentPage() {
  const router = useRouter();
  const [saving, setSaving] = useState(false);
  const [funFacts, setFunFacts] = useState(['']);
  const [form, setForm] = useState({
    name: '', country: '', city: '', description: '',
    historicalPeriod: '', yearBuilt: '', architect: '',
    culturalSignificance: '', architecturalStyle: '',
    lat: '', lng: '', xpReward: '20', status: 'draft',
  });

  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) =>
    setForm(prev => ({ ...prev, [k]: e.target.value }));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const monument = {
        name: form.name,
        country: form.country,
        city: form.city,
        description: form.description,
        historicalPeriod: form.historicalPeriod,
        yearBuilt: form.yearBuilt ? parseInt(form.yearBuilt) : null,
        architect: form.architect || null,
        culturalSignificance: form.culturalSignificance,
        architecturalStyle: form.architecturalStyle,
        location: form.lat && form.lng ? { latitude: parseFloat(form.lat), longitude: parseFloat(form.lng) } : null,
        funFacts: funFacts.filter(f => f.trim()),
        xpReward: parseInt(form.xpReward),
        status: form.status,
        scanCount: 0,
        averageRating: 0,
        narrationUrls: {},
        modelUrl: null,
        thumbnailUrl: null,
        isOfflineAvailable: false,
        tags: [],
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      await addDoc(collection(db, 'monuments'), monument);
      router.push('/dashboard/monuments');
    } catch (e) {
      console.error('Failed to create monument:', e);
      alert('Failed to create monument');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="max-w-3xl mx-auto space-y-5 animate-fade-in-up">
      <div className="flex items-center gap-3">
        <Link href="/dashboard/monuments" className="btn-secondary px-2 py-2">
          <ArrowLeft size={16} />
        </Link>
        <div>
          <h1 className="text-xl font-bold" style={{ color: 'hsl(210 20% 95%)' }}>Add New Monument</h1>
          <p className="text-sm" style={{ color: 'hsl(210 10% 45%)' }}>Create a new monument entry</p>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4">
        {/* Basic Info */}
        <div className="glass-card p-5 space-y-4">
          <h2 className="text-sm font-semibold" style={{ color: 'hsl(210 20% 95%)' }}>Basic Information</h2>
          <div className="grid grid-cols-2 gap-4">
            <div className="col-span-2">
              <label className="block text-xs font-medium mb-1.5" style={{ color: 'hsl(210 15% 65%)' }}>
                Monument Name *
              </label>
              <input className="input-field" placeholder="e.g. Taj Mahal" value={form.name}
                     onChange={set('name')} required />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1.5" style={{ color: 'hsl(210 15% 65%)' }}>Country *</label>
              <input className="input-field" placeholder="India" value={form.country} onChange={set('country')} required />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1.5" style={{ color: 'hsl(210 15% 65%)' }}>City</label>
              <input className="input-field" placeholder="Agra" value={form.city} onChange={set('city')} />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1.5" style={{ color: 'hsl(210 15% 65%)' }}>Historical Period</label>
              <input className="input-field" placeholder="Mughal Empire" value={form.historicalPeriod} onChange={set('historicalPeriod')} />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1.5" style={{ color: 'hsl(210 15% 65%)' }}>Year Built</label>
              <input className="input-field" type="number" placeholder="1653" value={form.yearBuilt} onChange={set('yearBuilt')} />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1.5" style={{ color: 'hsl(210 15% 65%)' }}>Architect</label>
              <input className="input-field" placeholder="Ustad Ahmad Lahauri" value={form.architect} onChange={set('architect')} />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1.5" style={{ color: 'hsl(210 15% 65%)' }}>Architectural Style</label>
              <input className="input-field" placeholder="Mughal Architecture" value={form.architecturalStyle} onChange={set('architecturalStyle')} />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1.5" style={{ color: 'hsl(210 15% 65%)' }}>Description</label>
            <textarea className="input-field resize-none" rows={3} placeholder="A brief description..."
                      value={form.description} onChange={set('description') as any} />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1.5" style={{ color: 'hsl(210 15% 65%)' }}>Cultural Significance</label>
            <textarea className="input-field resize-none" rows={3} placeholder="Cultural importance..."
                      value={form.culturalSignificance} onChange={set('culturalSignificance') as any} />
          </div>
        </div>

        {/* Location */}
        <div className="glass-card p-5 space-y-4">
          <h2 className="text-sm font-semibold" style={{ color: 'hsl(210 20% 95%)' }}>Location Coordinates</h2>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium mb-1.5" style={{ color: 'hsl(210 15% 65%)' }}>Latitude</label>
              <input className="input-field" placeholder="27.1751" value={form.lat} onChange={set('lat')} />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1.5" style={{ color: 'hsl(210 15% 65%)' }}>Longitude</label>
              <input className="input-field" placeholder="78.0421" value={form.lng} onChange={set('lng')} />
            </div>
          </div>
        </div>

        {/* Fun Facts */}
        <div className="glass-card p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold" style={{ color: 'hsl(210 20% 95%)' }}>Fun Facts</h2>
            <button type="button" onClick={() => setFunFacts([...funFacts, ''])} className="btn-secondary px-2 py-1.5 text-xs">
              <Plus size={12} /> Add
            </button>
          </div>
          {funFacts.map((f, i) => (
            <div key={i} className="flex gap-2">
              <input
                className="input-field flex-1"
                placeholder={`Fun fact ${i + 1}...`}
                value={f}
                onChange={e => {
                  const updated = [...funFacts];
                  updated[i] = e.target.value;
                  setFunFacts(updated);
                }}
              />
              {funFacts.length > 1 && (
                <button type="button" onClick={() => setFunFacts(funFacts.filter((_, idx) => idx !== i))}
                        className="p-2 rounded-lg" style={{ color: 'hsl(0 84% 65%)' }}>
                  <Trash2 size={14} />
                </button>
              )}
            </div>
          ))}
        </div>

        {/* Settings */}
        <div className="glass-card p-5 grid grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium mb-1.5" style={{ color: 'hsl(210 15% 65%)' }}>Status</label>
            <select className="input-field" value={form.status} onChange={set('status') as any}>
              <option value="draft">Draft</option>
              <option value="active">Active (Published)</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1.5" style={{ color: 'hsl(210 15% 65%)' }}>XP Reward</label>
            <input className="input-field" type="number" min="5" max="200" value={form.xpReward} onChange={set('xpReward')} />
          </div>
        </div>

        <div className="flex gap-3 justify-end">
          <Link href="/dashboard/monuments" className="btn-secondary">Cancel</Link>
          <button type="submit" disabled={saving} className="btn-primary">
            {saving ? (
              <span className="flex items-center gap-2">
                <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                Saving...
              </span>
            ) : (
              <><Save size={16} /> Save Monument</>
            )}
          </button>
        </div>
      </form>
    </div>
  );
}
