-- ============================================================
-- WonderLens PostgreSQL Schema
-- Supabase Migration: 001_initial_schema.sql
-- ============================================================

-- Enable required extensions
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pg_trgm";     -- Fast text search
CREATE EXTENSION IF NOT EXISTS "postgis";      -- Geospatial queries (optional)

-- ─── ENUMS ──────────────────────────────────────────────────────────────────

CREATE TYPE monument_status AS ENUM ('draft', 'active', 'archived');
CREATE TYPE user_role AS ENUM ('user', 'admin');
CREATE TYPE difficulty_level AS ENUM ('easy', 'medium', 'hard');
CREATE TYPE asset_type AS ENUM ('model_3d', 'narration', 'thumbnail', 'panorama', 'offline_pack');
CREATE TYPE event_type AS ENUM (
  'monument_scan', 'ar_placement', 'narration_play',
  'quiz_complete', 'chat_message', 'pack_download', 'daily_login'
);

-- ─── USERS ──────────────────────────────────────────────────────────────────

CREATE TABLE public.users (
  id              UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email           TEXT,
  display_name    TEXT NOT NULL DEFAULT 'WonderLens Explorer',
  photo_url       TEXT,
  role            user_role NOT NULL DEFAULT 'user',
  xp              INTEGER NOT NULL DEFAULT 0 CHECK (xp >= 0),
  level           INTEGER NOT NULL DEFAULT 1 CHECK (level >= 1),
  streak          INTEGER NOT NULL DEFAULT 0 CHECK (streak >= 0),
  last_active_at  TIMESTAMPTZ DEFAULT NOW(),
  language        TEXT NOT NULL DEFAULT 'en',
  country         TEXT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_users_xp ON public.users (xp DESC);
CREATE INDEX idx_users_role ON public.users (role);

-- ─── MONUMENTS ──────────────────────────────────────────────────────────────

CREATE TABLE public.monuments (
  id                    UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  name                  TEXT NOT NULL,
  aliases               TEXT[] DEFAULT '{}',
  slug                  TEXT UNIQUE,
  country               TEXT NOT NULL,
  city                  TEXT,
  latitude              DOUBLE PRECISION,
  longitude             DOUBLE PRECISION,
  description           TEXT,
  historical_period     TEXT,
  year_built            INTEGER,
  architect             TEXT,
  cultural_significance TEXT,
  architectural_style   TEXT,
  fun_facts             TEXT[] DEFAULT '{}',
  tags                  TEXT[] DEFAULT '{}',
  thumbnail_url         TEXT,
  panorama_url          TEXT,
  xp_reward             INTEGER NOT NULL DEFAULT 20 CHECK (xp_reward > 0),
  scan_count            INTEGER NOT NULL DEFAULT 0,
  average_rating        NUMERIC(3,2) DEFAULT 0.0,
  is_offline_available  BOOLEAN NOT NULL DEFAULT FALSE,
  pack_size_bytes       BIGINT DEFAULT 0,
  status                monument_status NOT NULL DEFAULT 'draft',
  created_by            UUID REFERENCES public.users(id),
  created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Full-text search index
CREATE INDEX idx_monuments_name_trgm ON public.monuments USING GIN (name gin_trgm_ops);
CREATE INDEX idx_monuments_status ON public.monuments (status);
CREATE INDEX idx_monuments_scan_count ON public.monuments (scan_count DESC);
CREATE INDEX idx_monuments_location ON public.monuments (latitude, longitude) WHERE latitude IS NOT NULL;

-- Auto-generate slug from name
CREATE OR REPLACE FUNCTION generate_monument_slug()
RETURNS TRIGGER AS $$
BEGIN
  IF NEW.slug IS NULL THEN
    NEW.slug := LOWER(REGEXP_REPLACE(NEW.name, '[^a-zA-Z0-9]+', '-', 'g'));
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER monuments_slug_trigger
  BEFORE INSERT ON public.monuments
  FOR EACH ROW EXECUTE FUNCTION generate_monument_slug();

-- ─── MONUMENT ASSETS ─────────────────────────────────────────────────────────

CREATE TABLE public.monument_assets (
  id            UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  monument_id   UUID NOT NULL REFERENCES public.monuments(id) ON DELETE CASCADE,
  asset_type    asset_type NOT NULL,
  language      TEXT DEFAULT 'en',     -- For narrations: 'en', 'hi', 'fr', etc.
  storage_path  TEXT NOT NULL,         -- Supabase Storage path
  public_url    TEXT,                  -- CDN URL
  file_size     BIGINT,
  duration_secs INTEGER,               -- For audio files
  version       TEXT DEFAULT '1.0',
  is_active     BOOLEAN DEFAULT TRUE,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_assets_monument ON public.monument_assets (monument_id, asset_type);
CREATE INDEX idx_assets_language ON public.monument_assets (monument_id, asset_type, language);

-- ─── MONUMENT HOTSPOTS ───────────────────────────────────────────────────────

CREATE TABLE public.monument_hotspots (
  id            UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  monument_id   UUID NOT NULL REFERENCES public.monuments(id) ON DELETE CASCADE,
  label         TEXT NOT NULL,
  description   TEXT,
  position_x    NUMERIC(10, 6),
  position_y    NUMERIC(10, 6),
  position_z    NUMERIC(10, 6),
  narration_url TEXT,
  display_order INTEGER DEFAULT 0
);

CREATE INDEX idx_hotspots_monument ON public.monument_hotspots (monument_id);

-- ─── QUIZZES ────────────────────────────────────────────────────────────────

CREATE TABLE public.quizzes (
  id          UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  monument_id UUID NOT NULL REFERENCES public.monuments(id) ON DELETE CASCADE,
  difficulty  difficulty_level NOT NULL DEFAULT 'medium',
  xp_reward   INTEGER NOT NULL DEFAULT 60,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE public.quiz_questions (
  id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  quiz_id         UUID NOT NULL REFERENCES public.quizzes(id) ON DELETE CASCADE,
  question_text   TEXT NOT NULL,
  options         JSONB NOT NULL,        -- ["A) ...", "B) ...", "C) ...", "D) ..."]
  correct_answer  TEXT NOT NULL,         -- "A", "B", "C", or "D"
  explanation     TEXT,
  xp_reward       INTEGER DEFAULT 20,
  display_order   INTEGER DEFAULT 0
);

CREATE INDEX idx_questions_quiz ON public.quiz_questions (quiz_id, display_order);

CREATE TABLE public.quiz_attempts (
  id            UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id       UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  quiz_id       UUID NOT NULL REFERENCES public.quizzes(id) ON DELETE CASCADE,
  score         INTEGER NOT NULL,
  total         INTEGER NOT NULL,
  percentage    INTEGER GENERATED ALWAYS AS (ROUND(score * 100.0 / total)) STORED,
  xp_earned     INTEGER NOT NULL DEFAULT 0,
  answers       JSONB NOT NULL DEFAULT '{}',
  completed_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_attempts_user ON public.quiz_attempts (user_id, completed_at DESC);

-- ─── CHATBOT CONVERSATIONS ────────────────────────────────────────────────────

CREATE TABLE public.chat_sessions (
  id            UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id       UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  monument_id   UUID REFERENCES public.monuments(id) ON DELETE SET NULL,
  monument_name TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE public.chat_messages (
  id          UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  session_id  UUID NOT NULL REFERENCES public.chat_sessions(id) ON DELETE CASCADE,
  role        TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
  content     TEXT NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_sessions_user ON public.chat_sessions (user_id, updated_at DESC);
CREATE INDEX idx_messages_session ON public.chat_messages (session_id, created_at ASC);

-- ─── SAVED EXPERIENCES ────────────────────────────────────────────────────────

CREATE TABLE public.saved_experiences (
  id            UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id       UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  monument_id   UUID NOT NULL REFERENCES public.monuments(id) ON DELETE CASCADE,
  explored_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  xp_earned     INTEGER DEFAULT 0,
  narration_pct INTEGER DEFAULT 0,   -- % of narration completed
  UNIQUE(user_id, monument_id)
);

CREATE INDEX idx_experiences_user ON public.saved_experiences (user_id, explored_at DESC);

-- ─── OFFLINE PACKS ───────────────────────────────────────────────────────────

CREATE TABLE public.offline_packs (
  id                UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  monument_id       UUID NOT NULL REFERENCES public.monuments(id) ON DELETE CASCADE,
  version           TEXT NOT NULL DEFAULT '1.0.0',
  total_size_bytes  BIGINT NOT NULL DEFAULT 0,
  manifest          JSONB NOT NULL DEFAULT '{}',  -- { files: [{path, size, hash}] }
  download_url      TEXT,
  checksum          TEXT,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(monument_id)
);

-- ─── ACHIEVEMENTS ────────────────────────────────────────────────────────────

CREATE TABLE public.achievements (
  id          UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  slug        TEXT UNIQUE NOT NULL,
  title       TEXT NOT NULL,
  description TEXT,
  icon_url    TEXT,
  xp_reward   INTEGER DEFAULT 0,
  condition   JSONB NOT NULL DEFAULT '{}'  -- { type: 'scan_count', threshold: 10 }
);

CREATE TABLE public.user_achievements (
  user_id        UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  achievement_id UUID NOT NULL REFERENCES public.achievements(id) ON DELETE CASCADE,
  earned_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, achievement_id)
);

-- ─── ANALYTICS EVENTS ────────────────────────────────────────────────────────

CREATE TABLE public.analytics_events (
  id            BIGSERIAL PRIMARY KEY,
  user_id       UUID REFERENCES public.users(id) ON DELETE SET NULL,
  monument_id   UUID REFERENCES public.monuments(id) ON DELETE SET NULL,
  event_type    event_type NOT NULL,
  metadata      JSONB DEFAULT '{}',
  session_id    TEXT,
  ip_hash       TEXT,   -- Hashed for privacy
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_analytics_user ON public.analytics_events (user_id, created_at DESC);
CREATE INDEX idx_analytics_monument ON public.analytics_events (monument_id, event_type);
CREATE INDEX idx_analytics_type_date ON public.analytics_events (event_type, created_at DESC);

-- ─── LEADERBOARD (materialized view) ─────────────────────────────────────────

CREATE MATERIALIZED VIEW public.leaderboard AS
  SELECT
    u.id AS user_id,
    u.display_name,
    u.photo_url,
    u.xp,
    u.level,
    u.streak,
    u.country,
    COUNT(DISTINCT se.monument_id) AS monuments_explored,
    COUNT(DISTINCT ua.achievement_id) AS badge_count,
    RANK() OVER (ORDER BY u.xp DESC) AS rank
  FROM public.users u
  LEFT JOIN public.saved_experiences se ON se.user_id = u.id
  LEFT JOIN public.user_achievements ua ON ua.user_id = u.id
  WHERE u.role = 'user'
  GROUP BY u.id, u.display_name, u.photo_url, u.xp, u.level, u.streak, u.country
  ORDER BY u.xp DESC
  LIMIT 100;

CREATE UNIQUE INDEX idx_leaderboard_user ON public.leaderboard (user_id);

-- ─── UPDATED_AT TRIGGERS ────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION update_updated_at()
RETURNS TRIGGER AS $$
BEGIN NEW.updated_at = NOW(); RETURN NEW; END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER users_updated_at BEFORE UPDATE ON public.users
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();
CREATE TRIGGER monuments_updated_at BEFORE UPDATE ON public.monuments
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();
CREATE TRIGGER sessions_updated_at BEFORE UPDATE ON public.chat_sessions
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();
CREATE TRIGGER packs_updated_at BEFORE UPDATE ON public.offline_packs
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();
