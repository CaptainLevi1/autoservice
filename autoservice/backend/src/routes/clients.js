const express = require('express');
const { query } = require('../db');
const { authRequired, requireRole } = require('../middleware/auth');
const { str, phone, idParam, wrap, HttpError } = require('../validate');

const router = express.Router();
router.use(authRequired);

// GET /api/clients?search=
router.get('/', wrap(async (req, res) => {
  const search = (req.query.search || '').toString().trim();
  const params = [];
  let where = '';
  if (search) {
    params.push(`%${search}%`);
    where = `WHERE c.full_name ILIKE $1 OR c.phone ILIKE $1 OR COALESCE(c.email,'') ILIKE $1`;
  }
  const r = await query(
    `SELECT c.*,
            (SELECT COUNT(*) FROM cars car WHERE car.client_id = c.id)::int AS cars_count,
            (SELECT COUNT(*) FROM orders o WHERE o.client_id = c.id)::int AS orders_count
       FROM clients c
       ${where}
      ORDER BY c.id`,
    params
  );
  res.json(r.rows);
}));

router.get('/:id', wrap(async (req, res) => {
  const id = idParam(req.params.id);
  const r = await query('SELECT * FROM clients WHERE id = $1', [id]);
  if (!r.rowCount) throw new HttpError(404, 'Клиент не найден');
  const cars = await query('SELECT * FROM cars WHERE client_id = $1 ORDER BY id', [id]);
  res.json({ ...r.rows[0], cars: cars.rows });
}));

function readClientBody(body) {
  return {
    full_name: str(body.full_name, 'ФИО', { min: 3, max: 150 }),
    phone: phone(body.phone, 'Телефон'),
    email: str(body.email, 'Email', { required: false, max: 100 }),
    address: str(body.address, 'Адрес', { required: false, max: 200 }),
  };
}

router.post('/', requireRole('admin', 'manager'), wrap(async (req, res) => {
  const b = readClientBody(req.body || {});
  if (b.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(b.email)) {
    throw new HttpError(400, 'Некорректный формат email');
  }
  const r = await query(
    `INSERT INTO clients (full_name, phone, email, address)
     VALUES ($1, $2, $3, $4) RETURNING *`,
    [b.full_name, b.phone, b.email, b.address]
  );
  res.status(201).json(r.rows[0]);
}));

router.put('/:id', requireRole('admin', 'manager'), wrap(async (req, res) => {
  const id = idParam(req.params.id);
  const b = readClientBody(req.body || {});
  if (b.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(b.email)) {
    throw new HttpError(400, 'Некорректный формат email');
  }
  const r = await query(
    `UPDATE clients SET full_name = $1, phone = $2, email = $3, address = $4
      WHERE id = $5 RETURNING *`,
    [b.full_name, b.phone, b.email, b.address, id]
  );
  if (!r.rowCount) throw new HttpError(404, 'Клиент не найден');
  res.json(r.rows[0]);
}));

router.delete('/:id', requireRole('admin', 'manager'), wrap(async (req, res) => {
  const id = idParam(req.params.id);
  const orders = await query('SELECT COUNT(*)::int AS n FROM orders WHERE client_id = $1', [id]);
  if (orders.rows[0].n > 0) {
    throw new HttpError(409, `Нельзя удалить клиента: у него ${orders.rows[0].n} заказ(ов). Сначала удалите заказы.`);
  }
  const cars = await query('SELECT COUNT(*)::int AS n FROM cars WHERE client_id = $1', [id]);
  if (cars.rows[0].n > 0) {
    throw new HttpError(409, `Нельзя удалить клиента: за ним закреплено ${cars.rows[0].n} автомобил(ь/я). Сначала удалите их.`);
  }
  const r = await query('DELETE FROM clients WHERE id = $1 RETURNING id', [id]);
  if (!r.rowCount) throw new HttpError(404, 'Клиент не найден');
  res.json({ ok: true });
}));

module.exports = router;
