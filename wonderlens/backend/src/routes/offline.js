const express = require('express');
const { authenticate } = require('../middleware/auth');
const { asyncHandler } = require('../middleware/errorHandler');
const { supabaseAdmin } = require('../config/supabase');
const cloudinaryService = require('../services/cloudinaryService');
const logger = require('../config/logger');

const router = express.Router();

// ─── GET /offline/packs ───────────────────────────────────────────────────────
router.get('/packs', authenticate, asyncHandler(async (req, res) => {
  const { data: packs, error } = await supabaseAdmin
    .from('offline_packs')
    .select(`
      id, version, total_size_bytes, download_url, cloudinary_public_id, checksum, updated_at,
      monuments (id, name, slug, country, city, thumbnail_url, xp_reward)
    `)
    .order('updated_at', { ascending: false });

  if (error) throw new Error(error.message);

  // Attach Cloudinary signed download URLs for packs that have a Cloudinary public_id
  const enriched = (packs || []).map(pack => ({
    ...pack,
    signedDownloadUrl: pack.cloudinary_public_id
      ? cloudinaryService.getOfflinePackUrl(pack.cloudinary_public_id)
      : pack.download_url,
  }));

  res.json({ success: true, data: enriched });
}));

// ─── GET /offline/packs/:monumentId ──────────────────────────────────────────
router.get('/packs/:monumentId', authenticate, asyncHandler(async (req, res) => {
  const { data: pack, error } = await supabaseAdmin
    .from('offline_packs')
    .select(`
      *,
      monuments (id, name, slug, country, city, description, thumbnail_url,
        fun_facts, historical_period, year_built, xp_reward,
        monument_assets(asset_type, language, public_url, cloudinary_public_id, cloudinary_resource_type, file_size))
    `)
    .eq('monument_id', req.params.monumentId)
    .single();

  if (error || !pack) {
    return res.status(404).json({
      success: false,
      error: 'No offline pack found for this monument',
    });
  }

  // Generate signed Cloudinary download URL for the pack zip
  const signedDownloadUrl = pack.cloudinary_public_id
    ? cloudinaryService.getOfflinePackUrl(pack.cloudinary_public_id, 86400) // 24h
    : pack.download_url;

  // Generate signed/optimized URLs for all monument assets
  const assets = pack.monuments?.monument_assets || [];
  const enrichedAssets = assets.map(asset => {
    let deliveryUrl = asset.public_url;

    if (asset.cloudinary_public_id) {
      switch (asset.asset_type) {
        case 'model_3d':
          deliveryUrl = cloudinaryService.getModelUrl(asset.cloudinary_public_id, 86400);
          break;
        case 'narration':
          deliveryUrl = cloudinaryService.getNarrationUrl(asset.cloudinary_public_id, 86400);
          break;
        case 'thumbnail':
          deliveryUrl = cloudinaryService.getMobileThumbnailUrl(asset.cloudinary_public_id, 800);
          break;
        case 'panorama':
          deliveryUrl = cloudinaryService.getOptimizedImageUrl(asset.cloudinary_public_id, { width: 2048 });
          break;
        case 'offline_pack':
          deliveryUrl = cloudinaryService.getOfflinePackUrl(asset.cloudinary_public_id, 86400);
          break;
        default:
          break;
      }
    }

    return { ...asset, deliveryUrl };
  });

  res.json({
    success: true,
    data: {
      ...pack,
      signedDownloadUrl,
      monuments: {
        ...pack.monuments,
        monument_assets: enrichedAssets,
      },
    },
  });
}));

// ─── POST /offline/sync ────────────────────────────────────────────────────────
/**
 * Returns full monument data + Cloudinary asset URLs for offline caching.
 * Client sends list of monument IDs they want to sync.
 * URLs are 24-hour signed Cloudinary URLs, valid long enough for download.
 */
router.post('/sync', authenticate, asyncHandler(async (req, res) => {
  const { monumentIds = [], lastSyncAt } = req.body;

  if (!Array.isArray(monumentIds) || monumentIds.length === 0) {
    return res.status(400).json({
      success: false,
      error: 'Provide an array of monumentIds to sync',
    });
  }

  const { data: monuments, error } = await supabaseAdmin
    .from('monuments')
    .select(`
      id, name, slug, country, city, description, historical_period, year_built,
      architect, cultural_significance, fun_facts, tags, thumbnail_url, xp_reward,
      latitude, longitude, is_offline_available,
      monument_assets (asset_type, language, public_url, cloudinary_public_id, cloudinary_resource_type, file_size),
      monument_hotspots (label, description, position_x, position_y, position_z, display_order),
      offline_packs (version, total_size_bytes, download_url, cloudinary_public_id, checksum)
    `)
    .in('id', monumentIds.slice(0, 50))
    .eq('status', 'active');

  if (error) throw new Error(error.message);

  const syncPayload = (monuments || []).map(m => {
    const assets = m.monument_assets || [];

    const model3dAsset = assets.find(a => a.asset_type === 'model_3d');
    const thumbnailAsset = assets.find(a => a.asset_type === 'thumbnail');
    const narrationAssets = assets.filter(a => a.asset_type === 'narration');
    const panoramaAsset = assets.find(a => a.asset_type === 'panorama');
    const pack = m.offline_packs?.[0];

    return {
      ...m,
      offline: {
        // 3D model — signed URL valid 24h for download
        model3dUrl: model3dAsset?.cloudinary_public_id
          ? cloudinaryService.getModelUrl(model3dAsset.cloudinary_public_id, 86400)
          : model3dAsset?.public_url || null,
        model3dSize: model3dAsset?.file_size || 0,

        // Thumbnail — mobile-optimized 800px WebP
        thumbnailUrl: thumbnailAsset?.cloudinary_public_id
          ? cloudinaryService.getMobileThumbnailUrl(thumbnailAsset.cloudinary_public_id, 800)
          : m.thumbnail_url || null,

        // Narrations — map lang → signed URL
        narrations: Object.fromEntries(
          narrationAssets.map(a => [
            a.language,
            a.cloudinary_public_id
              ? cloudinaryService.getNarrationUrl(a.cloudinary_public_id, 86400)
              : a.public_url,
          ])
        ),

        // Panorama — 2K version for offline viewing
        panoramaUrl: panoramaAsset?.cloudinary_public_id
          ? cloudinaryService.getOptimizedImageUrl(panoramaAsset.cloudinary_public_id, { width: 2048 })
          : panoramaAsset?.public_url || null,

        // Pack metadata
        packVersion: pack?.version || null,
        packSize: pack?.total_size_bytes || 0,
        packDownloadUrl: pack?.cloudinary_public_id
          ? cloudinaryService.getOfflinePackUrl(pack.cloudinary_public_id, 86400)
          : pack?.download_url || null,
        packChecksum: pack?.checksum || null,
      },
    };
  });

  res.json({
    success: true,
    data: syncPayload,
    syncedAt: new Date().toISOString(),
    count: syncPayload.length,
    urlValidForSeconds: 86400, // Client should re-sync before URLs expire
  });
}));

module.exports = router;
