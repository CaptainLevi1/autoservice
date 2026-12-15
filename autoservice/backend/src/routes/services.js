const express = require('express');
const { query } = require('../db');
const { authRequired, requireRole } = require('../middleware/auth');
const { str, num, idParam, wrap, HttpError } = require('../validate');

const router = express.Router();
router.use(authRequired);

// GET /api/services?search=&active_only=1&max_price=
router.get('/', wrap(async (req, res) => {
  const search = (req.query.search || '').toString().trim();
  const params = [];
  const conds = [];
  if (search) {
    params.push(`%${search}%`);
    conds.push(`(s.name ILIKE $${params.length} OR COALESCE(s.description,'') ILIKE $${params.length})`);
  }
  if (req.query.active_only === '1') conds.push('s.is_active = TRUE');
  if (req.query.max_price) {
    params.push(num(req.query.max_price, 'max_price', { min: 0 }));
    conds.push(`s.price <= $${params.length}`);
  }
  const where = conds.length ? 'WHERE ' + conds.join(' AND ') : '';
  const r = await query(`SELECT s.* FROM services s ${where} ORDER BY s.name`, params);
  res.json(r.rows);
}));

function readServiceBody(body) {
  return {
    name: str(body.name, 'Название услуги', { min: 2, max: 150 }),
    description: str(body.description, 'Описание', { required: false, max: 2000 }),
    price: num(body.price, 'Стоимость', { min: 0, max: 10000000 }),
    duration_min: num(body.duration_min, 'Длительность (мин)', { min: 5, max: 10000, integer: true }),
    is_active: body.is_active === undefined ? true : Boolean(body.is_active),
  };
}

router.post('/', requireRole('admin', 'manager'), wrap(async (req, res) => {
  const b = readServiceBody(req.body || {});
  const r = await query(
    `INSERT INTO services (name, description, price, duration_min, is_active)
     VALUES ($1,$2,$3,$4,$5) RETURNING *`,
    [b.name, b.description, b.price, b.duration_min, b.is_active]
  );
  res.status(201).json(r.rows[0]);
}));

router.put('/:id', requireRole('admin', 'manager'), wrap(async (req, res) => {
  const id = idParam(req.params.id);
  const b = readServiceBody(req.body || {});
  const r = await query(
    `UPDATE services SET name=$1, description=$2, price=$3, duration_min=$4, is_active=$5
      WHERE id=$6 RETURNING *`,
    [b.name, b.description, b.price, b.duration_min, b.is_active, id]
  );
  if (!r.rowCount) throw new HttpError(404, 'Услуга не найдена');
  res.json(r.rows[0]);
}));

router.delete('/:id', requireRole('admin'), wrap(async (req, res) => {
  const id = idParam(req.params.id);
  const used = await query('SELECT COUNT(*)::int AS n FROM order_services WHERE service_id = $1', [id]);
  if (used.rows[0].n > 0) {
    await query('UPDATE services SET is_active = FALSE WHERE id = $1', [id]);
    return res.json({ ok: true, soft: true, message: 'Услуга перенесена в архив (используется в заказах)' });
  }
  const r = await query('DELETE FROM services WHERE id = $1 RETURNING id', [id]);
  if (!r.rowCount) throw new HttpError(404, 'Услуга не найдена');
  return res.json({ ok: true });
}));

module.exports = router;
