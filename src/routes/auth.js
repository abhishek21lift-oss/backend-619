// ════════════════════════════════════════════
//  src/routes/auth.js
//  Authentication routes:
//    POST /api/auth/login          → get JWT
//    GET  /api/auth/me             → current user info
//    PUT  /api/auth/change-password
//    POST /api/auth/create-user    → admin creates trainer logins
// ════════════════════════════════════════════
const router = require('express').Router();
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { v4: uuid } = require('uuid');
const pool = require('../db/pool');
const { auth } = require('../middleware/auth');

// ── POST /api/auth/login ──
router.post('/login', async (req, res) => {
  const { email, password } = req.body;
  if (!email || !password) {
    return res.status(400).json({ error: 'Email and password required' });
  }

  try {
    // Find user by email (case-insensitive)
    const { rows } = await pool.query(
      'SELECT * FROM users WHERE LOWER(email) = LOWER($1) AND is_active = true',
      [email.trim()]
    );
    const user = rows[0];

    if (!user) {
      return res.status(401).json({ error: 'Invalid credentials' });
    }

    // Compare password against bcrypt hash
    const valid = await bcrypt.compare(password, user.password);
    if (!valid) {
      return res.status(401).json({ error: 'Invalid credentials' });
    }

    // Update last login timestamp
    await pool.query(
      'UPDATE users SET last_login = NOW() WHERE id = $1',
      [user.id]
    );

    // Sign JWT — include role so frontend can show correct dashboard
    const token = jwt.sign(
      { id: user.id, email: user.email, role: user.role },
      process.env.JWT_SECRET,
      { expiresIn: process.env.JWT_EXPIRES_IN || '7d' }
    );

    // Return token + safe user object (no password)
    res.json({
      token,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,           // 'admin' or 'trainer'
        trainer_id: user.trainer_id
      }
    });
  } catch (err) {
    console.error('Login error:', err.message);
    res.status(500).json({ error: 'Server error' });
  }
});

// ── GET /api/auth/me — returns current logged-in user ──
router.get('/me', auth, async (req, res) => {
  res.json({ user: req.user });
});

// ── PUT /api/auth/change-password ──
router.put('/change-password', auth, async (req, res) => {
  const { currentPassword, newPassword } = req.body;

  if (!currentPassword || !newPassword) {
    return res.status(400).json({ error: 'Both passwords required' });
  }
  if (newPassword.length < 6) {
    return res.status(400).json({ error: 'New password must be at least 6 characters' });
  }

  try {
    const { rows } = await pool.query('SELECT * FROM users WHERE id = $1', [req.user.id]);
    const user = rows[0];

    const valid = await bcrypt.compare(currentPassword, user.password);
    if (!valid) {
      return res.status(401).json({ error: 'Current password incorrect' });
    }

    // Hash the new password with bcrypt (cost factor 10)
    const hashed = await bcrypt.hash(newPassword, 10);
    await pool.query(
      'UPDATE users SET password = $1, updated_at = NOW() WHERE id = $2',
      [hashed, req.user.id]
    );

    res.json({ message: 'Password changed successfully' });
  } catch (err) {
    console.error('Change password error:', err.message);
    res.status(500).json({ error: 'Server error' });
  }
});

// ── POST /api/auth/create-user — Admin creates trainer login ──
router.post('/create-user', auth, async (req, res) => {
  // Only admins can create new logins
  if (req.user.role !== 'admin') {
    return res.status(403).json({ error: 'Admin only' });
  }

  const { name, email, password, role = 'trainer', trainer_id } = req.body;
  if (!name || !email || !password) {
    return res.status(400).json({ error: 'Name, email and password required' });
  }
  if (!['admin', 'trainer'].includes(role)) {
    return res.status(400).json({ error: 'Role must be admin or trainer' });
  }

  try {
    // Check if email already exists
    const { rows: existing } = await pool.query(
      'SELECT id FROM users WHERE LOWER(email) = LOWER($1)',
      [email.trim()]
    );
    if (existing.length > 0) {
      return res.status(409).json({ error: 'Email already registered' });
    }

    // Hash password
    const hashed = await bcrypt.hash(password, 10);
    const id = uuid();

    await pool.query(
      `INSERT INTO users (id, name, email, password, role, trainer_id)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [id, name, email.toLowerCase().trim(), hashed, role, trainer_id || null]
    );

    res.status(201).json({
      message: 'User created successfully',
      user: { id, name, email: email.toLowerCase(), role }
    });
  } catch (err) {
    console.error('Create user error:', err.message);
    res.status(500).json({ error: 'Server error' });
  }
});

// ── GET /api/auth/users — Admin lists all user accounts ──
router.get('/users', auth, async (req, res) => {
  if (req.user.role !== 'admin') {
    return res.status(403).json({ error: 'Admin only' });
  }
  try {
    const { rows } = await pool.query(
      'SELECT id, name, email, role, trainer_id, is_active, last_login, created_at FROM users ORDER BY created_at DESC'
    );
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: 'Server error' });
  }
});

// ── PUT /api/auth/users/:id/toggle — Admin enables/disables a user ──
router.put('/users/:id/toggle', auth, async (req, res) => {
  if (req.user.role !== 'admin') {
    return res.status(403).json({ error: 'Admin only' });
  }
  try {
    const { rows } = await pool.query(
      'UPDATE users SET is_active = NOT is_active, updated_at = NOW() WHERE id = $1 RETURNING id, is_active',
      [req.params.id]
    );
    if (!rows[0]) return res.status(404).json({ error: 'User not found' });
    res.json({ message: 'User updated', is_active: rows[0].is_active });
  } catch (err) {
    res.status(500).json({ error: 'Server error' });
  }
});

module.exports = router;
