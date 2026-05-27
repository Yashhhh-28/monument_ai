const express = require('express');
const { authenticate } = require('../middleware/auth');
const { asyncHandler } = require('../middleware/errorHandler');
const { generateQuiz } = require('../services/aiService');
const { supabaseAdmin } = require('../config/supabase');

const router = express.Router();

// ─── GET /quiz/:monumentId ────────────────────────────────────────────────────
router.get('/:monumentId', authenticate, asyncHandler(async (req, res) => {
  const { monumentId } = req.params;
  const difficulty = req.query.difficulty || 'medium';

  // Check for existing quiz in PostgreSQL
  const { data: existing } = await supabaseAdmin
    .from('quizzes')
    .select('*, quiz_questions(*)')
    .eq('monument_id', monumentId)
    .eq('difficulty', difficulty)
    .order('created_at', { ascending: false })
    .limit(1)
    .single();

  if (existing && existing.quiz_questions?.length > 0) {
    return res.json({ success: true, data: existing, source: 'cached' });
  }

  // Fetch monument name for AI generation
  const { data: monument, error: mErr } = await supabaseAdmin
    .from('monuments')
    .select('name')
    .eq('id', monumentId)
    .single();

  if (mErr || !monument) {
    return res.status(404).json({ success: false, error: 'Monument not found' });
  }

  // Generate quiz with Gemini (falls back to Groq automatically)
  const quizData = await generateQuiz(monument.name, difficulty);
  const xpReward = difficulty === 'hard' ? 100 : difficulty === 'medium' ? 60 : 30;

  // Store quiz
  const { data: quiz, error: qErr } = await supabaseAdmin
    .from('quizzes')
    .insert({ monument_id: monumentId, difficulty, xp_reward: xpReward })
    .select()
    .single();

  if (qErr) throw new Error(qErr.message);

  // Store questions
  const questions = quizData.questions.map((q, i) => ({
    quiz_id: quiz.id,
    question_text: q.question,
    options: q.options,
    correct_answer: q.correctAnswer,
    explanation: q.explanation,
    xp_reward: q.xpReward || 20,
    display_order: i,
  }));

  const { data: insertedQs } = await supabaseAdmin
    .from('quiz_questions')
    .insert(questions)
    .select();

  res.json({ success: true, data: { ...quiz, quiz_questions: insertedQs }, source: 'generated' });
}));

// ─── POST /quiz/:quizId/submit ────────────────────────────────────────────────
router.post('/:quizId/submit', authenticate, asyncHandler(async (req, res) => {
  const { quizId } = req.params;
  const { answers } = req.body; // { [questionId]: "A" }

  const { data: quiz, error } = await supabaseAdmin
    .from('quizzes')
    .select('*, quiz_questions(*)')
    .eq('id', quizId)
    .single();

  if (error || !quiz) {
    return res.status(404).json({ success: false, error: 'Quiz not found' });
  }

  let score = 0;
  const results = quiz.quiz_questions.map(q => {
    const userAnswer = answers[q.id];
    const correct = userAnswer === q.correct_answer;
    if (correct) score++;
    return {
      questionId: q.id,
      question: q.question_text,
      userAnswer,
      correctAnswer: q.correct_answer,
      correct,
      explanation: q.explanation,
    };
  });

  const total = quiz.quiz_questions.length;
  const percentage = Math.round((score / total) * 100);
  const xpEarned = Math.round(quiz.xp_reward * (percentage / 100));

  // Record attempt
  await supabaseAdmin.from('quiz_attempts').insert({
    user_id: req.user.uid,
    quiz_id: quizId,
    score,
    total,
    xp_earned: xpEarned,
    answers,
  });

  // Award XP
  if (xpEarned > 0) {
    await supabaseAdmin.rpc('award_xp', {
      p_user_id: req.user.uid,
      p_xp: xpEarned,
    });
  }

  // Analytics
  supabaseAdmin.from('analytics_events').insert({
    user_id: req.user.uid,
    monument_id: quiz.monument_id,
    event_type: 'quiz_complete',
    metadata: { score, total, percentage, xp_earned: xpEarned },
  }).then(() => {}).catch(() => {});

  res.json({
    success: true,
    data: {
      score,
      total,
      percentage,
      xpEarned,
      passed: percentage >= 60,
      perfect: percentage === 100,
      results,
    },
  });
}));

module.exports = router;
