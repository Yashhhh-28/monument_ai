const express = require('express');
const { asyncHandler } = require('../middleware/errorHandler');
const { authenticate, requireAdmin } = require('../middleware/auth');
const { supabaseAdmin } = require('../config/supabase');
const logger = require('../config/logger');

const router = express.Router();

// ─── POST /auth/profile ───────────────────────────────────────────────────────
// Create or update user profile in Supabase PostgreSQL after authentication.
// Called by the mobile app immediately after successful sign-in.
router.post(
  '/profile',
  authenticate,
  asyncHandler(async (req, res) => {
    const { displayName, photoURL, language, country } = req.body;

    // Check if user profile already exists
    const { data: existing } = await supabaseAdmin
      .from('users')
      .select('id, role, xp, level, streak')
      .eq('id', req.user.uid)
      .single();

    if (!existing) {
      // New user — create profile row (trigger may have already created it via auth.users)
      const { data: newUser, error } = await supabaseAdmin
        .from('users')
        .insert({
          id: req.user.uid,
          email: req.user.email,
          display_name: displayName || 'WonderLens Explorer',
          photo_url: photoURL || null,
          language: language || 'en',
          country: country || null,
          role: 'user',
          xp: 0,
          level: 1,
          streak: 0,
        })
        .select()
        .single();

      if (error) {
        // Profile may already exist (race condition with auth trigger) — try upsert
        const { data: upserted, error: upsertErr } = await supabaseAdmin
          .from('users')
          .upsert({
            id: req.user.uid,
            email: req.user.email,
            display_name: displayName || 'WonderLens Explorer',
            photo_url: photoURL || null,
            language: language || 'en',
            country: country || null,
          }, { onConflict: 'id', ignoreDuplicates: false })
          .select()
          .single();

        if (upsertErr) throw new Error(upsertErr.message);
        return res.status(201).json({ success: true, data: upserted, isNew: true });
      }

      logger.info(`New user profile created: ${req.user.uid}`);
      return res.status(201).json({ success: true, data: newUser, isNew: true });
    }

    // Update existing user profile
    const updates = { updated_at: new Date().toISOString() };
    if (displayName) updates.display_name = displayName;
    if (photoURL) updates.photo_url = photoURL;
    if (language) updates.language = language;
    if (country) updates.country = country;

    const { data: updated, error: updateErr } = await supabaseAdmin
      .from('users')
      .update(updates)
      .eq('id', req.user.uid)
      .select()
      .single();

    if (updateErr) throw new Error(updateErr.message);

    res.json({ success: true, data: updated, isNew: false });
  })
);

// ─── GET /auth/profile ────────────────────────────────────────────────────────
router.get(
  '/profile',
  authenticate,
  asyncHandler(async (req, res) => {
    const { data: user, error } = await supabaseAdmin
      .from('users')
      .select(`
        id, email, display_name, photo_url, role, xp, level, streak,
        language, country, last_active_at, created_at,
        user_achievements(count),
        saved_experiences(count)
      `)
      .eq('id', req.user.uid)
      .single();

    if (error || !user) {
      return res.status(404).json({ success: false, error: 'Profile not found' });
    }

    // Update last_active_at in background
    supabaseAdmin
      .from('users')
      .update({ last_active_at: new Date().toISOString() })
      .eq('id', req.user.uid)
      .then(() => {}).catch(() => {});

    res.json({ success: true, data: user });
  })
);

// ─── PUT /auth/profile ────────────────────────────────────────────────────────
router.put(
  '/profile',
  authenticate,
  asyncHandler(async (req, res) => {
    const allowed = ['display_name', 'photo_url', 'language', 'country'];
    const updates = {};

    for (const field of allowed) {
      if (req.body[field] !== undefined) updates[field] = req.body[field];
    }

    if (Object.keys(updates).length === 0) {
      return res.status(400).json({ success: false, error: 'No valid fields to update' });
    }

    updates.updated_at = new Date().toISOString();

    const { data: updated, error } = await supabaseAdmin
      .from('users')
      .update(updates)
      .eq('id', req.user.uid)
      .select()
      .single();

    if (error) throw new Error(error.message);
    res.json({ success: true, data: updated });
  })
);

// ─── POST /auth/set-admin ─────────────────────────────────────────────────────
// Promote a user to admin role. Only accessible by existing admins.
router.post(
  '/set-admin',
  authenticate,
  requireAdmin,
  asyncHandler(async (req, res) => {
    const { targetUserId } = req.body;
    if (!targetUserId) {
      return res.status(400).json({ success: false, error: 'targetUserId required' });
    }

    const { error } = await supabaseAdmin
      .from('users')
      .update({ role: 'admin', updated_at: new Date().toISOString() })
      .eq('id', targetUserId);

    if (error) throw new Error(error.message);

    logger.info(`Admin role granted to ${targetUserId} by ${req.user.uid}`);
    res.json({ success: true, message: `User ${targetUserId} promoted to admin` });
  })
);

// ─── GET /auth/stats ──────────────────────────────────────────────────────────
// Get user's full stats summary (XP, level, achievements, explored monuments)
router.get(
  '/stats',
  authenticate,
  asyncHandler(async (req, res) => {
    const { data: user, error } = await supabaseAdmin
      .from('users')
      .select(`
        id, xp, level, streak, last_active_at,
        user_achievements(achievement_id, earned_at, achievements(name, icon, xp_reward)),
        saved_experiences(monument_id, created_at, monuments(name, country, thumbnail_url))
      `)
      .eq('id', req.user.uid)
      .single();

    if (error || !user) {
      return res.status(404).json({ success: false, error: 'User not found' });
    }

    res.json({
      success: true,
      data: {
        xp: user.xp,
        level: user.level,
        streak: user.streak,
        lastActiveAt: user.last_active_at,
        achievements: user.user_achievements || [],
        exploredMonuments: user.saved_experiences || [],
        achievementCount: user.user_achievements?.length || 0,
        exploredCount: user.saved_experiences?.length || 0,
      },
    });
  })
);

module.exports = router;
