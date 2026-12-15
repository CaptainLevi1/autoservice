const express = require('express');
const { query } = require('../db');
const { authRequired, requireRole } = require('../middleware/auth');
const { str, num, idParam, wrap, HttpError } = require('../validate');

const router = express.Router();
router.use(authRequired);

// GET /api/parts?search=&low_stock=1&active_only=1
router.get('/', wrap(async (req, res) => {
  const search = (req.query.search || '').toString().trim();
  const params = [];
  const conds = [];
  if (search) {
    params.push(`%${search}%`);
    conds.push(`(p.article ILIKE $${params.length} OR p.name ILIKE $${params.length})`);
  }
  if (req.query.low_stock === '1') conds.push('p.stock_quantity <= p.min_stock');
  if (req.query.active_only === '1') conds.push('p.is_active = TRUE');
  const where = conds.length ? 'WHERE ' + conds.join(' AND ') : '';
  const r = await query(
    `SELECT p.*, (p.stock_quantity <= p.min_stock) AS is_low
       FROM parts p ${where} ORDER BY (p.stock_quantity <= p.min_stock) DESC, p.name`,
    params
  );
  res.json(r.rows);
}));

function readPartBody(body) {
  return {
    article: str(body.article, 'Артикул', { min: 2, max: 40 }).toUpperCase(),
    name: str(body.name, 'Наименование', { min: 2, max: 150 }),
    unit: str(body.unit, 'Единица измерения', { required: false, max: 20 }) || 'шт',
    price: num(body.price, 'Цена', { min: 0, max: 10000000 }),
    stock_quantity: num(body.stock_quantity, 'Остаток', { min: 0, max: 1000000, integer: true }),
    min_stock: num(body.min_stock, 'Минимальный остаток', { min: 0, max: 1000000, integer: true }),
    is_active: body.is_active === undefined ? true : Boolean(body.is_active),
  };
}

router.post('/', requireRole('admin', 'manager'), wrap(async (req, res) => {
  const b = readPartBody(req.body || {});
  const r = await query(
    `INSERT INTO parts (article, name, unit, price, stock_quantity, min_stock, is_active)
     VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
    [b.article, b.name, b.unit, b.price, b.stock_quantity, b.min_stock, b.is_active]
  );
  res.status(201).json(r.rows[0]);
}));

router.put('/:id', requireRole('admin', 'manager'), wrap(async (req, res) => {
  const id = idParam(req.params.id);
  const b = readPartBody(req.body || {});
  const r = await query(
    `UPDATE parts SET article=$1, name=$2, unit=$3, price=$4, stock_quantity=$5, min_stock=$6, is_active=$7
      WHERE id=$8 RETURNING *`,
    [b.article, b.name, b.unit, b.price, b.stock_quantity, b.min_stock, b.is_active, id]
  );
  if (!r.rowCount) throw new HttpError(404, 'Запчасть не найдена');
  res.json(r.rows[0]);
}));

// POST /api/parts/:id/refill — пополнение остатка (приход на склад)
router.post('/:id/refill', requireRole('admin', 'manager'), wrap(async (req, res) => {
  const id = idParam(req.params.id);
  const qty = num((req.body || {}).quantity, 'Количество', { min: 1, max: 100000, integer: true });
  const r = await query(
    `UPDATE parts SET stock_quantity = stock_quantity + $1 WHERE id = $2 RETURNING *`,
    [qty, id]
  );
  if (!r.rowCount) throw new HttpError(404, 'Запчасть не найдена');
  res.json(r.rows[0]);
}));

router.delete('/:id', requireRole('admin'), wrap(async (req, res) => {
  const id = idParam(req.params.id);
  const used = await query('SELECT COUNT(*)::int AS n FROM order_parts WHERE part_id = $1', [id]);
  if (used.rows[0].n > 0) {
    await query('UPDATE parts SET is_active = FALSE WHERE id = $1', [id]);
    return res.json({ ok: true, soft: true, message: 'Запчасть перенесена в архив (используется в заказах)' });
  }
  const r = await query('DELETE FROM parts WHERE id = $1 RETURNING id', [id]);
  if (!r.rowCount) throw new HttpError(404, 'Запчасть не найдена');
  return res.json({ ok: true });
}));

module.exports = router;
