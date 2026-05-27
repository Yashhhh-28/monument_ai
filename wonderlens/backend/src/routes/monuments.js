const express = require('express');
const multer = require('multer');
const { authenticate } = require('../middleware/auth');
const { asyncHandler } = require('../middleware/errorHandler');
const { detectMonumentFromImage, enrichWithDatabaseData } = require('../services/aiService');
const monumentRepo = require('../repositories/monumentRepo');
const { supabaseAdmin } = require('../config/supabase');
const cloudinaryService = require('../services/cloudinaryService');
const logger = require('../config/logger');

const router = express.Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    if (file.mimetype.startsWith('image/')) cb(null, true);
    else cb(new Error('Only image files are allowed'), false);
  },
});

// ─── POST /monuments/detect ───────────────────────────────────────────────────
router.post(
  '/detect',
  authenticate,
  upload.single('image'),
  asyncHandler(async (req, res) => {
    let imageBuffer;

    if (req.file) {
      imageBuffer = req.file.buffer;
    } else if (req.body.imageBase64) {
      imageBuffer = Buffer.from(req.body.imageBase64, 'base64');
    } else {
      return res.status(400).json({
        success: false,
        error: 'No image provided. Send as multipart "image" field or body "imageBase64"',
      });
    }

    logger.info(`Monument detection request from user: ${req.user.uid}`);

    // Detect via Gemini Vision (Groq fallback not applicable for image tasks)
    let detection = await detectMonumentFromImage(imageBuffer);

    // Enrich with PostgreSQL monument data
    detection = await enrichWithDatabaseData(detection, supabaseAdmin);

    // Attach Cloudinary optimized URLs if we have a database match
    if (detection.databaseMatch && detection.modelPublicId) {
      detection.modelSignedUrl = cloudinaryService.getModelUrl(detection.modelPublicId);
    }
    if (detection.databaseMatch && detection.narrationPublicIds) {
      detection.narrationSignedUrls = Object.fromEntries(
        Object.entries(detection.narrationPublicIds).map(([lang, pid]) => [
          lang,
          pid ? cloudinaryService.getNarrationUrl(pid) : null,
        ])
      );
    }
    if (detection.thumbnailUrl) {
      detection.progressiveImages = cloudinaryService.getProgressiveUrls(
        cloudinaryService.extractPublicId(detection.thumbnailUrl) || detection.thumbnailUrl
      );
    }

    // Record analytics event (fire-and-forget)
    supabaseAdmin.from('analytics_events').insert({
      user_id: req.user.uid,
      monument_id: detection.monumentId || null,
      event_type: 'monument_scan',
      metadata: {
        confidence: detection.confidence,
        tier: detection.tier,
        detected_name: detection.name,
        ai_provider: detection.provider,
      },
    }).then(() => {}).catch(e => logger.error('Analytics insert error:', e));

    // Increment scan count in background
    if (detection.monumentId) {
      monumentRepo.incrementScanCount(detection.monumentId).catch(err =>
        logger.error('Scan count increment failed:', err)
      );
    }

    const tier =
      detection.confidence >= 0.75 ? 'confirmed' :
      detection.confidence >= 0.50 ? 'probable' :
      'not_recognized';

    return res.json({ success: true, data: { tier, ...detection } });
  })
);

// ─── GET /monuments ───────────────────────────────────────────────────────────
router.get('/', authenticate, asyncHandler(async (req, res) => {
  const monuments = await monumentRepo.findAllForMap();
  res.json({ success: true, data: monuments, count: monuments.length });
}));

// ─── GET /monuments/search ────────────────────────────────────────────────────
router.get('/search', authenticate, asyncHandler(async (req, res) => {
  const { q, limit } = req.query;
  if (!q || q.trim().length < 2) {
    return res.status(400).json({ success: false, error: 'Query must be at least 2 characters' });
  }
  const results = await monumentRepo.search(q.trim(), parseInt(limit) || 10);
  res.json({ success: true, data: results, count: results.length });
}));

// ─── GET /monuments/nearby ────────────────────────────────────────────────────
router.get('/nearby', authenticate, asyncHandler(async (req, res) => {
  const { lat, lng, radius = 50 } = req.query;
  if (!lat || !lng) {
    return res.status(400).json({ success: false, error: 'lat and lng are required' });
  }
  const monuments = await monumentRepo.findNearby(parseFloat(lat), parseFloat(lng), parseFloat(radius));
  res.json({ success: true, data: monuments, count: monuments.length });
}));

// ─── GET /monuments/:id ───────────────────────────────────────────────────────
router.get('/:id', authenticate, asyncHandler(async (req, res) => {
  const monument = await monumentRepo.findById(req.params.id);
  if (!monument) {
    return res.status(404).json({ success: false, error: 'Monument not found' });
  }

  // Attach Cloudinary signed/optimized URLs for private assets
  const assets = monument.monument_assets || [];

  const modelAsset = assets.find(a => a.asset_type === 'model_3d');
  const narrationAssets = assets.filter(a => a.asset_type === 'narration');
  const panoramaAsset = assets.find(a => a.asset_type === 'panorama');

  const enriched = {
    ...monument,
    media: {
      model3dUrl: modelAsset?.cloudinary_public_id
        ? cloudinaryService.getModelUrl(modelAsset.cloudinary_public_id)
        : modelAsset?.public_url || null,
      narrations: Object.fromEntries(
        narrationAssets.map(a => [
          a.language,
          a.cloudinary_public_id
            ? cloudinaryService.getNarrationUrl(a.cloudinary_public_id)
            : a.public_url,
        ])
      ),
      panoramaUrl: panoramaAsset?.cloudinary_public_id
        ? cloudinaryService.getOptimizedImageUrl(panoramaAsset.cloudinary_public_id, { width: 4096 })
        : panoramaAsset?.public_url || null,
      thumbnailUrls: monument.thumbnail_url
        ? cloudinaryService.getProgressiveUrls(
            cloudinaryService.extractPublicId(monument.thumbnail_url) || monument.thumbnail_url
          )
        : null,
    },
  };

  res.json({ success: true, data: enriched });
}));

module.exports = router;
