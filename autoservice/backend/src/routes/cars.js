const express = require('express');
const { query } = require('../db');
const { authRequired, requireRole } = require('../middleware/auth');
const { str, num, idParam, wrap, HttpError } = require('../validate');

const router = express.Router();
router.use(authRequired);

// GET /api/cars?search=&client_id=
router.get('/', wrap(async (req, res) => {
  const search = (req.query.search || '').toString().trim();
  const params = [];
  const conds = [];
  if (search) {
    params.push(`%${search}%`);
    conds.push(`(car.brand ILIKE $${params.length} OR car.model ILIKE $${params.length}
                 OR car.license_plate ILIKE $${params.length} OR COALESCE(car.vin,'') ILIKE $${params.length}
                 OR cl.full_name ILIKE $${params.length})`);
  }
  if (req.query.client_id) {
    params.push(idParam(req.query.client_id, 'client_id'));
    conds.push(`car.client_id = $${params.length}`);
  }
  const where = conds.length ? 'WHERE ' + conds.join(' AND ') : '';
  const r = await query(
    `SELECT car.*, cl.full_name AS client_name, cl.phone AS client_phone
       FROM cars car JOIN clients cl ON cl.id = car.client_id
       ${where}
      ORDER BY car.id`,
    params
  );
  res.json(r.rows);
}));

function readCarBody(body) {
  return {
    client_id: num(body.client_id, 'Клиент', { min: 1, integer: true }),
    brand: str(body.brand, 'Марка', { min: 1, max: 60 }),
    model: str(body.model, 'Модель', { min: 1, max: 60 }),
    year: num(body.year, 'Год выпуска', { min: 1950, max: 2030, integer: true }),
    license_plate: str(body.license_plate, 'Госномер', { min: 4, max: 12 }).toUpperCase(),
    vin: str(body.vin, 'VIN', { required: false, max: 17 }),
    mileage: num(body.mileage, 'Пробег (км)', { required: false, min: 0, max: 5000000, integer: true }),
  };
}

router.post('/', requireRole('admin', 'manager'), wrap(async (req, res) => {
  const b = readCarBody(req.body || {});
  if (b.vin && !/^[A-HJ-NPR-Z0-9]{17}$/i.test(b.vin)) {
    throw new HttpError(400, 'VIN должен состоять из 17 латинских букв и цифр (без I, O, Q)');
  }
  const r = await query(
    `INSERT INTO cars (client_id, brand, model, year, license_plate, vin, mileage)
     VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
    [b.client_id, b.brand, b.model, b.year, b.license_plate, b.vin ? b.vin.toUpperCase() : null, b.mileage]
  );
  res.status(201).json(r.rows[0]);
}));

router.put('/:id', requireRole('admin', 'manager'), wrap(async (req, res) => {
  const id = idParam(req.params.id);
  const b = readCarBody(req.body || {});
  if (b.vin && !/^[A-HJ-NPR-Z0-9]{17}$/i.test(b.vin)) {
    throw new HttpError(400, 'VIN должен состоять из 17 латинских букв и цифр (без I, O, Q)');
  }
  const r = await query(
    `UPDATE cars SET client_id=$1, brand=$2, model=$3, year=$4, license_plate=$5, vin=$6, mileage=$7
      WHERE id=$8 RETURNING *`,
    [b.client_id, b.brand, b.model, b.year, b.license_plate, b.vin ? b.vin.toUpperCase() : null, b.mileage, id]
  );
  if (!r.rowCount) throw new HttpError(404, 'Автомобиль не найден');
  res.json(r.rows[0]);
}));

router.delete('/:id', requireRole('admin', 'manager'), wrap(async (req, res) => {
  const id = idParam(req.params.id);
  const orders = await query('SELECT COUNT(*)::int AS n FROM orders WHERE car_id = $1', [id]);
  if (orders.rows[0].n > 0) {
    throw new HttpError(409, `Нельзя удалить автомобиль: по нему есть ${orders.rows[0].n} заказ(ов).`);
  }
  const r = await query('DELETE FROM cars WHERE id = $1 RETURNING id', [id]);
  if (!r.rowCount) throw new HttpError(404, 'Автомобиль не найден');
  res.json({ ok: true });
}));

module.exports = router;
