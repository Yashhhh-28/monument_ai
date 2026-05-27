-- ============================================================
-- Migration 004: Cloudinary Media Infrastructure
-- Replaces Supabase Storage + Cloudflare R2 with Cloudinary
-- Run this in Supabase SQL Editor after 003_stored_procedures.sql
-- ============================================================

-- ─── Add Cloudinary columns to monument_assets ────────────────────────────────
ALTER TABLE public.monument_assets
  ADD COLUMN IF NOT EXISTS cloudinary_public_id  TEXT,
  ADD COLUMN IF NOT EXISTS cloudinary_resource_type TEXT DEFAULT 'image'
    CHECK (cloudinary_resource_type IN ('image', 'video', 'raw'));

-- Create index for fast lookups by Cloudinary public_id
CREATE INDEX IF NOT EXISTS idx_monument_assets_cloudinary_public_id
  ON public.monument_assets (cloudinary_public_id)
  WHERE cloudinary_public_id IS NOT NULL;

-- ─── Add Cloudinary columns to offline_packs ──────────────────────────────────
ALTER TABLE public.offline_packs
  ADD COLUMN IF NOT EXISTS cloudinary_public_id TEXT;

CREATE INDEX IF NOT EXISTS idx_offline_packs_cloudinary_public_id
  ON public.offline_packs (cloudinary_public_id)
  WHERE cloudinary_public_id IS NOT NULL;

-- ─── Drop Supabase Storage-specific columns (kept as nullable for migration safety) ─
-- Note: storage_path referenced Supabase Storage paths; no longer needed going forward
-- We keep it nullable rather than drop it to avoid breaking existing data
ALTER TABLE public.monument_assets
  ALTER COLUMN storage_path DROP NOT NULL;

-- ─── Add asset_version for cache invalidation ─────────────────────────────────
ALTER TABLE public.monument_assets
  ADD COLUMN IF NOT EXISTS asset_version INTEGER DEFAULT 1;

ALTER TABLE public.offline_packs
  ADD COLUMN IF NOT EXISTS asset_version INTEGER DEFAULT 1;

-- ─── Add AI provider tracking to analytics ────────────────────────────────────
-- monument_assets already stores cloudinary metadata; add AI provider to chat/quiz
ALTER TABLE public.chat_messages
  ADD COLUMN IF NOT EXISTS ai_provider TEXT DEFAULT 'gemini'
    CHECK (ai_provider IN ('gemini', 'groq', 'cache', 'none'));

-- ─── View: monument media summary ─────────────────────────────────────────────
-- Useful for admin dashboard to see what media each monument has
CREATE OR REPLACE VIEW public.monument_media_summary AS
SELECT
  m.id AS monument_id,
  m.name AS monument_name,
  m.status,
  -- Asset presence flags
  BOOL_OR(ma.asset_type = 'thumbnail')    AS has_thumbnail,
  BOOL_OR(ma.asset_type = 'model_3d')     AS has_3d_model,
  BOOL_OR(ma.asset_type = 'narration')    AS has_narration,
  BOOL_OR(ma.asset_type = 'panorama')     AS has_panorama,
  BOOL_OR(ma.asset_type = 'offline_pack') AS has_offline_pack,
  -- Cloudinary upload progress
  COUNT(ma.id) FILTER (WHERE ma.cloudinary_public_id IS NOT NULL) AS cloudinary_assets,
  COUNT(ma.id) AS total_assets,
  -- Total media size in MB
  ROUND(SUM(COALESCE(ma.file_size, 0))::NUMERIC / 1048576, 2) AS total_size_mb
FROM public.monuments m
LEFT JOIN public.monument_assets ma ON ma.monument_id = m.id AND ma.is_active = TRUE
GROUP BY m.id, m.name, m.status;

COMMENT ON VIEW public.monument_media_summary IS
  'Overview of Cloudinary media assets per monument for admin dashboard.';

-- ─── Function: get_monument_media_urls ───────────────────────────────────────
-- Returns all Cloudinary public_ids for a monument (for URL generation server-side)
CREATE OR REPLACE FUNCTION public.get_monument_cloudinary_assets(p_monument_id UUID)
RETURNS TABLE (
  asset_type TEXT,
  language TEXT,
  cloudinary_public_id TEXT,
  cloudinary_resource_type TEXT,
  file_size BIGINT,
  asset_version INTEGER
)
LANGUAGE SQL STABLE SECURITY DEFINER AS $$
  SELECT
    asset_type,
    language,
    cloudinary_public_id,
    cloudinary_resource_type,
    file_size,
    asset_version
  FROM public.monument_assets
  WHERE monument_id = p_monument_id
    AND is_active = TRUE
    AND cloudinary_public_id IS NOT NULL
  ORDER BY asset_type, language;
$$;

GRANT EXECUTE ON FUNCTION public.get_monument_cloudinary_assets(UUID)
  TO authenticated, service_role;

-- ─── Comment updates ──────────────────────────────────────────────────────────
COMMENT ON COLUMN public.monument_assets.cloudinary_public_id IS
  'Cloudinary public_id for CDN delivery. e.g. wonderlens/thumbnails/abc123';
COMMENT ON COLUMN public.monument_assets.cloudinary_resource_type IS
  'Cloudinary resource type: image (thumbnails, panoramas), video (narrations/audio), raw (GLB models, zip packs)';
COMMENT ON COLUMN public.monument_assets.asset_version IS
  'Incremented on re-upload, used by Unity client for cache invalidation';
COMMENT ON COLUMN public.offline_packs.cloudinary_public_id IS
  'Cloudinary public_id for the offline pack zip (raw resource type)';
