const express = require('express');
const { authenticate } = require('../middleware/auth');
const { asyncHandler } = require('../middleware/errorHandler');
const { generateChatResponse } = require('../services/aiService');
const { supabaseAdmin } = require('../config/supabase');
const logger = require('../config/logger');

const router = express.Router();

// ─── POST /chat/session ───────────────────────────────────────────────────────
router.post('/session', authenticate, asyncHandler(async (req, res) => {
  const { monumentId, monumentName } = req.body;
  if (!monumentName) {
    return res.status(400).json({ success: false, error: 'monumentName required' });
  }

  const { data: session, error } = await supabaseAdmin
    .from('chat_sessions')
    .insert({
      user_id: req.user.uid,
      monument_id: monumentId || null,
      monument_name: monumentName,
    })
    .select('id')
    .single();

  if (error) throw new Error(error.message);

  res.status(201).json({ success: true, data: { sessionId: session.id } });
}));

// ─── POST /chat/:sessionId/message ────────────────────────────────────────────
router.post('/:sessionId/message', authenticate, asyncHandler(async (req, res) => {
  const { sessionId } = req.params;
  const { message } = req.body;

  if (!message?.trim()) {
    return res.status(400).json({ success: false, error: 'Message is required' });
  }

  // Verify session ownership
  const { data: session, error: sErr } = await supabaseAdmin
    .from('chat_sessions')
    .select('id, user_id, monument_name')
    .eq('id', sessionId)
    .single();

  if (sErr || !session) {
    return res.status(404).json({ success: false, error: 'Chat session not found' });
  }
  if (session.user_id !== req.user.uid) {
    return res.status(403).json({ success: false, error: 'Access denied' });
  }

  // Fetch recent message history (last 10) for context
  const { data: history } = await supabaseAdmin
    .from('chat_messages')
    .select('role, content')
    .eq('session_id', sessionId)
    .order('created_at', { ascending: false })
    .limit(10);

  const chatHistory = (history || []).reverse();

  // Generate AI response — Gemini primary, Groq fallback
  const { response: aiResponse, provider } = await generateChatResponse(
    session.monument_name,
    message.trim(),
    chatHistory
  );

  // Persist both messages in one batch insert
  await supabaseAdmin.from('chat_messages').insert([
    { session_id: sessionId, role: 'user', content: message.trim() },
    { session_id: sessionId, role: 'assistant', content: aiResponse },
  ]);

  // Update session timestamp
  await supabaseAdmin
    .from('chat_sessions')
    .update({ updated_at: new Date().toISOString() })
    .eq('id', sessionId);

  // Analytics (fire-and-forget)
  supabaseAdmin.from('analytics_events').insert({
    user_id: req.user.uid,
    monument_id: session.monument_id,
    event_type: 'chat_message',
    metadata: { ai_provider: provider },
  }).then(() => {}).catch(() => {});

  res.json({
    success: true,
    data: {
      sessionId,
      response: aiResponse,
      provider,
      suggestedQuestions: generateSuggestedQuestions(session.monument_name),
    },
  });
}));

// ─── GET /chat/:sessionId/history ─────────────────────────────────────────────
router.get('/:sessionId/history', authenticate, asyncHandler(async (req, res) => {
  const { data: session, error: sErr } = await supabaseAdmin
    .from('chat_sessions')
    .select('id, user_id, monument_name')
    .eq('id', req.params.sessionId)
    .single();

  if (sErr || !session) return res.status(404).json({ success: false, error: 'Session not found' });
  if (session.user_id !== req.user.uid) return res.status(403).json({ success: false, error: 'Access denied' });

  const { data: messages } = await supabaseAdmin
    .from('chat_messages')
    .select('id, role, content, created_at')
    .eq('session_id', req.params.sessionId)
    .order('created_at', { ascending: true });

  res.json({ success: true, data: messages || [] });
}));

// ─── GET /chat/sessions ───────────────────────────────────────────────────────
router.get('/', authenticate, asyncHandler(async (req, res) => {
  const { data: sessions } = await supabaseAdmin
    .from('chat_sessions')
    .select('id, monument_name, updated_at, monument_id')
    .eq('user_id', req.user.uid)
    .order('updated_at', { ascending: false })
    .limit(20);

  res.json({ success: true, data: sessions || [] });
}));

function generateSuggestedQuestions(monumentName) {
  return [
    `What is the most fascinating fact about ${monumentName}?`,
    `When was ${monumentName} built and who built it?`,
    `What architectural style is ${monumentName}?`,
    `Can you quiz me about ${monumentName}?`,
    `What are the best times to visit ${monumentName}?`,
  ];
}

module.exports = router;
