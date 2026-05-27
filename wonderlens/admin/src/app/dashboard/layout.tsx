'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { supabase } from '@/lib/supabase';
import {
  LayoutDashboard, Map, Box, Mic, HelpCircle, BarChart3,
  Users, Download, LogOut, Telescope, ChevronRight, Bell, Settings, Database
} from 'lucide-react';

const NAV_ITEMS = [
  { icon: LayoutDashboard, label: 'Dashboard', href: '/dashboard' },
  { icon: Map, label: 'Monuments', href: '/dashboard/monuments' },
  { icon: Box, label: '3D Models', href: '/dashboard/models' },
  { icon: Mic, label: 'Narrations', href: '/dashboard/narrations' },
  { icon: HelpCircle, label: 'Quizzes', href: '/dashboard/quizzes' },
  { icon: BarChart3, label: 'Analytics', href: '/dashboard/analytics' },
  { icon: Users, label: 'Users', href: '/dashboard/users' },
  { icon: Download, label: 'Offline Packs', href: '/dashboard/packs' },
];

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [user, setUser] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const init = async () => {
      const { data: { session } } = await supabase().auth.getSession();
      if (!session) { router.push('/login'); return; }

      // Verify admin role from PostgreSQL
      const { data: profile } = await supabase()
        .from('users')
        .select('role, display_name, email')
        .eq('id', session.user.id)
        .single();

      if (profile?.role !== 'admin') {
        await supabase().auth.signOut();
        router.push('/login');
        return;
      }

      setUser({ ...session.user, ...profile });
      setLoading(false);
    };

    init();

    const { data: { subscription } } = supabase().auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_OUT') router.push('/login');
    });

    return () => subscription.unsubscribe();
  }, [router]);

  const handleSignOut = async () => {
    await supabase().auth.signOut();
    router.push('/login');
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center" style={{ background: 'hsl(222 25% 6%)' }}>
        <div className="text-center">
          <div className="w-12 h-12 border-2 border-t-transparent rounded-full animate-spin mx-auto mb-4"
               style={{ borderColor: 'hsl(258 90% 65% / 0.3)', borderTopColor: 'hsl(258 90% 65%)' }} />
          <p style={{ color: 'hsl(210 15% 55%)' }}>Loading WonderLens Admin...</p>
        </div>
      </div>
    );
  }

  const activeNav = NAV_ITEMS.find(n =>
    pathname === n.href || (n.href !== '/dashboard' && pathname.startsWith(n.href))
  );

  return (
    <div className="flex h-screen overflow-hidden" style={{ background: 'hsl(222 25% 6%)' }}>
      {/* Sidebar */}
      <aside className="w-60 flex-shrink-0 flex flex-col"
             style={{ background: 'hsl(220 22% 8%)', borderRight: '1px solid hsl(220 15% 14%)' }}>

        {/* Logo */}
        <div className="flex items-center gap-3 p-5 pb-4">
          <div className="w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0"
               style={{ background: 'linear-gradient(135deg, hsl(258 90% 65%), hsl(195 100% 55% / 0.8))' }}>
            <Telescope size={18} color="white" />
          </div>
          <div>
            <div className="text-sm font-bold gradient-text">WonderLens</div>
            <div className="text-xs flex items-center gap-1" style={{ color: 'hsl(210 10% 40%)' }}>
              <Database size={9} /> Supabase
            </div>
          </div>
        </div>

        {/* Navigation */}
        <nav className="flex-1 p-3 space-y-0.5 overflow-y-auto">
          {NAV_ITEMS.map(({ icon: Icon, label, href }) => {
            const active = pathname === href || (href !== '/dashboard' && pathname.startsWith(href));
            return (
              <Link key={href} href={href} className={`sidebar-link ${active ? 'active' : ''}`}>
                <Icon size={16} />
                <span>{label}</span>
                {active && <ChevronRight size={12} className="ml-auto" />}
              </Link>
            );
          })}
        </nav>

        {/* Bottom */}
        <div className="p-3 border-t" style={{ borderColor: 'hsl(220 15% 14%)' }}>
          <Link href="/dashboard/settings" className="sidebar-link">
            <Settings size={16} />
            Settings
          </Link>
          <button onClick={handleSignOut}
                  className="sidebar-link w-full text-left mt-0.5"
                  style={{ color: 'hsl(0 84% 65%)' }}>
            <LogOut size={16} />
            Sign Out
          </button>
          <div className="flex items-center gap-2.5 mt-3 p-2.5 rounded-xl"
               style={{ background: 'hsl(220 22% 12%)' }}>
            <div className="w-8 h-8 rounded-full flex items-center justify-center text-sm font-bold flex-shrink-0"
                 style={{ background: 'linear-gradient(135deg, hsl(258 90% 65%), hsl(195 100% 55%))' }}>
              {user?.display_name?.[0]?.toUpperCase() || user?.email?.[0]?.toUpperCase() || 'A'}
            </div>
            <div className="flex-1 min-w-0">
              <div className="text-xs font-medium truncate" style={{ color: 'hsl(210 20% 95%)' }}>
                {user?.display_name || 'Admin'}
              </div>
              <div className="text-xs truncate" style={{ color: 'hsl(210 10% 40%)' }}>
                {user?.email}
              </div>
            </div>
          </div>
        </div>
      </aside>

      {/* Main */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        {/* Top bar */}
        <header className="flex items-center justify-between px-6 py-4 flex-shrink-0"
                style={{ borderBottom: '1px solid hsl(220 15% 14%)', background: 'hsl(220 22% 8% / 0.8)', backdropFilter: 'blur(12px)' }}>
          <div>
            <h1 className="text-sm font-semibold" style={{ color: 'hsl(210 20% 95%)' }}>
              {activeNav?.label || 'Dashboard'}
            </h1>
            <p className="text-xs" style={{ color: 'hsl(210 10% 40%)' }}>
              {new Date().toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <div className="flex items-center gap-1.5 text-xs px-2.5 py-1.5 rounded-full"
                 style={{ background: 'hsl(142 76% 45% / 0.1)', border: '1px solid hsl(142 76% 45% / 0.3)', color: 'hsl(142 76% 55%)' }}>
              <div className="w-1.5 h-1.5 rounded-full bg-green-400 animate-pulse" />
              Supabase Connected
            </div>
            <button className="btn-secondary px-2 py-2">
              <Bell size={16} />
            </button>
          </div>
        </header>

        <main className="flex-1 overflow-y-auto p-6">
          {children}
        </main>
      </div>
    </div>
  );
}
