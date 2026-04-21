// ════════════════════════════════════════════════════
//  src/server.js — 619 Fitness ERP Express API Server
//  Stack: Node.js + Express + PostgreSQL (Supabase)
// ════════════════════════════════════════════════════
require('dotenv').config();
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');

const app = express();
const PORT = process.env.PORT || 5000;

// ── Security headers ──
app.use(helmet());

// ── CORS — allow requests from the Next.js frontend ──
// In production this should be your exact Vercel URL.
// In development it allows localhost:3000.
const allowedOrigins = [
  process.env.FRONTEND_URL,       // e.g. https://your-app.vercel.app
  'http://localhost:3000',
  'http://localhost:3001',
].filter(Boolean);

app.use(cors({
  origin: (origin, callback) => {
    // Allow requests with no origin (e.g. Postman, curl)
    if (!origin) return callback(null, true);
    if (allowedOrigins.includes(origin)) return callback(null, true);
    callback(new Error(`CORS: origin ${origin} not allowed`));
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
}));

// ── Body parsing ──
app.use(express.json({ limit: '5mb' }));
app.use(express.urlencoded({ extended: true, limit: '5mb' }));

// ── Rate limiting ──
// Global: 1000 requests per 15 minutes per IP
app.use('/api/', rateLimit({ windowMs: 15 * 60 * 1000, max: 1000 }));
// Stricter limit on login to prevent brute-force
app.use('/api/auth/login', rateLimit({ windowMs: 15 * 60 * 1000, max: 20 }));

// ── Health check (no auth required) ──
app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    app: '619 Fitness ERP',
    version: '3.0.0',
    db: 'Supabase PostgreSQL',
    time: new Date().toISOString()
  });
});

// ── API Routes ──
app.use('/api/auth',      require('./routes/auth'));
app.use('/api/clients',   require('./routes/clients'));
app.use('/api/trainers',  require('./routes/trainers'));
app.use('/api/payments',  require('./routes/payments'));
app.use('/api/dashboard', require('./routes/dashboard'));

// ── 404 for unknown API routes ──
app.use('/api/*', (req, res) => {
  res.status(404).json({ error: `Route not found: ${req.method} ${req.path}` });
});

// ── Global error handler ──
app.use((err, req, res, next) => {
  console.error('❌ Unhandled error:', err.message);
  res.status(err.status || 500).json({ error: err.message || 'Internal server error' });
});

// ── Start server ──
app.listen(PORT, () => {
  console.log('\n🚀 619 Fitness ERP API running!');
  console.log(`   Local:  http://localhost:${PORT}`);
  console.log(`   Health: http://localhost:${PORT}/api/health`);
  console.log(`   DB:     Supabase PostgreSQL\n`);
});

module.exports = app;
