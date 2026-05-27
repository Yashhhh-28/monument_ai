const { cloudinary, isConfigured } = require('../config/cloudinary');
const NodeCache = require('node-cache');
const logger = require('../config/logger');

// Cache signed URLs for 55 minutes (they're valid for 1 hour)
const urlCache = new NodeCache({ stdTTL: 3300, checkperiod: 600 });

// ─── Cloudinary Folder Structure ──────────────────────────────────────────────
// wonderlens/
//   models/          ← GLB/GLTF 3D model files
//   thumbnails/      ← Monument preview images (optimized WebP)
//   narrations/      ← Audio narration files (MP3)
//   panoramas/       ← 360° panorama images
//   offline-packs/   ← Zipped offline bundles (raw)
//   ai-images/       ← AI-generated monument images

const FOLDERS = {
  model_3d:    'wonderlens/models',
  thumbnail:   'wonderlens/thumbnails',
  narration:   'wonderlens/narrations',
  panorama:    'wonderlens/panoramas',
  offline_pack:'wonderlens/offline-packs',
  ai_image:    'wonderlens/ai-images',
};

// ─── Resource types per asset ─────────────────────────────────────────────────
const RESOURCE_TYPES = {
  model_3d:    'raw',   // GLB/GLTF are raw binary
  thumbnail:   'image',
  narration:   'video', // Cloudinary treats audio as video resource
  panorama:    'image',
  offline_pack:'raw',
  ai_image:    'image',
};

// ─── Upload transformations per type ─────────────────────────────────────────
const UPLOAD_OPTIONS = {
  thumbnail: {
    transformation: [
      { width: 1200, height: 900, crop: 'fill', gravity: 'auto', quality: 'auto:good', fetch_format: 'auto' },
    ],
    tags: ['thumbnail', 'monument'],
  },
  panorama: {
    transformation: [
      { width: 4096, crop: 'limit', quality: 'auto:good', fetch_format: 'auto' },
    ],
    tags: ['panorama', '360'],
  },
  thumbnail_thumb: {
    transformation: [
      { width: 400, height: 300, crop: 'fill', gravity: 'auto', quality: 'auto:eco', fetch_format: 'auto' },
    ],
  },
};

/**
 * Upload any asset buffer to Cloudinary.
 * @param {Buffer} buffer - Raw file bytes
 * @param {string} assetType - One of: model_3d, thumbnail, narration, panorama, offline_pack, ai_image
 * @param {string} publicId - Unique identifier (e.g. "taj-mahal/model_3d")
 * @param {object} extraOptions - Optional Cloudinary upload options
 * @returns {object} Cloudinary upload result
 */
const uploadAsset = async (buffer, assetType, publicId, extraOptions = {}) => {
  if (!isConfigured) {
    throw new Error('Cloudinary is not configured. Check your CLOUDINARY_* environment variables.');
  }

  const folder = FOLDERS[assetType] || 'wonderlens/misc';
  const resourceType = RESOURCE_TYPES[assetType] || 'auto';
  const typeOptions = UPLOAD_OPTIONS[assetType] || {};

  const uploadResult = await new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      {
        resource_type: resourceType,
        public_id: `${folder}/${publicId}`,
        overwrite: true,
        invalidate: true,
        use_filename: false,
        unique_filename: false,
        ...typeOptions,
        ...extraOptions,
        tags: [
          ...(typeOptions.tags || []),
          ...(extraOptions.tags || []),
          'wonderlens',
          assetType,
        ],
      },
      (error, result) => {
        if (error) reject(new Error(`Cloudinary upload failed: ${error.message}`));
        else resolve(result);
      }
    );
    stream.end(buffer);
  });

  logger.info(`[Cloudinary] Uploaded ${assetType}: ${uploadResult.secure_url}`);
  return uploadResult;
};

/**
 * Generate a signed (time-limited) Cloudinary URL for private assets.
 * Used for: narrations, 3D models, offline packs.
 * @param {string} publicId - Full Cloudinary public_id (with folder)
 * @param {string} resourceType - 'image', 'video', or 'raw'
 * @param {number} expiresInSeconds - Signed URL validity window (default: 3600s)
 * @returns {string} Signed HTTPS URL
 */
const generateSignedUrl = (publicId, resourceType = 'image', expiresInSeconds = 3600) => {
  const cacheKey = `signed:${publicId}`;
  const cached = urlCache.get(cacheKey);
  if (cached) return cached;

  const expiresAt = Math.floor(Date.now() / 1000) + expiresInSeconds;

  const signedUrl = cloudinary.utils.private_download_url(publicId, null, {
    resource_type: resourceType,
    expires_at: expiresAt,
    attachment: false,
  });

  urlCache.set(cacheKey, signedUrl);
  return signedUrl;
};

/**
 * Generate an optimized delivery URL for public images (thumbnails, panoramas, AI images).
 * Applies automatic format selection (WebP/AVIF), quality, and responsive sizing.
 * @param {string} publicId - Cloudinary public_id
 * @param {object} options - Transformation options
 * @returns {string} CDN-optimized URL
 */
const getOptimizedImageUrl = (publicId, options = {}) => {
  const {
    width = null,
    height = null,
    quality = 'auto:good',
    format = 'auto',
    crop = 'fill',
    gravity = 'auto',
  } = options;

  const transformations = [];

  if (width || height) {
    transformations.push({
      width,
      height,
      crop,
      gravity,
    });
  }

  transformations.push({ quality, fetch_format: format });

  return cloudinary.url(publicId, {
    secure: true,
    transformation: transformations,
    resource_type: 'image',
  });
};

/**
 * Get a mobile-optimized thumbnail URL.
 * Returns a small, compressed WebP/AVIF for low-end devices.
 */
const getMobileThumbnailUrl = (publicId, size = 400) => {
  return cloudinary.url(publicId, {
    secure: true,
    resource_type: 'image',
    transformation: [
      { width: size, height: Math.round(size * 0.75), crop: 'fill', gravity: 'auto' },
      { quality: 'auto:eco', fetch_format: 'auto' },
    ],
  });
};

/**
 * Get a progressive loading URL set (placeholder → thumbnail → full).
 * Used for lazy loading in the admin dashboard and Unity app.
 */
const getProgressiveUrls = (publicId) => {
  const base = { secure: true, resource_type: 'image' };

  return {
    // 20px blurred placeholder (inline-safe, <1KB)
    placeholder: cloudinary.url(publicId, {
      ...base,
      transformation: [
        { width: 20, crop: 'scale' },
        { effect: 'blur:2000', quality: 1, fetch_format: 'auto' },
      ],
    }),
    // Mobile thumbnail (400px)
    thumbnail: cloudinary.url(publicId, {
      ...base,
      transformation: [
        { width: 400, height: 300, crop: 'fill', gravity: 'auto' },
        { quality: 'auto:eco', fetch_format: 'auto' },
      ],
    }),
    // Full resolution
    full: cloudinary.url(publicId, {
      ...base,
      transformation: [
        { width: 1200, crop: 'limit' },
        { quality: 'auto:good', fetch_format: 'auto' },
      ],
    }),
  };
};

/**
 * Get narration audio URL (signed for private delivery).
 * @param {string} publicId - Cloudinary public_id for the narration
 * @param {number} expiresIn - URL validity in seconds (default: 1 hour)
 * @returns {string} Signed audio URL
 */
const getNarrationUrl = (publicId, expiresIn = 3600) => {
  return generateSignedUrl(publicId, 'video', expiresIn);
};

/**
 * Get 3D model download URL (signed).
 * @param {string} publicId - Cloudinary public_id for the GLB/GLTF
 * @param {number} expiresIn - URL validity in seconds (default: 2 hours)
 * @returns {string} Signed model download URL
 */
const getModelUrl = (publicId, expiresIn = 7200) => {
  return generateSignedUrl(publicId, 'raw', expiresIn);
};

/**
 * Get offline pack download URL (signed, longer expiry).
 * @param {string} publicId - Cloudinary public_id for the zip pack
 * @param {number} expiresIn - URL validity in seconds (default: 24 hours)
 * @returns {string} Signed pack download URL
 */
const getOfflinePackUrl = (publicId, expiresIn = 86400) => {
  return generateSignedUrl(publicId, 'raw', expiresIn);
};

/**
 * Delete an asset from Cloudinary.
 * @param {string} publicId - Full Cloudinary public_id
 * @param {string} resourceType - 'image', 'video', or 'raw'
 */
const deleteAsset = async (publicId, resourceType = 'image') => {
  try {
    const result = await cloudinary.uploader.destroy(publicId, { resource_type: resourceType });
    logger.info(`[Cloudinary] Deleted asset: ${publicId} (result: ${result.result})`);
    return result;
  } catch (error) {
    logger.error(`[Cloudinary] Delete failed for ${publicId}:`, error);
    throw error;
  }
};

/**
 * Extract Cloudinary public_id from a full secure_url.
 * e.g. "https://res.cloudinary.com/mycloud/image/upload/v123/wonderlens/thumbnails/taj-mahal"
 *   → "wonderlens/thumbnails/taj-mahal"
 */
const extractPublicId = (secureUrl) => {
  if (!secureUrl) return null;
  try {
    const parts = secureUrl.split('/upload/');
    if (parts.length < 2) return null;
    // Remove version segment (v1234567/) and file extension
    return parts[1].replace(/^v\d+\//, '').replace(/\.[^/.]+$/, '');
  } catch {
    return null;
  }
};

/**
 * Build the Cloudinary public_id for a monument asset.
 * e.g. monumentId="abc123", assetType="thumbnail" → "wonderlens/thumbnails/abc123"
 */
const buildPublicId = (monumentId, assetType, language = null) => {
  const folder = FOLDERS[assetType] || 'wonderlens/misc';
  const suffix = language && language !== 'en' ? `_${language}` : '';
  return `${folder}/${monumentId}${suffix}`;
};

module.exports = {
  uploadAsset,
  generateSignedUrl,
  getOptimizedImageUrl,
  getMobileThumbnailUrl,
  getProgressiveUrls,
  getNarrationUrl,
  getModelUrl,
  getOfflinePackUrl,
  deleteAsset,
  extractPublicId,
  buildPublicId,
  FOLDERS,
  RESOURCE_TYPES,
};
