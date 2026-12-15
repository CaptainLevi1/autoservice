const express = require('express');
const { query } = require('../db');
const { authRequired, requireRole } = require('../middleware/auth');
const { str, date, phone, idParam, wrap, HttpError } = require('../validate');

const router = express.Router();
router.use(authRequired);

// GET /api/masters?search=&active_only=1
router.get('/', wrap(async (req, res) => {
  const search = (req.query.search || '').toString().trim();
  const params = [];
  const conds = [];
  if (search) {
    params.push(`%${search}%`);
    conds.push(`(m.full_name ILIKE $${params.length} OR m.specialization ILIKE $${params.length} OR COALESCE(m.phone,'') ILIKE $${params.length})`);
  }
  if (req.query.active_only === '1') conds.push('m.is_active = TRUE');
  const where = conds.length ? 'WHERE ' + conds.join(' AND ') : '';
  const r = await query(
    `SELECT m.*, (SELECT COUNT(*) FROM orders o WHERE o.master_id = m.id)::int AS orders_count
       FROM masters m ${where} ORDER BY m.full_name`,
    params
  );
  res.json(r.rows);
}));

function readMasterBody(body) {
  return {
    full_name: str(body.full_name, 'ФИО мастера', { min: 3, max: 150 }),
    specialization: str(body.specialization, 'Специализация', { min: 2, max: 120 }),
    phone: phone(body.phone, 'Телефон', { required: false }),
    hire_date: date(body.hire_date, 'Дата приёма'),
    is_active: body.is_active === undefined ? true : Boolean(body.is_active),
  };
}

router.post('/', requireRole('admin', 'manager'), wrap(async (req, res) => {
  const b = readMasterBody(req.body || {});
  const r = await query(
    `INSERT INTO masters (full_name, specialization, phone, hire_date, is_active)
     VALUES ($1,$2,$3,COALESCE($4::date, CURRENT_DATE),$5) RETURNING *`,
    [b.full_name, b.specialization, b.phone, b.hire_date, b.is_active]
  );
  res.status(201).json(r.rows[0]);
}));

router.put('/:id', requireRole('admin', 'manager'), wrap(async (req, res) => {
  const id = idParam(req.params.id);
  const b = readMasterBody(req.body || {});
  const r = await query(
    `UPDATE masters SET full_name=$1, specialization=$2, phone=$3,
            hire_date=COALESCE($4::date, hire_date), is_active=$5
      WHERE id=$6 RETURNING *`,
    [b.full_name, b.specialization, b.phone, b.hire_date, b.is_active, id]
  );
  if (!r.rowCount) throw new HttpError(404, 'Мастер не найден');
  res.json(r.rows[0]);
}));

router.delete('/:id', requireRole('admin'), wrap(async (req, res) => {
  const id = idParam(req.params.id);
  const orders = await query('SELECT COUNT(*)::int AS n FROM orders WHERE master_id = $1', [id]);
  if (orders.rows[0].n > 0) {
    // Мягкое удаление — деактивация, чтобы не потерять историю заказов
    await query('UPDATE masters SET is_active = FALSE WHERE id = $1', [id]);
    return res.json({ ok: true, soft: true, message: 'Мастер деактивирован (по нему есть заказы)' });
  }
  const r = await query('DELETE FROM masters WHERE id = $1 RETURNING id', [id]);
  if (!r.rowCount) throw new HttpError(404, 'Мастер не найден');
  return res.json({ ok: true });
}));

module.exports = router;
