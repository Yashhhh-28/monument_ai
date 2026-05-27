'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { supabase } from '@/lib/supabase';
import { Eye, EyeOff, Telescope, ArrowRight, Globe, AlertCircle } from 'lucide-react';

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const checkAdminRole = async (userId: string): Promise<boolean> => {
    const { data } = await supabase()
      .from('users')
      .select('role')
      .eq('id', userId)
      .single();
    return data?.role === 'admin';
  };

  const handleEmailLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email || !password) return;
    setLoading(true);
    setError('');

    const { data, error: authError } = await supabase().auth.signInWithPassword({ email, password });

    if (authError) {
      setError(mapError(authError.message));
      setLoading(false);
      return;
    }

    const isAdmin = await checkAdminRole(data.user.id);
    if (!isAdmin) {
      await supabase().auth.signOut();
      setError('Admin access required. Contact your system administrator.');
      setLoading(false);
      return;
    }

    router.push('/dashboard');
  };

  const handleGoogleLogin = async () => {
    setLoading(true);
    setError('');

    const { error: authError } = await supabase().auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: `${window.location.origin}/auth/callback` },
    });

    if (authError) {
      setError(mapError(authError.message));
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center relative overflow-hidden"
         style={{ background: 'hsl(222 25% 6%)' }}>

      {/* Background orbs */}
      <div className="absolute inset-0 overflow-hidden pointer-events-none">
        <div className="absolute top-1/4 left-1/4 w-96 h-96 rounded-full opacity-20"
             style={{ background: 'radial-gradient(circle, hsl(258 90% 65%), transparent 70%)', filter: 'blur(60px)' }} />
        <div className="absolute bottom-1/4 right-1/4 w-80 h-80 rounded-full opacity-15"
             style={{ background: 'radial-gradient(circle, hsl(195 100% 55%), transparent 70%)', filter: 'blur(60px)' }} />
        <div className="absolute top-3/4 left-1/3 w-64 h-64 rounded-full opacity-10"
             style={{ background: 'radial-gradient(circle, hsl(142 76% 45%), transparent 70%)', filter: 'blur(50px)' }} />
      </div>

      {/* Subtle grid */}
      <div className="absolute inset-0 opacity-[0.04]"
           style={{ backgroundImage: 'linear-gradient(hsl(258 90% 65% / 0.5) 1px, transparent 1px), linear-gradient(90deg, hsl(258 90% 65% / 0.5) 1px, transparent 1px)', backgroundSize: '50px 50px' }} />

      <div className="relative w-full max-w-md mx-4 animate-fade-in-up">
        {/* Logo */}
        <div className="text-center mb-8">
          <div className="inline-flex items-center justify-center w-16 h-16 rounded-2xl mb-4"
               style={{ background: 'linear-gradient(135deg, hsl(258 90% 65%), hsl(195 100% 55% / 0.8))', boxShadow: '0 0 40px hsl(258 90% 65% / 0.4)' }}>
            <Telescope size={32} color="white" />
          </div>
          <h1 className="text-3xl font-bold gradient-text">WonderLens</h1>
          <p className="text-sm mt-1" style={{ color: 'hsl(210 15% 55%)' }}>Admin Dashboard</p>
        </div>

        {/* Card */}
        <div className="glass-card p-8">
          <h2 className="text-xl font-semibold mb-1" style={{ color: 'hsl(210 20% 95%)' }}>Sign In</h2>
          <p className="text-sm mb-6" style={{ color: 'hsl(210 15% 55%)' }}>
            Access the monument management portal
          </p>

          <form onSubmit={handleEmailLogin} className="space-y-4">
            <div>
              <label className="block text-xs font-medium mb-1.5" style={{ color: 'hsl(210 15% 65%)' }}>
                Admin Email
              </label>
              <input
                id="email-input"
                type="email"
                value={email}
                onChange={e => setEmail(e.target.value)}
                className="input-field"
                placeholder="admin@wonderlens.app"
                required
                autoComplete="email"
              />
            </div>

            <div>
              <label className="block text-xs font-medium mb-1.5" style={{ color: 'hsl(210 15% 65%)' }}>
                Password
              </label>
              <div className="relative">
                <input
                  id="password-input"
                  type={showPass ? 'text' : 'password'}
                  value={password}
                  onChange={e => setPassword(e.target.value)}
                  className="input-field pr-10"
                  placeholder="••••••••"
                  required
                  autoComplete="current-password"
                />
                <button type="button" onClick={() => setShowPass(v => !v)}
                        className="absolute right-3 top-1/2 -translate-y-1/2"
                        style={{ color: 'hsl(210 15% 55%)' }}>
                  {showPass ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </div>

            {error && (
              <div className="flex items-start gap-2.5 rounded-lg p-3 text-sm"
                   style={{ background: 'hsl(0 84% 60% / 0.1)', border: '1px solid hsl(0 84% 60% / 0.3)', color: 'hsl(0 84% 70%)' }}>
                <AlertCircle size={16} className="mt-0.5 flex-shrink-0" />
                {error}
              </div>
            )}

            <button id="login-btn" type="submit" disabled={loading}
                    className="btn-primary w-full justify-center py-3">
              {loading ? (
                <span className="flex items-center gap-2">
                  <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                  Signing in...
                </span>
              ) : (
                <span className="flex items-center gap-2">
                  Sign In <ArrowRight size={16} />
                </span>
              )}
            </button>
          </form>

          <div className="relative my-5">
            <div className="absolute inset-0 flex items-center">
              <div className="w-full border-t" style={{ borderColor: 'hsl(220 15% 18%)' }} />
            </div>
            <div className="relative text-center text-xs" style={{ color: 'hsl(210 10% 40%)' }}>
              <span className="px-3" style={{ background: 'hsl(220 22% 10%)' }}>or continue with</span>
            </div>
          </div>

          <button id="google-login-btn" onClick={handleGoogleLogin} disabled={loading}
                  className="btn-secondary w-full justify-center py-3">
            <Globe size={16} />
            Continue with Google
          </button>
        </div>

        <p className="text-center text-xs mt-4" style={{ color: 'hsl(210 10% 40%)' }}>
          Powered by Supabase • WonderLens Admin v2.0
        </p>
      </div>
    </div>
  );
}

function mapError(msg: string): string {
  if (msg.includes('Invalid login')) return 'Incorrect email or password';
  if (msg.includes('Email not confirmed')) return 'Please confirm your email first';
  if (msg.includes('Too many requests')) return 'Too many attempts — please wait and try again';
  if (msg.includes('User not found')) return 'No admin account found with this email';
  return msg || 'Authentication failed. Please try again.';
}
