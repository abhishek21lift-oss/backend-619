// ════════════════════════════════════════════
//  src/routes/payments.js
// ════════════════════════════════════════════
const router = require('express').Router();
const { v4: uuid } = require('uuid');
const pool = require('../db/pool');
const { auth, adminOnly } = require('../middleware/auth');

// ── GET /api/payments ──
router.get('/', auth, async (req, res) => {
  const { client_id, trainer_id, from, to, limit = 100, offset = 0 } = req.query;

  const conditions = [];
  const params = [];
  let pIdx = 1;

  // Trainers see only their own payments
  if (req.user.role === 'trainer' && req.user.trainer_id) {
    conditions.push(`trainer_id = $${pIdx++}`);
    params.push(req.user.trainer_id);
  } else if (trainer_id) {
    conditions.push(`trainer_id = $${pIdx++}`);
    params.push(trainer_id);
  }

  if (client_id) { conditions.push(`client_id = $${pIdx++}`); params.push(client_id); }
  if (from)      { conditions.push(`date >= $${pIdx++}`);      params.push(from); }
  if (to)        { conditions.push(`date <= $${pIdx++}`);      params.push(to); }

  const where = conditions.length ? 'WHERE ' + conditions.join(' AND ') : '';

  try {
    const { rows } = await pool.query(
      `SELECT * FROM payments ${where} ORDER BY date DESC, created_at DESC LIMIT $${pIdx++} OFFSET $${pIdx++}`,
      [...params, parseInt(limit), parseInt(offset)]
    );
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: 'Server error' });
  }
});

// ── POST /api/payments — record a payment ──
router.post('/', auth, async (req, res) => {
  const d = req.body;
  if (!d.client_id || !d.amount || !d.date) {
    return res.status(400).json({ error: 'client_id, amount, and date are required' });
  }

  try {
    const id = uuid();
    // Generate receipt number: RCP-YYYYMMDD-XXXX
    const { rows: last } = await pool.query(`SELECT receipt_no FROM payments ORDER BY created_at DESC LIMIT 1`);
    const today = new Date().toISOString().split('T')[0].replace(/-/g, '');
    const receiptNo = `RCP-${today}-${String(Math.floor(Math.random() * 9000) + 1000)}`;

    const amount = parseFloat(d.amount);
    const incentiveAmt = amount * (parseFloat(d.incentive_rate) || 0.5);

    await pool.query(`
      INSERT INTO payments (id, client_id, client_name, trainer_id, trainer_name,
        amount, method, date, receipt_no, package_type, incentive_amt, notes)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
      [
        id, d.client_id, d.client_name || null,
        d.trainer_id || null, d.trainer_name || null,
        amount, d.method || 'CASH', d.date, receiptNo,
        d.package_type || null, incentiveAmt, d.notes || null
      ]
    );

    // Update client's paid and balance amounts
    await pool.query(`
      UPDATE clients
      SET paid_amount = paid_amount + $1,
          balance_amount = balance_amount - $1,
          updated_at = NOW()
      WHERE id = $2`,
      [amount, d.client_id]
    );

    const { rows } = await pool.query('SELECT * FROM payments WHERE id = $1', [id]);
    res.status(201).json({ message: 'Payment recorded', payment: rows[0] });
  } catch (err) {
    console.error('Create payment error:', err.message);
    res.status(500).json({ error: 'Server error' });
  }
});

// ── DELETE /api/payments/:id (admin only) ──
router.delete('/:id', auth, adminOnly, async (req, res) => {
  try {
    const { rows } = await pool.query(
      'DELETE FROM payments WHERE id = $1 RETURNING *',
      [req.params.id]
    );
    if (!rows[0]) return res.status(404).json({ error: 'Payment not found' });

    // Reverse the balance update on the client
    await pool.query(`
      UPDATE clients
      SET paid_amount = paid_amount - $1,
          balance_amount = balance_amount + $1,
          updated_at = NOW()
      WHERE id = $2`,
      [rows[0].amount, rows[0].client_id]
    );

    res.json({ message: 'Payment deleted' });
  } catch (err) {
    res.status(500).json({ error: 'Server error' });
  }
});

module.exports = router;
