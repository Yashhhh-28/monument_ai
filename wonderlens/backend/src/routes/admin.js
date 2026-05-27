const express = require('express');
const multer = require('multer');
const { authenticate, requireAdmin } = require('../middleware/auth');
const { asyncHandler } = require('../middleware/errorHandler');
const { supabaseAdmin } = require('../config/supabase');
const monumentRepo = require('../repositories/monumentRepo');
const cloudinaryService = require('../services/cloudinaryService');
const logger = require('../config/logger');

const router = express.Router();

// Multer: keep files in memory, 500 MB max (for offline packs)
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 500 * 1024 * 1024 },
});

// ─── Asset type → Cloudinary folder mapping ───────────────────────────────────
const VALID_ASSET_TYPES = ['model_3d', 'narration', 'thumbnail', 'offline_pack', 'panorama', 'ai_image'];

// ─── GET /admin/monuments ─────────────────────────────────────────────────────
router.get('/monuments', authenticate, requireAdmin, asyncHandler(async (req, res) => {
  const { page = 1, limit = 50, status, search } = req.query;
  const result = await monumentRepo.adminList({
    page: parseInt(page),
    limit: parseInt(limit),
    status: status || null,
    search: search || null,
  });
  res.json({ success: true, ...result });
}));

// ─── POST /admin/monuments ────────────────────────────────────────────────────
router.post('/monuments', authenticate, requireAdmin, asyncHandler(async (req, res) => {
  const {
    name, country, city, description, historicalPeriod, yearBuilt, architect,
    culturalSignificance, architecturalStyle, funFacts, tags, latitude, longitude,
    xpReward, status, aliases,
  } = req.body;

  if (!name || !country) {
    return res.status(400).json({ success: false, error: 'name and country are required' });
  }

  const monument = await monumentRepo.create({
    name,
    country,
    city: city || null,
    description: description || null,
    historical_period: historicalPeriod || null,
    year_built: yearBuilt ? parseInt(yearBuilt) : null,
    architect: architect || null,
    cultural_significance: culturalSignificance || null,
    architectural_style: architecturalStyle || null,
    fun_facts: Array.isArray(funFacts) ? funFacts.filter(Boolean) : [],
    tags: Array.isArray(tags) ? tags : [],
    aliases: Array.isArray(aliases) ? aliases : [],
    latitude: latitude ? parseFloat(latitude) : null,
    longitude: longitude ? parseFloat(longitude) : null,
    xp_reward: xpReward ? parseInt(xpReward) : 20,
    status: status || 'draft',
    created_by: req.user.uid,
  });

  logger.info(`Monument created: ${monument.id} by admin ${req.user.uid}`);
  res.status(201).json({ success: true, data: monument });
}));

// ─── PUT /admin/monuments/:id ─────────────────────────────────────────────────
router.put('/monuments/:id', authenticate, requireAdmin, asyncHandler(async (req, res) => {
  const updates = {};
  const fieldMap = {
    name: 'name', country: 'country', city: 'city',
    description: 'description', historicalPeriod: 'historical_period',
    yearBuilt: 'year_built', architect: 'architect',
    culturalSignificance: 'cultural_significance', architecturalStyle: 'architectural_style',
    funFacts: 'fun_facts', tags: 'tags', latitude: 'latitude', longitude: 'longitude',
    xpReward: 'xp_reward', status: 'status', aliases: 'aliases',
  };

  for (const [jsKey, dbKey] of Object.entries(fieldMap)) {
    if (req.body[jsKey] !== undefined) updates[dbKey] = req.body[jsKey];
  }

  const monument = await monumentRepo.update(req.params.id, updates);
  res.json({ success: true, data: monument });
}));

// ─── DELETE /admin/monuments/:id ──────────────────────────────────────────────
router.delete('/monuments/:id', authenticate, requireAdmin, asyncHandler(async (req, res) => {
  const { id } = req.params;

  // Delete all Cloudinary assets for this monument
  const { data: assets } = await supabaseAdmin
    .from('monument_assets')
    .select('cloudinary_public_id, cloudinary_resource_type')
    .eq('monument_id', id);

  if (assets?.length) {
    for (const asset of assets) {
      if (asset.cloudinary_public_id) {
        await cloudinaryService.deleteAsset(
          asset.cloudinary_public_id,
          asset.cloudinary_resource_type || 'image'
        ).catch(err => logger.warn(`[Admin] Cloudinary delete failed for ${asset.cloudinary_public_id}:`, err));
      }
    }
  }

  await monumentRepo.delete(id);
  logger.info(`Monument deleted: ${id} by admin ${req.user.uid}`);
  res.json({ success: true, message: 'Monument and all associated assets deleted' });
}));

// ─── POST /admin/monuments/:id/asset ─────────────────────────────────────────
/**
 * Upload a media asset (thumbnail, 3D model, narration, panorama, offline pack, AI image)
 * directly to Cloudinary. The Cloudinary public_id and secure_url are stored in PostgreSQL.
 */
router.post(
  '/monuments/:id/asset',
  authenticate,
  requireAdmin,
  upload.single('file'),
  asyncHandler(async (req, res) => {
    const { id: monumentId } = req.params;
    const { assetType, language = 'en' } = req.body;

    if (!req.file) {
      return res.status(400).json({ success: false, error: 'File required' });
    }
    if (!VALID_ASSET_TYPES.includes(assetType)) {
      return res.status(400).json({
        success: false,
        error: `Invalid assetType. Must be one of: ${VALID_ASSET_TYPES.join(', ')}`,
      });
    }

    // Build Cloudinary public_id
    const publicId = cloudinaryService.buildPublicId(monumentId, assetType, language);

    // Upload to Cloudinary
    const uploadResult = await cloudinaryService.uploadAsset(
      req.file.buffer,
      assetType,
      `${monumentId}${language !== 'en' ? `_${language}` : ''}`,
      { tags: [monumentId, language] }
    );

    const secureUrl = uploadResult.secure_url;
    const cloudinaryPublicId = uploadResult.public_id;
    const resourceType = cloudinaryService.RESOURCE_TYPES[assetType] || 'image';

    // Generate progressive URLs for images
    let progressiveUrls = null;
    if (assetType === 'thumbnail' || assetType === 'panorama' || assetType === 'ai_image') {
      progressiveUrls = cloudinaryService.getProgressiveUrls(cloudinaryPublicId);
    }

    // Upsert asset record in PostgreSQL
    const { data: asset, error: dbErr } = await supabaseAdmin
      .from('monument_assets')
      .upsert({
        monument_id: monumentId,
        asset_type: assetType,
        language,
        cloudinary_public_id: cloudinaryPublicId,
        cloudinary_resource_type: resourceType,
        public_url: secureUrl,
        file_size: req.file.size,
        is_active: true,
      }, { onConflict: 'monument_id,asset_type,language' })
      .select()
      .single();

    if (dbErr) throw new Error(dbErr.message);

    // Update monument thumbnail_url if this is a thumbnail upload
    if (assetType === 'thumbnail') {
      const optimizedUrl = cloudinaryService.getOptimizedImageUrl(cloudinaryPublicId, {
        width: 1200,
        height: 900,
      });
      await supabaseAdmin
        .from('monuments')
        .update({ thumbnail_url: optimizedUrl })
        .eq('id', monumentId);
    }

    logger.info(`[Admin] Asset uploaded to Cloudinary: ${assetType} for monument ${monumentId}`);
    res.json({
      success: true,
      data: {
        ...asset,
        publicUrl: secureUrl,
        cloudinaryPublicId,
        progressiveUrls,
      },
    });
  })
);

// ─── DELETE /admin/monuments/:id/asset/:assetType ─────────────────────────────
router.delete(
  '/monuments/:id/asset/:assetType',
  authenticate,
  requireAdmin,
  asyncHandler(async (req, res) => {
    const { id: monumentId, assetType } = req.params;
    const { language = 'en' } = req.query;

    const { data: asset } = await supabaseAdmin
      .from('monument_assets')
      .select('cloudinary_public_id, cloudinary_resource_type')
      .eq('monument_id', monumentId)
      .eq('asset_type', assetType)
      .eq('language', language)
      .single();

    if (asset?.cloudinary_public_id) {
      await cloudinaryService.deleteAsset(
        asset.cloudinary_public_id,
        asset.cloudinary_resource_type || 'image'
      );
    }

    await supabaseAdmin
      .from('monument_assets')
      .delete()
      .eq('monument_id', monumentId)
      .eq('asset_type', assetType)
      .eq('language', language);

    res.json({ success: true, message: `Asset ${assetType} deleted from Cloudinary and database` });
  })
);

// ─── GET /admin/analytics ─────────────────────────────────────────────────────
router.get('/analytics', authenticate, requireAdmin, asyncHandler(async (req, res) => {
  const { range = '7d' } = req.query;
  const days = range === '30d' ? 30 : range === '90d' ? 90 : 7;
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();

  const [totalUsers, totalMonuments, events] = await Promise.all([
    supabaseAdmin.from('users').select('id', { count: 'exact', head: true }),
    supabaseAdmin.from('monuments').select('id', { count: 'exact', head: true }).eq('status', 'active'),
    supabaseAdmin.from('analytics_events')
      .select('event_type, created_at')
      .gte('created_at', since),
  ]);

  const eventCounts = {};
  for (const e of (events.data || [])) {
    eventCounts[e.event_type] = (eventCounts[e.event_type] || 0) + 1;
  }

  res.json({
    success: true,
    data: {
      totalUsers: totalUsers.count || 0,
      totalMonuments: totalMonuments.count || 0,
      totalScans: eventCounts['monument_scan'] || 0,
      totalChatSessions: eventCounts['chat_message'] || 0,
      totalQuizzes: eventCounts['quiz_complete'] || 0,
      eventBreakdown: eventCounts,
      period: range,
    },
  });
}));

// ─── GET /admin/users ─────────────────────────────────────────────────────────
router.get('/users', authenticate, requireAdmin, asyncHandler(async (req, res) => {
  const { data: users, error } = await supabaseAdmin
    .from('users')
    .select(`
      id, email, display_name, role, xp, level, streak, last_active_at, country, created_at,
      saved_experiences(count),
      user_achievements(count)
    `)
    .order('xp', { ascending: false })
    .limit(200);

  if (error) throw new Error(error.message);
  res.json({ success: true, data: users || [] });
}));

// ─── PUT /admin/users/:id/role ────────────────────────────────────────────────
router.put('/users/:id/role', authenticate, requireAdmin, asyncHandler(async (req, res) => {
  const { role } = req.body;
  if (!['user', 'admin'].includes(role)) {
    return res.status(400).json({ success: false, error: 'Invalid role' });
  }
  const { error } = await supabaseAdmin
    .from('users').update({ role }).eq('id', req.params.id);
  if (error) throw new Error(error.message);
  res.json({ success: true, message: `Role updated to ${role}` });
}));

// ─── GET /admin/health/ai ─────────────────────────────────────────────────────
// Check which AI providers are active
router.get('/health/ai', authenticate, requireAdmin, asyncHandler(async (req, res) => {
  const aiService = require('../services/aiService');
  res.json({
    success: true,
    data: {
      gemini: aiService.geminiAvailable,
      groq: aiService.groqAvailable,
      activeProvider: aiService.geminiAvailable ? 'gemini' : aiService.groqAvailable ? 'groq' : 'none',
    },
  });
}));

module.exports = router;
