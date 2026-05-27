const { GoogleGenerativeAI } = require('@google/generative-ai');
const Groq = require('groq-sdk');
const NodeCache = require('node-cache');
const logger = require('../config/logger');

// ─── Response Cache (24h TTL for monument info) ───────────────────────────────
const responseCache = new NodeCache({ stdTTL: 86400, checkperiod: 3600 });

// ─── Provider State ───────────────────────────────────────────────────────────
let geminiAI = null;
let geminiVisionModel = null;
let geminiTextModel = null;
let groqClient = null;

// ─── Initialize Gemini ────────────────────────────────────────────────────────
const initializeGemini = () => {
  if (!process.env.GEMINI_API_KEY) {
    logger.warn('⚠️  GEMINI_API_KEY not set — Gemini AI disabled');
    return false;
  }
  try {
    geminiAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
    geminiVisionModel = geminiAI.getGenerativeModel({ model: 'gemini-1.5-pro' });
    geminiTextModel = geminiAI.getGenerativeModel({ model: 'gemini-1.5-flash' });
    logger.info('✅ Gemini AI initialized (primary)');
    return true;
  } catch (err) {
    logger.error('❌ Gemini initialization failed:', err.message);
    return false;
  }
};

// ─── Initialize Groq ──────────────────────────────────────────────────────────
const initializeGroq = () => {
  if (!process.env.GROQ_API_KEY) {
    logger.warn('⚠️  GROQ_API_KEY not set — Groq fallback disabled');
    return false;
  }
  try {
    groqClient = new Groq({ apiKey: process.env.GROQ_API_KEY });
    logger.info('✅ Groq AI initialized (fallback)');
    return true;
  } catch (err) {
    logger.error('❌ Groq initialization failed:', err.message);
    return false;
  }
};

initializeGemini();
initializeGroq();

// ─── Groq Model Selection ─────────────────────────────────────────────────────
// Prefer llama3-8b-8192 for speed; llama3-70b-8192 for quality when available
const GROQ_FAST_MODEL = 'llama3-8b-8192';
const GROQ_QUALITY_MODEL = 'llama-3.3-70b-versatile';

/**
 * Detect whether an error should trigger a fallback to Groq.
 * Triggers on: rate limit, quota, timeout, 5xx, network errors.
 */
const shouldFallbackToGroq = (error) => {
  if (!error) return false;
  const msg = error.message?.toLowerCase() || '';
  const status = error.status || error.statusCode || 0;

  return (
    status === 429 ||                        // Rate limited
    status === 503 ||                        // Service unavailable
    status >= 500 ||                         // Server errors
    msg.includes('quota') ||
    msg.includes('rate limit') ||
    msg.includes('timeout') ||
    msg.includes('deadline') ||
    msg.includes('resource exhausted') ||
    msg.includes('unavailable') ||
    msg.includes('econnreset') ||
    msg.includes('etimedout')
  );
};

// ─── DETECTION PROMPT ─────────────────────────────────────────────────────────
const DETECTION_PROMPT = `
You are an expert monument and landmark recognition system.
Analyze the provided image and identify any visible monument, landmark, or historical structure.

Return ONLY a valid JSON object with this exact structure (no markdown, no extra text):
{
  "detected": true or false,
  "confidence": 0.0 to 1.0,
  "name": "Official monument name",
  "aliases": ["alternate name 1", "alternate name 2"],
  "location": {
    "city": "City name",
    "country": "Country name",
    "coordinates": { "lat": 0.0, "lng": 0.0 }
  },
  "yearBuilt": 1234 or null,
  "historicalPeriod": "e.g. Mughal Empire, Ancient Rome",
  "architect": "Name or null",
  "description": "2-3 sentence vivid description",
  "historicalBackground": "Detailed historical context paragraph",
  "culturalSignificance": "Cultural importance paragraph",
  "architecturalStyle": "e.g. Gothic, Mughal, Byzantine",
  "funFacts": ["fact 1", "fact 2", "fact 3"],
  "timeline": [
    { "year": 1234, "event": "Construction began" },
    { "year": 1648, "event": "Completed" }
  ],
  "suggestedAlternatives": []
}

If no monument is detected, return: { "detected": false, "confidence": 0.0, "suggestedAlternatives": [] }
`;

/**
 * Parse JSON response safely from any AI provider.
 */
const parseJsonResponse = (text) => {
  try {
    const cleaned = text.replace(/```json\n?/g, '').replace(/```\n?/g, '').trim();
    return JSON.parse(cleaned);
  } catch {
    return null;
  }
};

/**
 * Compress image buffer for API submission.
 */
const prepareImageForVision = async (imageBuffer) => {
  const sharp = require('sharp');
  const compressed = await sharp(imageBuffer)
    .resize({ width: 1024, withoutEnlargement: true })
    .jpeg({ quality: 85 })
    .toBuffer();

  return {
    inlineData: {
      data: compressed.toString('base64'),
      mimeType: 'image/jpeg',
    },
  };
};

// ─── MONUMENT DETECTION ───────────────────────────────────────────────────────

/**
 * Detect monument using Gemini Vision (primary).
 */
const detectWithGemini = async (imageBuffer) => {
  if (!geminiVisionModel) throw new Error('Gemini Vision not initialized');

  const imagePart = await prepareImageForVision(imageBuffer);
  const result = await geminiVisionModel.generateContent([DETECTION_PROMPT, imagePart]);
  const text = result.response.text();
  return parseJsonResponse(text);
};

/**
 * Detect monument from image buffer with automatic Gemini → Groq failover.
 * @param {Buffer} imageBuffer - Raw image bytes
 * @param {number} retryCount - Internal retry counter
 * @returns {object} Detection result
 */
const detectMonumentFromImage = async (imageBuffer, retryCount = 0) => {
  const MAX_RETRIES = 2;

  // 1. Try Gemini Vision (primary)
  if (geminiVisionModel) {
    try {
      const result = await detectWithGemini(imageBuffer);
      if (result) {
        logger.info(`[AI:Gemini] Detection: ${result.detected ? result.name : 'Not detected'} (${result.confidence})`);
        return { ...result, provider: 'gemini' };
      }
    } catch (error) {
      logger.warn(`[AI:Gemini] Detection failed: ${error.message}`);

      if (retryCount < MAX_RETRIES && !shouldFallbackToGroq(error)) {
        await new Promise(r => setTimeout(r, 1000 * (retryCount + 1)));
        return detectMonumentFromImage(imageBuffer, retryCount + 1);
      }

      // Fall through to Groq — Gemini vision isn't available via Groq's API
      // so we return a graceful failure for vision-only tasks
      logger.warn('[AI] Gemini Vision failed; Groq does not support image input — returning not detected');
    }
  }

  // Graceful fallback — Vision detection requires Gemini
  logger.warn('[AI] Monument detection unavailable — no working vision provider');
  return {
    detected: false,
    confidence: 0.0,
    error: 'vision_unavailable',
    message: 'Monument detection temporarily unavailable. Please try again.',
    provider: 'none',
  };
};

// ─── TEXT GENERATION WITH GEMINI → GROQ FAILOVER ─────────────────────────────

/**
 * Generate text with Gemini first, automatically falling back to Groq.
 * @param {string} prompt - Full prompt to send to the AI
 * @param {object} options - { useCache, cacheKey, preferQuality }
 * @returns {{ text: string, provider: string }}
 */
const generateTextWithFallback = async (prompt, options = {}) => {
  const { cacheKey = null, preferQuality = false } = options;

  // Check cache first
  if (cacheKey) {
    const cached = responseCache.get(cacheKey);
    if (cached) {
      logger.debug(`[AI] Cache hit: ${cacheKey}`);
      return { text: cached, provider: 'cache' };
    }
  }

  let lastError = null;

  // 1. Try Gemini (primary)
  if (geminiTextModel) {
    try {
      const result = await geminiTextModel.generateContent(prompt);
      const text = result.response.text();

      if (cacheKey) responseCache.set(cacheKey, text);
      logger.info('[AI:Gemini] Text generation successful');
      return { text, provider: 'gemini' };
    } catch (error) {
      lastError = error;
      logger.warn(`[AI:Gemini] Text generation failed: ${error.message}`);

      if (!shouldFallbackToGroq(error) && groqClient === null) {
        throw error; // Non-retriable error and no fallback
      }
    }
  }

  // 2. Fall back to Groq
  if (groqClient) {
    try {
      const model = preferQuality ? GROQ_QUALITY_MODEL : GROQ_FAST_MODEL;
      const completion = await groqClient.chat.completions.create({
        model,
        messages: [{ role: 'user', content: prompt }],
        temperature: 0.7,
        max_tokens: 2048,
      });

      const text = completion.choices[0]?.message?.content || '';

      if (cacheKey) responseCache.set(cacheKey, text);
      logger.info(`[AI:Groq] Text generation successful (model: ${model})`);
      return { text, provider: 'groq' };
    } catch (groqError) {
      logger.error(`[AI:Groq] Text generation failed: ${groqError.message}`);
      lastError = groqError;
    }
  }

  throw lastError || new Error('All AI providers failed');
};

// ─── CHATBOT ──────────────────────────────────────────────────────────────────

/**
 * Generate WonderBot chatbot response for a monument.
 * Uses Gemini primary → Groq fallback.
 * @param {string} monumentName
 * @param {string} userMessage
 * @param {Array} chatHistory - [{ role: 'user'|'assistant', content: string }]
 */
const generateChatResponse = async (monumentName, userMessage, chatHistory = []) => {
  const systemContext = `You are WonderBot, an expert AI guide for the monument "${monumentName}".
You have deep knowledge of its history, architecture, culture, and visitor information.
You are friendly, educational, and engaging — perfect for students and tourists.
Keep responses concise (2-4 paragraphs max) unless asked for detail.
You can generate quizzes when asked.`;

  const historyText = chatHistory
    .slice(-10) // Last 10 messages to limit token usage
    .map(msg => `${msg.role === 'user' ? 'User' : 'WonderBot'}: ${msg.content}`)
    .join('\n');

  const prompt = `${systemContext}\n\nChat history:\n${historyText}\n\nUser: ${userMessage}\n\nWonderBot:`;

  const { text, provider } = await generateTextWithFallback(prompt, {
    cacheKey: null, // Chat is dynamic; don't cache
  });

  return { response: text, provider };
};

// ─── QUIZ GENERATION ──────────────────────────────────────────────────────────

/**
 * Generate a quiz for a monument. Cached per monument+difficulty.
 * @param {string} monumentName
 * @param {string} difficulty - 'easy' | 'medium' | 'hard'
 */
const generateQuiz = async (monumentName, difficulty = 'medium') => {
  const cacheKey = `quiz:${monumentName.toLowerCase().replace(/\s+/g, '_')}:${difficulty}`;

  const prompt = `
Generate a ${difficulty} difficulty quiz about "${monumentName}" with exactly 5 questions.
Return ONLY valid JSON (no markdown, no explanation outside JSON):
{
  "questions": [
    {
      "id": "q1",
      "question": "Question text?",
      "options": ["A) ...", "B) ...", "C) ...", "D) ..."],
      "correctAnswer": "A",
      "explanation": "Why this is correct",
      "xpReward": 20
    }
  ]
}
`;

  const { text } = await generateTextWithFallback(prompt, {
    cacheKey,
    preferQuality: true, // Use the larger model for quiz accuracy
  });

  const parsed = parseJsonResponse(text);
  if (!parsed?.questions?.length) {
    throw new Error('Failed to parse quiz response from AI');
  }
  return parsed;
};

// ─── NARRATION GENERATION ─────────────────────────────────────────────────────

/**
 * Generate narration script text for a monument.
 * Cached per monument + language.
 * @param {string} monumentName
 * @param {object} monumentData - Historical context from DB
 * @param {string} language - 'en', 'hi', 'fr', etc.
 */
const generateNarrationScript = async (monumentName, monumentData = {}, language = 'en') => {
  const cacheKey = `narration:${monumentName.toLowerCase().replace(/\s+/g, '_')}:${language}`;
  const langMap = { en: 'English', hi: 'Hindi', fr: 'French', es: 'Spanish', de: 'German', ja: 'Japanese' };
  const langName = langMap[language] || 'English';

  const prompt = `
Write an engaging 90-second audio narration (approximately 220 words) for the monument "${monumentName}".
Language: ${langName}

Context:
- Historical Period: ${monumentData.historical_period || 'Unknown'}
- Year Built: ${monumentData.year_built || 'Unknown'}
- Location: ${monumentData.city || ''}, ${monumentData.country || ''}
- Description: ${monumentData.description || ''}
- Cultural Significance: ${monumentData.cultural_significance || ''}

Write as if you are a warm, knowledgeable tour guide speaking directly to a visitor.
Start with a dramatic opening, include 2-3 fascinating facts, and end with an inspiring closing.
Return only the narration text, no JSON, no stage directions.
`;

  const { text, provider } = await generateTextWithFallback(prompt, {
    cacheKey,
    preferQuality: true,
  });

  return { script: text.trim(), provider, language };
};

// ─── ENRICHMENT WITH DATABASE ─────────────────────────────────────────────────

/**
 * Enrich a Gemini detection result with PostgreSQL monument data.
 * @param {object} detectionResult - From detectMonumentFromImage()
 * @param {object} supabaseAdmin - Supabase admin client
 */
const enrichWithDatabaseData = async (detectionResult, supabaseAdmin) => {
  if (!detectionResult.detected || detectionResult.confidence < 0.5) {
    return detectionResult;
  }

  try {
    const { data: monuments } = await supabaseAdmin
      .from('monuments')
      .select('id, name, aliases, thumbnail_url, xp_reward, is_offline_available, monument_assets(asset_type, language, public_url, cloudinary_public_id)')
      .eq('status', 'active');

    if (!monuments?.length) return { ...detectionResult, databaseMatch: false };

    const name = detectionResult.name?.toLowerCase() || '';
    const match = monuments.find(m =>
      m.name?.toLowerCase().includes(name) ||
      m.aliases?.some(a => a.toLowerCase().includes(name)) ||
      name.includes(m.name?.toLowerCase())
    );

    if (match) {
      const assets = match.monument_assets || [];
      return {
        ...detectionResult,
        monumentId: match.id,
        thumbnailUrl: match.thumbnail_url,
        modelPublicId: assets.find(a => a.asset_type === 'model_3d')?.cloudinary_public_id || null,
        narrationPublicIds: Object.fromEntries(
          assets.filter(a => a.asset_type === 'narration').map(a => [a.language, a.cloudinary_public_id])
        ),
        isOfflineAvailable: match.is_offline_available,
        xpReward: match.xp_reward,
        databaseMatch: true,
      };
    }

    return { ...detectionResult, databaseMatch: false };
  } catch (error) {
    logger.error('[AI] Database enrichment error:', error);
    return { ...detectionResult, databaseMatch: false };
  }
};

module.exports = {
  detectMonumentFromImage,
  enrichWithDatabaseData,
  generateChatResponse,
  generateQuiz,
  generateNarrationScript,
  generateTextWithFallback,
  // Expose for health checks
  get geminiAvailable() { return geminiVisionModel !== null; },
  get groqAvailable() { return groqClient !== null; },
};
