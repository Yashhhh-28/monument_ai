-- ============================================================
-- Supabase Stored Procedures & Helper RPCs
-- Migration: 003_stored_procedures.sql
-- ============================================================

-- ─── Increment Scan Count (atomic) ───────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.increment_scan_count(monument_id UUID)
RETURNS void AS $$
  UPDATE public.monuments
  SET scan_count = scan_count + 1, updated_at = NOW()
  WHERE id = monument_id;
$$ LANGUAGE sql SECURITY DEFINER;

-- ─── Award XP (atomic level-up calculation) ──────────────────────────────────

CREATE OR REPLACE FUNCTION public.award_xp(p_user_id UUID, p_xp INTEGER)
RETURNS TABLE(total_xp INTEGER, new_level INTEGER, leveled_up BOOLEAN) AS $$
DECLARE
  v_current_xp INTEGER;
  v_current_level INTEGER;
  v_new_xp INTEGER;
  v_new_level INTEGER;
  -- Level thresholds
  v_thresholds INTEGER[] := ARRAY[0, 100, 250, 500, 900, 1500, 2300, 3400, 5000, 7000, 10000];
BEGIN
  SELECT xp, level INTO v_current_xp, v_current_level
  FROM public.users WHERE id = p_user_id FOR UPDATE;

  v_new_xp := v_current_xp + p_xp;

  -- Calculate new level
  v_new_level := v_current_level;
  FOR i IN v_current_level..array_length(v_thresholds, 1) - 1 LOOP
    IF v_new_xp >= v_thresholds[i + 1] THEN
      v_new_level := i + 1;
    ELSE
      EXIT;
    END IF;
  END LOOP;

  UPDATE public.users
  SET xp = v_new_xp,
      level = v_new_level,
      last_active_at = NOW()
  WHERE id = p_user_id;

  RETURN QUERY SELECT v_new_xp, v_new_level, (v_new_level > v_current_level);
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- ─── Award XP with Action (log event + award XP) ─────────────────────────────

CREATE OR REPLACE FUNCTION public.award_xp_action(
  p_user_id UUID,
  p_xp INTEGER,
  p_action TEXT,
  p_monument_id UUID DEFAULT NULL
)
RETURNS TABLE(total_xp INTEGER, new_level INTEGER, leveled_up BOOLEAN) AS $$
BEGIN
  -- Update streak if daily login
  IF p_action = 'daily_login' THEN
    UPDATE public.users
    SET streak = CASE
      WHEN DATE(last_active_at) = CURRENT_DATE - INTERVAL '1 day' THEN streak + 1
      WHEN DATE(last_active_at) < CURRENT_DATE - INTERVAL '1 day' THEN 1
      ELSE streak
    END
    WHERE id = p_user_id;
  END IF;

  -- Award XP and return result
  RETURN QUERY SELECT * FROM public.award_xp(p_user_id, p_xp);
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- ─── Refresh Leaderboard Materialized View ────────────────────────────────────

CREATE OR REPLACE FUNCTION public.refresh_leaderboard()
RETURNS void AS $$
  REFRESH MATERIALIZED VIEW CONCURRENTLY public.leaderboard;
$$ LANGUAGE sql SECURITY DEFINER;

-- ─── Get User Rank ────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.get_user_rank(p_user_id UUID)
RETURNS INTEGER AS $$
  SELECT rank::INTEGER FROM public.leaderboard WHERE user_id = p_user_id;
$$ LANGUAGE sql SECURITY DEFINER STABLE;

-- ─── Upsert Saved Experience ──────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.save_experience(
  p_user_id UUID,
  p_monument_id UUID,
  p_xp_earned INTEGER DEFAULT 0,
  p_narration_pct INTEGER DEFAULT 0
)
RETURNS void AS $$
BEGIN
  INSERT INTO public.saved_experiences (user_id, monument_id, xp_earned, narration_pct)
  VALUES (p_user_id, p_monument_id, p_xp_earned, p_narration_pct)
  ON CONFLICT (user_id, monument_id)
  DO UPDATE SET
    xp_earned = GREATEST(saved_experiences.xp_earned, p_xp_earned),
    narration_pct = GREATEST(saved_experiences.narration_pct, p_narration_pct),
    explored_at = NOW();
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- ─── Admin Statistics View ────────────────────────────────────────────────────

CREATE OR REPLACE VIEW public.admin_stats AS
SELECT
  (SELECT COUNT(*) FROM public.monuments WHERE status = 'active') AS active_monuments,
  (SELECT COUNT(*) FROM public.users WHERE role = 'user') AS total_users,
  (SELECT COUNT(*) FROM public.analytics_events WHERE event_type = 'monument_scan') AS total_scans,
  (SELECT COUNT(*) FROM public.chat_sessions) AS total_chat_sessions,
  (SELECT COUNT(*) FROM public.quiz_attempts) AS total_quizzes_completed,
  (SELECT COUNT(*) FROM public.saved_experiences) AS total_experiences,
  (SELECT COUNT(*) FROM public.offline_packs) AS total_offline_packs,
  (SELECT COALESCE(SUM(xp), 0) FROM public.users) AS total_xp_awarded;
