-- ============================================================
-- WonderLens Row Level Security Policies
-- Migration: 002_rls_policies.sql
-- ============================================================

-- Enable RLS on all tables
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.monuments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.monument_assets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.monument_hotspots ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.quizzes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.quiz_questions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.quiz_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.saved_experiences ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.offline_packs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.achievements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_achievements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.analytics_events ENABLE ROW LEVEL SECURITY;

-- ─── HELPER FUNCTIONS ───────────────────────────────────────────────────────

-- Check if current user is admin
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.users
    WHERE id = auth.uid() AND role = 'admin'
  );
$$ LANGUAGE sql SECURITY DEFINER STABLE;

-- ─── USERS POLICIES ─────────────────────────────────────────────────────────

-- Users can read their own profile
CREATE POLICY "users_read_own" ON public.users
  FOR SELECT USING (auth.uid() = id);

-- Admins can read all users
CREATE POLICY "admins_read_all_users" ON public.users
  FOR SELECT USING (public.is_admin());

-- Users can update their own profile (restricted fields)
CREATE POLICY "users_update_own" ON public.users
  FOR UPDATE USING (auth.uid() = id)
  WITH CHECK (
    auth.uid() = id
    AND role = (SELECT role FROM public.users WHERE id = auth.uid())  -- Cannot change own role
  );

-- Admins can update any user
CREATE POLICY "admins_update_users" ON public.users
  FOR UPDATE USING (public.is_admin());

-- Auto-insert on signup (via trigger)
CREATE POLICY "users_insert_own" ON public.users
  FOR INSERT WITH CHECK (auth.uid() = id);

-- ─── MONUMENTS POLICIES ──────────────────────────────────────────────────────

-- Anyone authenticated can read active monuments
CREATE POLICY "monuments_read_active" ON public.monuments
  FOR SELECT USING (status = 'active' OR public.is_admin());

-- Only admins can insert/update/delete
CREATE POLICY "admins_write_monuments" ON public.monuments
  FOR ALL USING (public.is_admin());

-- ─── MONUMENT ASSETS POLICIES ────────────────────────────────────────────────

CREATE POLICY "assets_read_active" ON public.monument_assets
  FOR SELECT USING (
    is_active = TRUE
    AND EXISTS (
      SELECT 1 FROM public.monuments
      WHERE id = monument_assets.monument_id AND (status = 'active' OR public.is_admin())
    )
  );

CREATE POLICY "admins_write_assets" ON public.monument_assets
  FOR ALL USING (public.is_admin());

-- ─── HOTSPOTS POLICIES ───────────────────────────────────────────────────────

CREATE POLICY "hotspots_read" ON public.monument_hotspots
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM public.monuments
      WHERE id = monument_hotspots.monument_id AND (status = 'active' OR public.is_admin())
    )
  );

CREATE POLICY "admins_write_hotspots" ON public.monument_hotspots
  FOR ALL USING (public.is_admin());

-- ─── QUIZZES POLICIES ────────────────────────────────────────────────────────

CREATE POLICY "quizzes_read" ON public.quizzes
  FOR SELECT USING (TRUE);  -- All authenticated users can read quizzes

CREATE POLICY "admins_write_quizzes" ON public.quizzes
  FOR ALL USING (public.is_admin());

CREATE POLICY "questions_read" ON public.quiz_questions
  FOR SELECT USING (TRUE);

CREATE POLICY "admins_write_questions" ON public.quiz_questions
  FOR ALL USING (public.is_admin());

-- Users manage their own attempts
CREATE POLICY "attempts_own" ON public.quiz_attempts
  FOR ALL USING (auth.uid() = user_id);

CREATE POLICY "admins_read_attempts" ON public.quiz_attempts
  FOR SELECT USING (public.is_admin());

-- ─── CHAT POLICIES ───────────────────────────────────────────────────────────

CREATE POLICY "chat_sessions_own" ON public.chat_sessions
  FOR ALL USING (auth.uid() = user_id);

CREATE POLICY "chat_messages_own" ON public.chat_messages
  FOR ALL USING (
    EXISTS (
      SELECT 1 FROM public.chat_sessions
      WHERE id = chat_messages.session_id AND user_id = auth.uid()
    )
  );

-- ─── SAVED EXPERIENCES POLICIES ──────────────────────────────────────────────

CREATE POLICY "experiences_own" ON public.saved_experiences
  FOR ALL USING (auth.uid() = user_id);

CREATE POLICY "admins_read_experiences" ON public.saved_experiences
  FOR SELECT USING (public.is_admin());

-- ─── OFFLINE PACKS POLICIES ──────────────────────────────────────────────────

CREATE POLICY "packs_read" ON public.offline_packs
  FOR SELECT USING (TRUE);   -- All users can list packs

CREATE POLICY "admins_write_packs" ON public.offline_packs
  FOR ALL USING (public.is_admin());

-- ─── ACHIEVEMENTS POLICIES ───────────────────────────────────────────────────

CREATE POLICY "achievements_read" ON public.achievements
  FOR SELECT USING (TRUE);

CREATE POLICY "user_achievements_read" ON public.user_achievements
  FOR SELECT USING (auth.uid() = user_id OR public.is_admin());

CREATE POLICY "user_achievements_insert" ON public.user_achievements
  FOR INSERT WITH CHECK (auth.uid() = user_id);

-- ─── ANALYTICS POLICIES ──────────────────────────────────────────────────────

CREATE POLICY "analytics_insert" ON public.analytics_events
  FOR INSERT WITH CHECK (auth.uid() = user_id);

CREATE POLICY "analytics_read_own" ON public.analytics_events
  FOR SELECT USING (auth.uid() = user_id);

CREATE POLICY "admins_read_all_analytics" ON public.analytics_events
  FOR SELECT USING (public.is_admin());

-- ─── STORAGE POLICIES ────────────────────────────────────────────────────────

-- These are set in Supabase Dashboard, but documented here:

-- Bucket: monument-models
--   SELECT: authenticated users for public files
--   INSERT/UPDATE/DELETE: admin only

-- Bucket: monument-narrations
--   SELECT: authenticated users
--   INSERT/UPDATE/DELETE: admin only

-- Bucket: monument-thumbnails
--   SELECT: public (no auth)
--   INSERT/UPDATE/DELETE: admin only

-- Bucket: offline-packs
--   SELECT: authenticated users
--   INSERT/UPDATE/DELETE: admin only
