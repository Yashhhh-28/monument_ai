const { createClient } = require('@supabase/supabase-js');
const jwt = require('jsonwebtoken');
const logger = require('../config/logger');
const { supabaseAdmin, createUserClient } = require('../config/supabase');

/**
 * Supabase JWT authentication middleware.
 * Verifies the Supabase-issued JWT and attaches user to req.user.
 */
const authenticate = async (req, res, next) => {
  try {
    const authHeader = req.headers.authorization;

    if (!authHeader?.startsWith('Bearer ')) {
      return res.status(401).json({
        success: false,
        error: 'Authorization header missing or malformed. Expected: Bearer <token>',
      });
    }

    const token = authHeader.split('Bearer ')[1];

    // Verify the JWT using Supabase JWT secret
    let decoded;
    try {
      decoded = jwt.verify(token, process.env.SUPABASE_JWT_SECRET);
    } catch (jwtErr) {
      return res.status(401).json({
        success: false,
        error: jwtErr.name === 'TokenExpiredError'
          ? 'Session expired — please sign in again'
          : 'Invalid authentication token',
      });
    }

    const userId = decoded.sub;
    if (!userId) {
      return res.status(401).json({ success: false, error: 'Invalid token: no subject' });
    }

    // Fetch user role from PostgreSQL
    const { data: userRow, error } = await supabaseAdmin
      .from('users')
      .select('id, email, display_name, role')
      .eq('id', userId)
      .single();

    if (error || !userRow) {
      // User authenticated but no profile yet — auto-create
      req.user = { uid: userId, email: decoded.email, role: 'user' };
    } else {
      req.user = {
        uid: userRow.id,
        email: userRow.email,
        displayName: userRow.display_name,
        role: userRow.role,
      };
    }

    // Attach a user-scoped Supabase client (respects RLS)
    req.supabase = createUserClient(token);

    next();
  } catch (error) {
    logger.error('Authentication middleware error:', error.message);
    res.status(500).json({ success: false, error: 'Authentication service unavailable' });
  }
};

/**
 * Admin-only authorization middleware.
 * Must be used AFTER authenticate.
 */
const requireAdmin = (req, res, next) => {
  if (req.user?.role !== 'admin') {
    logger.warn(`Unauthorized admin access attempt by user: ${req.user?.uid}`);
    return res.status(403).json({
      success: false,
      error: 'Administrator access required',
    });
  }
  next();
};

/**
 * Optional authentication — attaches user if token present, but doesn't block.
 */
const optionalAuth = async (req, res, next) => {
  const authHeader = req.headers.authorization;
  if (!authHeader?.startsWith('Bearer ')) return next();

  try {
    const token = authHeader.split('Bearer ')[1];
    const decoded = jwt.verify(token, process.env.SUPABASE_JWT_SECRET);
    const { data: userRow } = await supabaseAdmin
      .from('users').select('id, role').eq('id', decoded.sub).single();
    req.user = { uid: decoded.sub, email: decoded.email, role: userRow?.role || 'user' };
    req.supabase = createUserClient(token);
  } catch { /* continue unauthenticated */ }

  next();
};

module.exports = { authenticate, requireAdmin, optionalAuth };
