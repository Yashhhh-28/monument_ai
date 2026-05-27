/**
 * Gemini AI configuration.
 * This module is now a thin re-export of the unified aiService.
 * All AI calls (Gemini + Groq fallback) go through aiService.js.
 *
 * Kept for backward compatibility with any direct config imports.
 */
const { GoogleGenerativeAI } = require('@google/generative-ai');
const logger = require('./logger');

let genAI;
let visionModel;
let textModel;

const initializeGemini = () => {
  if (!process.env.GEMINI_API_KEY) {
    logger.warn('⚠️  GEMINI_API_KEY not set — Gemini AI disabled');
    return;
  }

  genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
  visionModel = genAI.getGenerativeModel({ model: 'gemini-1.5-pro' });
  textModel   = genAI.getGenerativeModel({ model: 'gemini-1.5-flash' });

  logger.info('✅ Gemini AI initialized (primary AI provider)');
};

initializeGemini();

module.exports = {
  get visionModel() { return visionModel; },
  get textModel()   { return textModel; },
  get genAI()       { return genAI; },
};
