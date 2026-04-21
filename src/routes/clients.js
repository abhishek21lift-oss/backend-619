// ════════════════════════════════════════════
//  src/routes/clients.js
//  CRUD for gym clients.
//  Trainers can only see/edit their own clients.
//  Admins see everyone.
// ════════════════════════════════════════════
const router = require('express').Router();
const { v4: uuid } = require('uuid');
const pool = require('../db/pool');
const { auth, adminOnly } = require('../middleware/auth');

// ── GET /api/clients — list with search + filters ──
router.get('/', auth, async (req, res) => {
  const { search, status, trainer_id, dues, limit = 200, offset = 0 } = req.query;

  // Build dynamic WHERE clauses
  const conditions = [];
  const params = [];
  let pIdx = 1; // PostgreSQL uses $1, $2, ...

  // Trainer role: restrict to own clients only
  if (req.user.role === 'trainer' && req.user.trainer_id) {
    conditions.push(`trainer_id = $${pIdx++}`);
    params.push(req.user.trainer_id);
  } else if (trainer_id) {
    conditions.push(`trainer_id = $${pIdx++}`);
    params.push(trainer_id);
  }

  if (search) {
    conditions.push(`(LOWER(name) LIKE $${pIdx} OR mobile LIKE $${pIdx} OR client_id LIKE $${pIdx})`);
    params.push(`%${search.toLowerCase()}%`);
    pIdx++;
  }

  if (status === 'expiring') {
    // Clients whose membership expires in the next 7 days
    conditions.push(`status = 'active' AND pt_end_date BETWEEN CURRENT_DATE AND CURRENT_DATE + INTERVAL '7 days'`);
  } else if (status) {
    conditions.push(`status = $${pIdx++}`);
    params.push(status);
  }

  if (dues === 'yes') {
    conditions.push('balance_amount > 0');
  } else if (dues === 'no') {
    conditions.push('balance_amount = 0');
  }

  const where = conditions.length > 0 ? 'WHERE ' + conditions.join(' AND ') : '';

  try {
    // Auto-expire memberships that have passed end date
    await pool.query(
      `UPDATE clients SET status = 'expired', updated_at = NOW()
       WHERE status = 'active' AND pt_end_date < CURRENT_DATE`
    );

    const query = `
      SELECT * FROM clients
      ${where}
      ORDER BY created_at DESC
      LIMIT $${pIdx++} OFFSET $${pIdx++}
    `;
    params.push(parseInt(limit), parseInt(offset));

    const { rows } = await pool.query(query, params);
    res.json(rows);
  } catch (err) {
    console.error('Get clients error:', err.message);
    res.status(500).json({ error: 'Server error' });
  }
});

// ── GET /api/clients/:id ──
router.get('/:id', auth, async (req, res) => {
  try {
    const { rows } = await pool.query('SELECT * FROM clients WHERE id = $1', [req.params.id]);
    if (!rows[0]) return res.status(404).json({ error: 'Client not found' });

    // Trainers can only view their own clients
    if (req.user.role === 'trainer' && rows[0].trainer_id !== req.user.trainer_id) {
      return res.status(403).json({ error: 'Access denied' });
    }

    res.json(rows[0]);
  } catch (err) {
    res.status(500).json({ error: 'Server error' });
  }
});

// ── POST /api/clients — create new client ──
router.post('/', auth, async (req, res) => {
  const d = req.body;
  if (!d.name) return res.status(400).json({ error: 'Client name required' });

  try {
    // Generate sequential client ID like FS0001
    const { rows: last } = await pool.query(
      `SELECT client_id FROM clients ORDER BY client_id DESC LIMIT 1`
    );
    let clientId = 'FS0001';
    if (last[0]?.client_id) {
      const num = parseInt(last[0].client_id.replace('FS', '')) + 1;
      clientId = 'FS' + String(num).padStart(4, '0');
    }

    const id = uuid();
    const finalAmount = parseFloat(d.final_amount) || 0;
    const paidAmount = parseFloat(d.paid_amount) || 0;
    const balance = finalAmount - paidAmount;

    await pool.query(`
      INSERT INTO clients (
        id, client_id, name, mobile, email, gender, dob, address,
        trainer_id, trainer_name, joining_date, pt_start_date, pt_end_date,
        package_type, base_amount, discount, final_amount, paid_amount, balance_amount,
        payment_method, payment_date, weight, notes, status
      ) VALUES (
        $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24
      )`,
      [
        id, clientId, d.name, d.mobile || null, d.email?.toLowerCase() || null,
        d.gender || null, d.dob || null, d.address || null,
        d.trainer_id || null, d.trainer_name || null,
        d.joining_date || null, d.pt_start_date || null, d.pt_end_date || null,
        d.package_type || null, parseFloat(d.base_amount) || 0,
        parseFloat(d.discount) || 0, finalAmount, paidAmount, balance,
        d.payment_method || 'CASH', d.payment_date || null,
        parseFloat(d.weight) || null, d.notes || null, d.status || 'active'
      ]
    );

    const { rows } = await pool.query('SELECT * FROM clients WHERE id = $1', [id]);
    res.status(201).json({ message: 'Client created', client: rows[0] });
  } catch (err) {
    console.error('Create client error:', err.message);
    res.status(500).json({ error: 'Server error' });
  }
});

// ── PUT /api/clients/:id — update client ──
router.put('/:id', auth, async (req, res) => {
  const d = req.body;
  try {
    const { rows: existing } = await pool.query('SELECT * FROM clients WHERE id = $1', [req.params.id]);
    if (!existing[0]) return res.status(404).json({ error: 'Client not found' });

    // Trainers can only edit their own clients
    if (req.user.role === 'trainer' && existing[0].trainer_id !== req.user.trainer_id) {
      return res.status(403).json({ error: 'Access denied' });
    }

    const finalAmount = parseFloat(d.final_amount) ?? existing[0].final_amount;
    const paidAmount = parseFloat(d.paid_amount) ?? existing[0].paid_amount;

    await pool.query(`
      UPDATE clients SET
        name=$1, mobile=$2, email=$3, gender=$4, dob=$5, address=$6,
        trainer_id=$7, trainer_name=$8, pt_start_date=$9, pt_end_date=$10,
        package_type=$11, base_amount=$12, discount=$13,
        final_amount=$14, paid_amount=$15, balance_amount=$16,
        payment_method=$17, payment_date=$18, weight=$19, notes=$20,
        status=$21, updated_at=NOW()
      WHERE id=$22`,
      [
        d.name, d.mobile || null, d.email?.toLowerCase() || null,
        d.gender || null, d.dob || null, d.address || null,
        d.trainer_id || null, d.trainer_name || null,
        d.pt_start_date || null, d.pt_end_date || null,
        d.package_type || null, parseFloat(d.base_amount) || 0,
        parseFloat(d.discount) || 0, finalAmount, paidAmount,
        finalAmount - paidAmount, d.payment_method || 'CASH',
        d.payment_date || null, parseFloat(d.weight) || null,
        d.notes || null, d.status || 'active',
        req.params.id
      ]
    );

    const { rows } = await pool.query('SELECT * FROM clients WHERE id = $1', [req.params.id]);
    res.json({ message: 'Client updated', client: rows[0] });
  } catch (err) {
    console.error('Update client error:', err.message);
    res.status(500).json({ error: 'Server error' });
  }
});

// ── DELETE /api/clients/:id — admin only ──
router.delete('/:id', auth, adminOnly, async (req, res) => {
  try {
    const { rows } = await pool.query('DELETE FROM clients WHERE id = $1 RETURNING id', [req.params.id]);
    if (!rows[0]) return res.status(404).json({ error: 'Client not found' });
    res.json({ message: 'Client deleted' });
  } catch (err) {
    res.status(500).json({ error: 'Server error' });
  }
});

module.exports = router;
