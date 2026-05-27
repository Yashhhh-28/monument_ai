const cloudinary = require('cloudinary').v2;
const logger = require('./logger');

/**
 * Cloudinary configuration.
 * All media assets (3D models, thumbnails, narrations, panoramas, offline packs)
 * are stored and delivered via Cloudinary CDN.
 */
const initializeCloudinary = () => {
  const { CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET } = process.env;

  if (!CLOUDINARY_CLOUD_NAME || !CLOUDINARY_API_KEY || !CLOUDINARY_API_SECRET) {
    logger.warn('⚠️  Cloudinary credentials not fully set — media upload features disabled');
    return false;
  }

  cloudinary.config({
    cloud_name: CLOUDINARY_CLOUD_NAME,
    api_key: CLOUDINARY_API_KEY,
    api_secret: CLOUDINARY_API_SECRET,
    secure: true,
  });

  logger.info('✅ Cloudinary initialized');
  return true;
};

const isConfigured = initializeCloudinary();

module.exports = { cloudinary, isConfigured };
