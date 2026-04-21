// ════════════════════════════════════════════
//  src/middleware/auth.js
//  JWT authentication middleware.
//  Verifies the Bearer token on protected routes.
// ════════════════════════════════════════════
const jwt = require('jsonwebtoken');
const pool = require('../db/pool');

// auth — verifies JWT and attaches req.user
async function auth(req, res, next) {
  const header = req.headers.authorization;

  // Check that Authorization header exists and has correct format
  if (!header || !header.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'No token provided' });
  }

  const token = header.split(' ')[1];

  try {
    // Verify token signature and expiry
    const decoded = jwt.verify(token, process.env.JWT_SECRET);

    // Double-check user still exists and is active in DB
    const { rows } = await pool.query(
      'SELECT id, name, email, role, trainer_id, is_active FROM users WHERE id = $1',
      [decoded.id]
    );

    const user = rows[0];
    if (!user || !user.is_active) {
      return res.status(401).json({ error: 'User not found or inactive' });
    }

    req.user = user; // attach user to request
    next();
  } catch (err) {
    return res.status(401).json({ error: 'Invalid or expired token' });
  }
}

// adminOnly — must come AFTER auth middleware
function adminOnly(req, res, next) {
  if (req.user?.role !== 'admin') {
    return res.status(403).json({ error: 'Admin access required' });
  }
  next();
}

module.exports = { auth, adminOnly };
