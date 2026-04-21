// ════════════════════════════════════════════
//  src/routes/trainers.js
//  CRUD for trainers (admin-only write access)
// ════════════════════════════════════════════
const router = require('express').Router();
const { v4: uuid } = require('uuid');
const pool = require('../db/pool');
const { auth, adminOnly } = require('../middleware/auth');

// ── GET /api/trainers — list all trainers with stats ──
router.get('/', auth, async (req, res) => {
  try {
    const { rows: trainers } = await pool.query(
      'SELECT * FROM trainers ORDER BY name'
    );

    // Attach live stats for each trainer
    const withStats = await Promise.all(trainers.map(async (t) => {
      const { rows: stats } = await pool.query(`
        SELECT
          COUNT(*) FILTER (WHERE status = 'active') AS active_clients,
          COUNT(*)                                  AS total_clients
        FROM clients WHERE trainer_id = $1
      `, [t.id]);

      const { rows: rev } = await pool.query(`
        SELECT
          COALESCE(SUM(amount) FILTER (WHERE date >= DATE_TRUNC('month', NOW())), 0) AS month_revenue,
          COALESCE(SUM(amount), 0)                                                    AS all_time_revenue
        FROM payments WHERE trainer_id = $1
      `, [t.id]);

      const monthRevenue = parseFloat(rev[0].month_revenue);
      const incentiveRate = parseFloat(t.incentive_rate) || 0.5;

      return {
        ...t,
        active_clients: parseInt(stats[0].active_clients),
        total_clients: parseInt(stats[0].total_clients),
        month_revenue: monthRevenue,
        all_time_revenue: parseFloat(rev[0].all_time_revenue),
        month_incentive: Math.round(monthRevenue * incentiveRate)
      };
    }));

    res.json(withStats);
  } catch (err) {
    console.error('Get trainers error:', err.message);
    res.status(500).json({ error: 'Server error' });
  }
});

// ── GET /api/trainers/:id ──
router.get('/:id', auth, async (req, res) => {
  try {
    const { rows } = await pool.query('SELECT * FROM trainers WHERE id = $1', [req.params.id]);
    if (!rows[0]) return res.status(404).json({ error: 'Trainer not found' });
    res.json(rows[0]);
  } catch (err) {
    res.status(500).json({ error: 'Server error' });
  }
});

// ── POST /api/trainers — create trainer (admin only) ──
router.post('/', auth, adminOnly, async (req, res) => {
  const d = req.body;
  if (!d.name) return res.status(400).json({ error: 'Trainer name required' });

  try {
    const id = uuid();
    // incentive_rate stored as decimal: 50% → 0.5
    const incentiveRate = (parseFloat(d.incentive_rate) || 50) / 100;

    await pool.query(`
      INSERT INTO trainers (
        id, name, mobile, email, dob, gender, address, role,
        joining_date, salary, incentive_rate, specialization,
        certifications, status, notes
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,
      [
        id, d.name, d.mobile || null, d.email?.toLowerCase() || null,
        d.dob || null, d.gender || null, d.address || null,
        d.role || 'Personal Trainer', d.joining_date || null,
        parseFloat(d.salary) || 0, incentiveRate,
        d.specialization || null, d.certifications || null,
        d.status || 'active', d.notes || null
      ]
    );

    const { rows } = await pool.query('SELECT * FROM trainers WHERE id = $1', [id]);
    res.status(201).json({ message: 'Trainer created', trainer: rows[0] });
  } catch (err) {
    console.error('Create trainer error:', err.message);
    res.status(500).json({ error: 'Server error' });
  }
});

// ── PUT /api/trainers/:id — update trainer (admin only) ──
router.put('/:id', auth, adminOnly, async (req, res) => {
  const d = req.body;
  try {
    const incentiveRate = d.incentive_rate ? (parseFloat(d.incentive_rate) / 100) : undefined;

    await pool.query(`
      UPDATE trainers SET
        name=$1, mobile=$2, email=$3, dob=$4, gender=$5, address=$6,
        role=$7, joining_date=$8, salary=$9, incentive_rate=$10,
        specialization=$11, certifications=$12, status=$13, notes=$14,
        updated_at=NOW()
      WHERE id=$15`,
      [
        d.name, d.mobile || null, d.email?.toLowerCase() || null,
        d.dob || null, d.gender || null, d.address || null,
        d.role || 'Personal Trainer', d.joining_date || null,
        parseFloat(d.salary) || 0,
        incentiveRate ?? 0.5,
        d.specialization || null, d.certifications || null,
        d.status || 'active', d.notes || null,
        req.params.id
      ]
    );

    const { rows } = await pool.query('SELECT * FROM trainers WHERE id = $1', [req.params.id]);
    if (!rows[0]) return res.status(404).json({ error: 'Trainer not found' });
    res.json({ message: 'Trainer updated', trainer: rows[0] });
  } catch (err) {
    res.status(500).json({ error: 'Server error' });
  }
});

// ── DELETE /api/trainers/:id (admin only) ──
router.delete('/:id', auth, adminOnly, async (req, res) => {
  try {
    const { rows } = await pool.query('DELETE FROM trainers WHERE id = $1 RETURNING id', [req.params.id]);
    if (!rows[0]) return res.status(404).json({ error: 'Trainer not found' });
    res.json({ message: 'Trainer deleted' });
  } catch (err) {
    res.status(500).json({ error: 'Server error' });
  }
});

module.exports = router;
