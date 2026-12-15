const express = require('express');
const { query, withTransaction } = require('../db');
const { authRequired, requireRole } = require('../middleware/auth');
const { str, num, date, idParam, wrap, HttpError } = require('../validate');

const router = express.Router();
router.use(authRequired);

const STATUS_LABELS = {
  new: 'Новый',
  in_progress: 'В работе',
  done: 'Выполнен',
  cancelled: 'Отменён',
};

// Список заказов с фильтрацией по клиенту, госномеру, дате, статусу, мастеру
// GET /api/orders?search=&status=&date_from=&date_to=&master_id=&client_id=
router.get('/', wrap(async (req, res) => {
  const params = [];
  const conds = [];
  const search = (req.query.search || '').toString().trim();
  if (search) {
    params.push(`%${search}%`);
    const i = params.length;
    conds.push(`(o.order_number ILIKE $${i} OR cl.full_name ILIKE $${i} OR cl.phone ILIKE $${i}
                 OR car.license_plate ILIKE $${i} OR car.brand ILIKE $${i} OR car.model ILIKE $${i})`);
  }
  if (req.query.status) {
    if (!STATUS_LABELS[req.query.status]) throw new HttpError(400, 'Неизвестный статус заказа');
    params.push(req.query.status);
    conds.push(`o.status = $${params.length}`);
  }
  if (req.query.date_from) {
    params.push(date(req.query.date_from, 'Дата «с»'));
    conds.push(`o.created_at::date >= $${params.length}`);
  }
  if (req.query.date_to) {
    params.push(date(req.query.date_to, 'Дата «по»'));
    conds.push(`o.created_at::date <= $${params.length}`);
  }
  if (req.query.master_id) {
    params.push(idParam(req.query.master_id, 'master_id'));
    conds.push(`o.master_id = $${params.length}`);
  }
  if (req.query.client_id) {
    params.push(idParam(req.query.client_id, 'client_id'));
    conds.push(`o.client_id = $${params.length}`);
  }
  const where = conds.length ? 'WHERE ' + conds.join(' AND ') : '';
  const r = await query(
    `SELECT o.id, o.order_number, o.status, o.problem, o.created_at, o.planned_at, o.completed_at,
            o.total_price, o.client_id, o.car_id, o.master_id,
            cl.full_name AS client_name, cl.phone AS client_phone,
            car.brand || ' ' || car.model AS car_name, car.license_plate, car.year AS car_year,
            m.full_name AS master_name
       FROM orders o
       JOIN clients cl ON cl.id = o.client_id
       JOIN cars car   ON car.id = o.car_id
       LEFT JOIN masters m ON m.id = o.master_id
       ${where}
      ORDER BY o.created_at DESC, o.id DESC`,
    params
  );
  res.json(r.rows.map((row) => ({ ...row, status_label: STATUS_LABELS[row.status] })));
}));

// Один заказ с составом
router.get('/:id', wrap(async (req, res) => {
  const id = idParam(req.params.id);
  const o = await query(
    `SELECT o.*, cl.full_name AS client_name, cl.phone AS client_phone, cl.email AS client_email,
            car.brand || ' ' || car.model AS car_name, car.license_plate, car.year AS car_year, car.vin,
            m.full_name AS master_name
       FROM orders o
       JOIN clients cl ON cl.id = o.client_id
       JOIN cars car   ON car.id = o.car_id
       LEFT JOIN masters m ON m.id = o.master_id
      WHERE o.id = $1`,
    [id]
  );
  if (!o.rowCount) throw new HttpError(404, 'Заказ не найден');
  const services = await query(
    `SELECT os.id, os.service_id, s.name, os.quantity, os.price_at, (os.quantity * os.price_at) AS sum
       FROM order_services os JOIN services s ON s.id = os.service_id
      WHERE os.order_id = $1 ORDER BY os.id`,
    [id]
  );
  const parts = await query(
    `SELECT op.id, op.part_id, p.article, p.name, p.unit, op.quantity, op.price_at, (op.quantity * op.price_at) AS sum
       FROM order_parts op JOIN parts p ON p.id = op.part_id
      WHERE op.order_id = $1 ORDER BY op.id`,
    [id]
  );
  res.json({
    ...o.rows[0],
    status_label: STATUS_LABELS[o.rows[0].status],
    services: services.rows,
    parts: parts.rows,
  });
}));

// Генерация номера заказа вида ЗН-2026-0007
async function nextOrderNumber(client) {
  const year = new Date().getFullYear();
  const r = await client.query(
    `SELECT COALESCE(MAX(CAST(SPLIT_PART(order_number, '-', 3) AS INTEGER)), 0) AS mx
       FROM orders WHERE order_number LIKE $1`,
    [`ЗН-${year}-%`]
  );
  const nxt = String(r.rows[0].mx + 1).padStart(4, '0');
  return `ЗН-${year}-${nxt}`;
}

// Проверка состава заказа: услуги и запчасти
function readItems(body) {
  const services = Array.isArray(body.services) ? body.services : [];
  const parts = Array.isArray(body.parts) ? body.parts : [];
  return {
    services: services.map((s, i) => ({
      service_id: num(s.service_id, `Услуга №${i + 1}`, { min: 1, integer: true }),
      quantity: num(s.quantity ?? 1, `Количество услуги №${i + 1}`, { min: 1, max: 1000, integer: true }),
    })),
    parts: parts.map((p, i) => ({
      part_id: num(p.part_id, `Запчасть №${i + 1}`, { min: 1, integer: true }),
      quantity: num(p.quantity ?? 1, `Количество запчасти №${i + 1}`, { min: 1, max: 1000, integer: true }),
    })),
  };
}

// Вставка услуг в заказ (цены фиксируются из справочника)
async function insertServices(client, orderId, services) {
  for (const s of services) {
    const sv = await client.query('SELECT id, name, price FROM services WHERE id = $1', [s.service_id]);
    if (!sv.rowCount) throw new HttpError(400, `Услуга с id=${s.service_id} не найдена`);
    await client.query(
      `INSERT INTO order_services (order_id, service_id, quantity, price_at)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (order_id, service_id) DO UPDATE SET quantity = EXCLUDED.quantity`,
      [orderId, s.service_id, s.quantity, sv.rows[0].price]
    );
  }
}

// Вставка запчастей в заказ с проверкой остатка (остаток списывает триггер)
async function insertParts(client, orderId, parts) {
  const need = new Map();
  for (const p of parts) need.set(p.part_id, (need.get(p.part_id) || 0) + p.quantity);
  for (const [partId, qty] of need.entries()) {
    const pr = await client.query('SELECT id, name, price, stock_quantity FROM parts WHERE id = $1 FOR UPDATE', [partId]);
    if (!pr.rowCount) throw new HttpError(400, `Запчасть с id=${partId} не найдена`);
    const part = pr.rows[0];
    if (part.stock_quantity < qty) {
      throw new HttpError(400, `Недостаточно запчасти «${part.name}» на складе: требуется ${qty}, в наличии ${part.stock_quantity}`);
    }
    await client.query(
      `INSERT INTO order_parts (order_id, part_id, quantity, price_at)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (order_id, part_id) DO UPDATE SET quantity = EXCLUDED.quantity`,
      [orderId, partId, qty, part.price]
    );
  }
}

// Создание заказа
router.post('/', requireRole('admin', 'manager'), wrap(async (req, res) => {
  const body = req.body || {};
  const clientId = num(body.client_id, 'Клиент', { min: 1, integer: true });
  const carId = num(body.car_id, 'Автомобиль', { min: 1, integer: true });
  const masterId = body.master_id ? num(body.master_id, 'Мастер', { min: 1, integer: true }) : null;
  const problem = str(body.problem, 'Описание неисправности', { required: false, max: 2000 });
  const plannedAt = date(body.planned_at, 'Планируемая дата');
  const status = body.status && STATUS_LABELS[body.status] ? body.status : 'new';
  const items = readItems(body);

  const created = await withTransaction(async (client) => {
    const car = await client.query('SELECT id FROM cars WHERE id = $1 AND client_id = $2', [carId, clientId]);
    if (!car.rowCount) throw new HttpError(400, 'Выбранный автомобиль не принадлежит указанному клиенту');
    const orderNumber = await nextOrderNumber(client);
    const ins = await client.query(
      `INSERT INTO orders (order_number, client_id, car_id, master_id, status, problem, planned_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
      [orderNumber, clientId, carId, masterId, status, problem, plannedAt]
    );
    const orderId = ins.rows[0].id;
    await insertServices(client, orderId, items.services);
    await insertParts(client, orderId, items.parts);
    const total = await client.query('SELECT total_price FROM orders WHERE id = $1', [orderId]);
    return { id: orderId, order_number: orderNumber, total_price: total.rows[0].total_price };
  });
  res.status(201).json(created);
}));

// Обновление «шапки» заказа: мастер, статус, описание, дата
router.put('/:id', requireRole('admin', 'manager', 'mechanic'), wrap(async (req, res) => {
  const id = idParam(req.params.id);
  const body = req.body || {};
  const current = await query('SELECT * FROM orders WHERE id = $1', [id]);
  if (!current.rowCount) throw new HttpError(404, 'Заказ не найден');
  const cur = current.rows[0];

  const status = body.status === undefined ? cur.status : body.status;
  if (!STATUS_LABELS[status]) throw new HttpError(400, 'Неизвестный статус заказа');

  // Мастер может менять только статус своих заказов
  if (req.user.role === 'mechanic' && cur.master_id !== req.user.id) {
    throw new HttpError(403, 'Мастер может изменять только назначенные на него заказы');
  }
  const masterId = body.master_id === undefined
    ? cur.master_id
    : (body.master_id ? num(body.master_id, 'Мастер', { min: 1, integer: true }) : null);
  const problem = body.problem === undefined
    ? cur.problem
    : str(body.problem, 'Описание неисправности', { required: false, max: 2000 });
  const plannedAt = body.planned_at === undefined ? cur.planned_at : date(body.planned_at, 'Планируемая дата');

  let completedAt = cur.completed_at;
  if (status === 'done' && !completedAt) completedAt = new Date();
  if (status !== 'done') completedAt = null;

  const r = await query(
    `UPDATE orders SET status=$1, master_id=$2, problem=$3, planned_at=$4, completed_at=$5
      WHERE id=$6 RETURNING *`,
    [status, masterId, problem, plannedAt, completedAt, id]
  );
  res.json({ ...r.rows[0], status_label: STATUS_LABELS[r.rows[0].status] });
}));

// Замена перечня услуг заказа (только admin/manager, пока заказ не выполнен)
router.put('/:id/services', requireRole('admin', 'manager'), wrap(async (req, res) => {
  const id = idParam(req.params.id);
  const cur = await query('SELECT status FROM orders WHERE id = $1', [id]);
  if (!cur.rowCount) throw new HttpError(404, 'Заказ не найден');
  if (cur.rows[0].status === 'done' || cur.rows[0].status === 'cancelled') {
    throw new HttpError(400, 'Нельзя изменять состав выполненного или отменённого заказа');
  }
  const items = readItems(req.body || {});
  await withTransaction(async (client) => {
    await client.query('DELETE FROM order_services WHERE order_id = $1', [id]);
    await insertServices(client, id, items.services);
  });
  res.json({ ok: true });
}));

// Замена перечня запчастей заказа: возврат старых остатков + списание новых
router.put('/:id/parts', requireRole('admin', 'manager'), wrap(async (req, res) => {
  const id = idParam(req.params.id);
  const cur = await query('SELECT status FROM orders WHERE id = $1', [id]);
  if (!cur.rowCount) throw new HttpError(404, 'Заказ не найден');
  if (cur.rows[0].status === 'done' || cur.rows[0].status === 'cancelled') {
    throw new HttpError(400, 'Нельзя изменять состав выполненного или отменённого заказа');
  }
  const items = readItems(req.body || {});
  await withTransaction(async (client) => {
    await client.query('DELETE FROM order_parts WHERE order_id = $1', [id]); // триггер вернёт остатки
    await insertParts(client, id, items.parts);                             // триггер спишет новые
  });
  res.json({ ok: true });
}));

// Удаление заказа (триггер вернёт запчасти на склад)
router.delete('/:id', requireRole('admin'), wrap(async (req, res) => {
  const id = idParam(req.params.id);
  const r = await query('DELETE FROM orders WHERE id = $1 RETURNING id', [id]);
  if (!r.rowCount) throw new HttpError(404, 'Заказ не найден');
  res.json({ ok: true });
}));

module.exports = router;
