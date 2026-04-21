// ════════════════════════════════════════════════════
//  src/db/pool.js
//  PostgreSQL connection pool using the `pg` library.
//  Reads DATABASE_URL from environment variables.
// ════════════════════════════════════════════════════
const { Pool } = require('pg');

// pg reads DATABASE_URL automatically, or you can pass it explicitly
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  // SSL is required for Supabase cloud connections
  ssl: process.env.NODE_ENV === 'production' ? { rejectUnauthorized: false } : false,
  max: 10,               // max connections in pool
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 5000,
});

// Test connection on startup
pool.connect((err, client, release) => {
  if (err) {
    console.error('❌ Database connection failed:', err.message);
  } else {
    console.log('✅ Connected to Supabase PostgreSQL');
    release();
  }
});

module.exports = pool;
