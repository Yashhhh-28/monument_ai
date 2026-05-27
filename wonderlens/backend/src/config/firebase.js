/**
 * Firebase stub — Firebase has been completely removed from WonderLens.
 * This file exists only to prevent import errors from any residual references.
 * All Firebase functionality has been migrated to Supabase.
 *
 * DO NOT use firebase-admin anywhere in this project.
 */

const logger = require('./logger');

logger.warn('⚠️  firebase.js stub loaded — Firebase is deprecated in WonderLens. Use Supabase instead.');

// No-op stubs — these should never be called
module.exports = {
  db: null,
  storage: null,
  auth: null,
  admin: null,
};
