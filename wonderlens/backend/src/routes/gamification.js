const express = require('express');
const { authenticate } = require('../middleware/auth');
const { asyncHandler } = require('../middleware/errorHandler');
const { supabaseAdmin } = require('../config/supabase');

const router = express.Router();

const LEVEL_THRESHOLDS = [0, 100, 250, 500, 900, 1500, 2300, 3400, 5000, 7000, 10000];

const XP_REWARDS = {
  monument_scan: 20,
  complete_narration: 15,
  first_ar_placement: 30,
  share_monument: 10,
  download_pack: 5,
  daily_login: 10,
};

// ─── GET /gamification/leaderboard ───────────────────────────────────────
router.get('/leaderboard', authenticate, asyncHandler(async (req, res) => {
  // Use the materialized view for fast leaderboard reads
  const { data: leaderboard, error } = await supabaseAdmin
    .from('leaderboard')
    .select('*')
    .limit(100);

  if (error) throw new Error(error.message);

  // Find user's rank
  const userRank = leaderboard.find(e => e.user_id === req.user.uid);

  res.json({
    success: true,
    data: {
      leaderboard: leaderboard || [],
      userRank: userRank?.rank || null,
      userEntry: userRank || null,
    },
  });
}));

// ─── POST /gamification/xp ───────────────────────────────────────────────
router.post('/xp', authenticate, asyncHandler(async (req, res) => {
  const { action, monumentId } = req.body;

  const xpAmount = XP_REWARDS[action];
  if (!xpAmount) {
    return res.status(400).json({ success: false, error: `Invalid action: ${action}` });
  }

  // Call stored procedure to atomically update XP + level + streak
  const { data: result, error } = await supabaseAdmin.rpc('award_xp_action', {
    p_user_id: req.user.uid,
    p_xp: xpAmount,
    p_action: action,
    p_monument_id: monumentId || null,
  });

  if (error) throw new Error(error.message);

  // Check and award new achievements
  const newBadges = await checkAndAwardAchievements(req.user.uid);

  // Log analytics
  supabaseAdmin.from('analytics_events').insert({
    user_id: req.user.uid,
    monument_id: monumentId || null,
    event_type: action,
    metadata: { xp_awarded: xpAmount },
  }).then(() => {}).catch(() => {});

  res.json({
    success: true,
    data: {
      xpAwarded: xpAmount,
      totalXP: result?.total_xp,
      level: result?.new_level,
      leveledUp: result?.leveled_up,
      newBadges,
    },
  });
}));

// ─── GET /gamification/achievements ──────────────────────────────────────
router.get('/achievements', authenticate, asyncHandler(async (req, res) => {
  const { data: allAchievements } = await supabaseAdmin
    .from('achievements')
    .select('*')
    .order('xp_reward', { ascending: true });

  const { data: earned } = await supabaseAdmin
    .from('user_achievements')
    .select('achievement_id, earned_at')
    .eq('user_id', req.user.uid);

  const earnedSet = new Set((earned || []).map(e => e.achievement_id));
  const earnedMap = Object.fromEntries((earned || []).map(e => [e.achievement_id, e.earned_at]));

  const achievements = (allAchievements || []).map(a => ({
    ...a,
    unlocked: earnedSet.has(a.id),
    earnedAt: earnedMap[a.id] || null,
  }));

  res.json({ success: true, data: achievements });
}));

// ─── GET /gamification/profile ────────────────────────────────────────────
router.get('/profile', authenticate, asyncHandler(async (req, res) => {
  const { data: user, error } = await supabaseAdmin
    .from('users')
    .select(`
      id, display_name, photo_url, xp, level, streak, last_active_at, language,
      saved_experiences (count),
      user_achievements (achievement_id)
    `)
    .eq('id', req.user.uid)
    .single();

  if (error || !user) {
    return res.status(404).json({ success: false, error: 'User profile not found' });
  }

  const xpToNext = calculateXPToNextLevel(user.xp, user.level);
  const levelProgress = calculateLevelProgress(user.xp, user.level);

  res.json({
    success: true,
    data: {
      ...user,
      xpToNextLevel: xpToNext,
      levelProgressPercent: levelProgress,
      exploredCount: user.saved_experiences?.[0]?.count || 0,
      badgeCount: user.user_achievements?.length || 0,
    },
  });
}));

async function checkAndAwardAchievements(userId) {
  const { data: user } = await supabaseAdmin
    .from('users')
    .select('xp, streak')
    .eq('id', userId)
    .single();

  const { data: exploredCount } = await supabaseAdmin
    .from('saved_experiences')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', userId);

  const { data: earned } = await supabaseAdmin
    .from('user_achievements')
    .select('achievement_id')
    .eq('user_id', userId);

  const earnedIds = new Set((earned || []).map(e => e.achievement_id));
  const { data: allAchievements } = await supabaseAdmin.from('achievements').select('*');

  const toAward = [];
  for (const ach of (allAchievements || [])) {
    if (earnedIds.has(ach.id)) continue;
    const cond = ach.condition;
    let met = false;

    if (cond.type === 'xp_threshold') met = (user?.xp || 0) >= cond.threshold;
    else if (cond.type === 'scan_count') met = (exploredCount || 0) >= cond.threshold;
    else if (cond.type === 'streak') met = (user?.streak || 0) >= cond.threshold;

    if (met) toAward.push({ user_id: userId, achievement_id: ach.id });
  }

  if (toAward.length > 0) {
    await supabaseAdmin.from('user_achievements').insert(toAward);
    // Award bonus XP for achievements
    const bonusXP = toAward.reduce((sum, a) => {
      const ach = allAchievements.find(x => x.id === a.achievement_id);
      return sum + (ach?.xp_reward || 0);
    }, 0);
    if (bonusXP > 0) {
      await supabaseAdmin.rpc('award_xp', { p_user_id: userId, p_xp: bonusXP });
    }
  }

  return toAward.map(a => a.achievement_id);
}

function calculateXPToNextLevel(xp, level) {
  if (level >= LEVEL_THRESHOLDS.length) return 0;
  return LEVEL_THRESHOLDS[level] - xp;
}

function calculateLevelProgress(xp, level) {
  const start = LEVEL_THRESHOLDS[level - 1] || 0;
  const end = LEVEL_THRESHOLDS[level] || LEVEL_THRESHOLDS[LEVEL_THRESHOLDS.length - 1];
  return Math.round(((xp - start) / (end - start)) * 100);
}

module.exports = router;
