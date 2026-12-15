const express = require('express');
const { query } = require('../db');
const { authRequired } = require('../middleware/auth');
const { wrap } = require('../validate');

const router = express.Router();
router.use(authRequired);

// GET /api/dashboard/summary — сводка для главной страницы + уведомления о низком остатке
router.get('/summary', wrap(async (req, res) => {
  const [clients, cars, orders, activeOrders, revenue, lowStock, byStatus] = await Promise.all([
    query('SELECT COUNT(*)::int AS n FROM clients'),
    query('SELECT COUNT(*)::int AS n FROM cars'),
    query('SELECT COUNT(*)::int AS n FROM orders'),
    query(`SELECT COUNT(*)::int AS n FROM orders WHERE status IN ('new','in_progress')`),
    query(`SELECT COALESCE(SUM(total_price), 0)::float AS s FROM orders WHERE status = 'done'`),
    query(`SELECT id, article, name, stock_quantity, min_stock, unit
             FROM parts WHERE is_active AND stock_quantity <= min_stock
            ORDER BY (stock_quantity - min_stock), name`),
    query(`SELECT status, COUNT(*)::int AS n, COALESCE(SUM(total_price),0)::float AS total
             FROM orders GROUP BY status`),
  ]);
  res.json({
    clients_count: clients.rows[0].n,
    cars_count: cars.rows[0].n,
    orders_count: orders.rows[0].n,
    active_orders_count: activeOrders.rows[0].n,
    done_revenue: revenue.rows[0].s,
    low_stock: lowStock.rows,
    by_status: byStatus.rows,
  });
}));

module.exports = router;
