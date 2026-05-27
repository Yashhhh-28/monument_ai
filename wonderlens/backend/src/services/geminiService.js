const { visionModel, textModel } = require('../config/gemini');
const { db } = require('../config/firebase');
const NodeCache = require('node-cache');
const sharp = require('sharp');
const logger = require('../config/logger');

// Cache monument detection results for 24 hours
const detectionCache = new NodeCache({ stdTTL: 86400 });

/**
 * DETECTION PROMPT — returns structured JSON from Gemini Vision
 */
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
 * Compress and prepare image for Gemini Vision API
 */
const prepareImageForVision = async (imageBuffer) => {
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

/**
 * Parse Gemini response JSON safely
 */
const parseDetectionResponse = (text) => {
  try {
    // Strip markdown code fences if present
    const cleaned = text.replace(/```json\n?/g, '').replace(/```\n?/g, '').trim();
    return JSON.parse(cleaned);
  } catch (err) {
    logger.error('Failed to parse Gemini response:', text);
    return { detected: false, confidence: 0.0, error: 'parse_error' };
  }
};

/**
 * Detect monument from image buffer
 * @param {Buffer} imageBuffer - Raw image bytes
 * @param {number} retryCount - Current retry attempt
 * @returns {object} Detection result
 */
const detectMonumentFromImage = async (imageBuffer, retryCount = 0) => {
  const MAX_RETRIES = 2;

  try {
    if (!visionModel) {
      throw new Error('Gemini Vision model not initialized');
    }

    const imagePart = await prepareImageForVision(imageBuffer);

    const result = await visionModel.generateContent([
      DETECTION_PROMPT,
      imagePart,
    ]);

    const response = await result.response;
    const text = response.text();
    const detection = parseDetectionResponse(text);

    logger.info(`Monument detection: ${detection.detected ? detection.name : 'Not detected'} (confidence: ${detection.confidence})`);

    return detection;

  } catch (error) {
    logger.error(`Monument detection error (attempt ${retryCount + 1}):`, error);

    if (retryCount < MAX_RETRIES) {
      logger.info(`Retrying detection (attempt ${retryCount + 2})...`);
      await new Promise(resolve => setTimeout(resolve, 1000 * (retryCount + 1)));
      return detectMonumentFromImage(imageBuffer, retryCount + 1);
    }

    return {
      detected: false,
      confidence: 0.0,
      error: 'detection_failed',
      message: 'Unable to process image at this time. Please try again.',
    };
  }
};

/**
 * Enrich detection with Firestore data
 */
const enrichWithDatabaseData = async (detectionResult) => {
  if (!detectionResult.detected || detectionResult.confidence < 0.5) {
    return detectionResult;
  }

  try {
    // Search Firestore for matching monument
    const snapshot = await db.collection('monuments')
      .where('status', '==', 'active')
      .get();

    const monuments = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
    const name = detectionResult.name?.toLowerCase();

    const match = monuments.find(m =>
      m.name?.toLowerCase().includes(name) ||
      m.aliases?.some(alias => alias.toLowerCase().includes(name)) ||
      name?.includes(m.name?.toLowerCase())
    );

    if (match) {
      return {
        ...detectionResult,
        monumentId: match.id,
        thumbnailUrl: match.thumbnailUrl,
        modelUrl: match.modelUrl,
        narrationUrls: match.narrationUrls,
        isOfflineAvailable: match.isOfflineAvailable,
        xpReward: match.xpReward,
        databaseMatch: true,
      };
    }

    return { ...detectionResult, databaseMatch: false };

  } catch (error) {
    logger.error('Firestore enrichment error:', error);
    return { ...detectionResult, databaseMatch: false };
  }
};

/**
 * Generate AI chatbot response for a monument
 */
const generateChatResponse = async (monumentName, userMessage, chatHistory = []) => {
  if (!textModel) throw new Error('Gemini text model not initialized');

  const systemContext = `
You are WonderBot, an expert AI guide for the monument "${monumentName}".
You have deep knowledge of its history, architecture, culture, and visitor information.
You are friendly, educational, and engaging — perfect for students and tourists.
Keep responses concise (2-4 paragraphs max) unless asked for detail.
You can generate quizzes when asked.
`;

  const historyText = chatHistory
    .map(msg => `${msg.role === 'user' ? 'User' : 'WonderBot'}: ${msg.content}`)
    .join('\n');

  const prompt = `${systemContext}\n\nChat history:\n${historyText}\n\nUser: ${userMessage}\n\nWonderBot:`;

  const result = await textModel.generateContent(prompt);
  const response = await result.response;
  return response.text();
};

/**
 * Generate a quiz for a monument
 */
const generateQuiz = async (monumentName, difficulty = 'medium') => {
  if (!textModel) throw new Error('Gemini text model not initialized');

  const prompt = `
Generate a ${difficulty} difficulty quiz about "${monumentName}" with exactly 5 questions.
Return ONLY valid JSON (no markdown):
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

  const result = await textModel.generateContent(prompt);
  const response = await result.response;
  const text = response.text();

  try {
    const cleaned = text.replace(/```json\n?/g, '').replace(/```\n?/g, '').trim();
    return JSON.parse(cleaned);
  } catch {
    throw new Error('Failed to parse quiz response');
  }
};

module.exports = {
  detectMonumentFromImage,
  enrichWithDatabaseData,
  generateChatResponse,
  generateQuiz,
};
