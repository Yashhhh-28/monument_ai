const rateLimit = require('express-rate-limit');
const logger = require('../config/logger');

const rateLimiter = rateLimit({
  windowMs: parseInt(process.env.RATE_LIMIT_WINDOW_MS) || 15 * 60 * 1000, // 15 min
  max: parseInt(process.env.RATE_LIMIT_MAX_REQUESTS) || 100,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) => {
    logger.warn(`Rate limit exceeded: ${req.ip}`);
    res.status(429).json({
      success: false,
      error: 'Too many requests. Please wait before trying again.',
      retryAfter: Math.ceil((req.rateLimit.resetTime - Date.now()) / 1000),
    });
  },
});

// Stricter limit for AI detection (expensive operation)
const detectionRateLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: 5,
  handler: (req, res) => {
    res.status(429).json({
      success: false,
      error: 'Detection rate limit exceeded. Maximum 5 scans per minute.',
      retryAfter: 60,
    });
  },
});

module.exports = { rateLimiter, detectionRateLimiter };
