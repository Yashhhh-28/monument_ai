const express = require('express');
const { authenticate } = require('../middleware/auth');
const { asyncHandler } = require('../middleware/errorHandler');
const { supabaseAdmin } = require('../config/supabase');
const cloudinaryService = require('../services/cloudinaryService');
const { generateNarrationScript } = require('../services/aiService');
const logger = require('../config/logger');

const router = express.Router();

// ─── GET /narration/:monumentId/:lang ─────────────────────────────────────────
// Get narration audio URL for a monument in specified language (Cloudinary signed URL)
router.get(
  '/:monumentId/:lang',
  authenticate,
  asyncHandler(async (req, res) => {
    const { monumentId, lang } = req.params;

    // Fetch monument + narration assets from PostgreSQL
    const { data: monument, error } = await supabaseAdmin
      .from('monuments')
      .select(`
        id, name, description, historical_period, year_built, country, city, cultural_significance,
        monument_assets!inner (asset_type, language, public_url, cloudinary_public_id, file_size)
      `)
      .eq('id', monumentId)
      .eq('monument_assets.asset_type', 'narration')
      .single();

    if (error || !monument) {
      return res.status(404).json({ success: false, error: 'Monument not found' });
    }

    const narrationAssets = monument.monument_assets || [];
    const asset = narrationAssets.find(a => a.language === lang);
    const fallbackAsset = narrationAssets.find(a => a.language === 'en');

    // Helper: generate signed Cloudinary URL from asset record
    const getSignedUrl = (a) => {
      if (a?.cloudinary_public_id) {
        return cloudinaryService.getNarrationUrl(a.cloudinary_public_id, 3600);
      }
      return a?.public_url || null;
    };

    if (asset) {
      return res.json({
        success: true,
        data: {
          url: getSignedUrl(asset),
          language: lang,
          fallback: false,
          fileSizeBytes: asset.file_size || 0,
          downloadable: true,
        },
      });
    }

    if (fallbackAsset) {
      return res.json({
        success: true,
        data: {
          url: getSignedUrl(fallbackAsset),
          language: 'en',
          fallback: true,
          requestedLanguage: lang,
          fileSizeBytes: fallbackAsset.file_size || 0,
          downloadable: true,
        },
      });
    }

    // No audio uploaded — offer AI-generated script as text fallback
    return res.status(404).json({
      success: false,
      error: `No narration available for language: ${lang}`,
      availableLanguages: narrationAssets.map(a => a.language),
      hint: 'POST /narration/:monumentId/generate to create an AI narration script',
    });
  })
);

// ─── GET /narration/:monumentId/available/languages ───────────────────────────
router.get(
  '/:monumentId/available/languages',
  authenticate,
  asyncHandler(async (req, res) => {
    const { monumentId } = req.params;

    const { data: assets, error } = await supabaseAdmin
      .from('monument_assets')
      .select('language, file_size, updated_at')
      .eq('monument_id', monumentId)
      .eq('asset_type', 'narration')
      .eq('is_active', true);

    if (error) throw new Error(error.message);

    const availableLanguages = (assets || []).map(a => ({
      language: a.language,
      fileSizeBytes: a.file_size,
      updatedAt: a.updated_at,
    }));

    res.json({ success: true, data: { availableLanguages } });
  })
);

// ─── POST /narration/:monumentId/generate ─────────────────────────────────────
/**
 * Generate an AI narration script (text) for a monument using Gemini/Groq.
 * Returns the script text — the admin can then use TTS to create the audio and upload it.
 */
router.post(
  '/:monumentId/generate',
  authenticate,
  asyncHandler(async (req, res) => {
    const { monumentId } = req.params;
    const { language = 'en' } = req.body;

    const { data: monument, error } = await supabaseAdmin
      .from('monuments')
      .select('name, description, historical_period, year_built, country, city, cultural_significance')
      .eq('id', monumentId)
      .single();

    if (error || !monument) {
      return res.status(404).json({ success: false, error: 'Monument not found' });
    }

    const result = await generateNarrationScript(monument.name, monument, language);

    res.json({
      success: true,
      data: {
        monumentId,
        language: result.language,
        script: result.script,
        wordCount: result.script.split(' ').length,
        estimatedDurationSeconds: Math.round(result.script.split(' ').length / 2.5),
        provider: result.provider,
        note: 'Use Google TTS or ElevenLabs to convert this script to audio, then upload via POST /admin/monuments/:id/asset',
      },
    });
  })
);

module.exports = router;
