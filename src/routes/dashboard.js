// ════════════════════════════════════════════
//  src/routes/dashboard.js
//  Returns aggregated stats for the dashboard.
//  Admins see global stats; trainers see own stats.
// ════════════════════════════════════════════
const router = require('express').Router();
const pool = require('../db/pool');
const { auth } = require('../middleware/auth');

router.get('/summary', auth, async (req, res) => {
  // If trainer role, scope to their own data
  const trainerId = req.user.role === 'trainer' ? req.user.trainer_id : null;
  const trainerFilter = trainerId ? `AND trainer_id = '${trainerId}'` : '';
  const trainerFilterPlain = trainerId ? `WHERE trainer_id = '${trainerId}'` : '';

  try {
    const [clients, revenue, expiring, dues, recentPayments, monthlyRevenue] = await Promise.all([
      // Client counts by status
      pool.query(`
        SELECT
          COUNT(*) FILTER (WHERE status = 'active')  AS active,
          COUNT(*) FILTER (WHERE status = 'expired') AS expired,
          COUNT(*)                                    AS total
        FROM clients WHERE 1=1 ${trainerFilter}
      `),

      // Revenue stats
      pool.query(`
        SELECT
          COALESCE(SUM(amount) FILTER (WHERE date >= DATE_TRUNC('month', NOW())), 0) AS month,
          COALESCE(SUM(amount) FILTER (WHERE date >= DATE_TRUNC('year', NOW())), 0)  AS year,
          COALESCE(SUM(amount), 0)                                                    AS total
        FROM payments WHERE 1=1 ${trainerFilter}
      `),

      // Memberships expiring in next 7 days
      pool.query(`
        SELECT COUNT(*) AS count FROM clients
        WHERE status = 'active'
          AND pt_end_date BETWEEN CURRENT_DATE AND CURRENT_DATE + INTERVAL '7 days'
          ${trainerFilter}
      `),

      // Total outstanding dues
      pool.query(`
        SELECT COALESCE(SUM(balance_amount), 0) AS total_dues
        FROM clients WHERE balance_amount > 0 ${trainerFilter}
      `),

      // Last 5 payments
      pool.query(`
        SELECT p.*, c.name AS client_name
        FROM payments p
        LEFT JOIN clients c ON c.id = p.client_id
        WHERE 1=1 ${trainerFilter.replace('trainer_id', 'p.trainer_id')}
        ORDER BY p.date DESC, p.created_at DESC
        LIMIT 5
      `),

      // Monthly revenue for chart (last 6 months)
      pool.query(`
        SELECT
          TO_CHAR(DATE_TRUNC('month', date::date), 'Mon YYYY') AS month,
          COALESCE(SUM(amount), 0) AS revenue
        FROM payments
        WHERE date >= NOW() - INTERVAL '6 months' ${trainerFilter}
        GROUP BY DATE_TRUNC('month', date::date)
        ORDER BY DATE_TRUNC('month', date::date)
      `)
    ]);

    res.json({
      clients: clients.rows[0],
      revenue: revenue.rows[0],
      expiring_soon: parseInt(expiring.rows[0].count),
      total_dues: parseFloat(dues.rows[0].total_dues),
      recent_payments: recentPayments.rows,
      monthly_chart: monthlyRevenue.rows
    });
  } catch (err) {
    console.error('Dashboard error:', err.message);
    res.status(500).json({ error: 'Server error' });
  }
});

module.exports = router;
