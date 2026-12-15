require('dotenv').config();
const path = require('path');
const express = require('express');

const authRoutes = require('./routes/auth');
const clientRoutes = require('./routes/clients');
const carRoutes = require('./routes/cars');
const masterRoutes = require('./routes/masters');
const serviceRoutes = require('./routes/services');
const partRoutes = require('./routes/parts');
const orderRoutes = require('./routes/orders');
const dashboardRoutes = require('./routes/dashboard');

const app = express();
app.use(express.json({ limit: '1mb' }));

// CORS: сайт может открываться в sandbox-iframe (превью, встраивание) с «пустым» origin,
// поэтому разрешаем запросы с любых origin (мы не используем cookie — только Bearer-токен)
app.use((req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  return next();
});

// Логирование запросов (кратко)
app.use((req, res, next) => {
  const t0 = Date.now();
  res.on('finish', () => {
    if (req.path.startsWith('/api')) {
      console.log(`${req.method} ${req.originalUrl} -> ${res.statusCode} (${Date.now() - t0} мс)`);
    }
  });
  next();
});

app.get('/api/health', (req, res) => res.json({ ok: true, service: 'autoservice-api' }));

app.use('/api/auth', authRoutes);
app.use('/api/clients', clientRoutes);
app.use('/api/cars', carRoutes);
app.use('/api/masters', masterRoutes);
app.use('/api/services', serviceRoutes);
app.use('/api/parts', partRoutes);
app.use('/api/orders', orderRoutes);
app.use('/api/dashboard', dashboardRoutes);

// Раздача фронтенда
const FRONTEND_DIR = path.join(__dirname, '..', '..', 'frontend');
app.use(express.static(FRONTEND_DIR));
app.get(/^(?!\/api).*/, (req, res) => {
  res.sendFile(path.join(FRONTEND_DIR, 'index.html'));
});

// Обработчик ошибок
app.use((err, req, res, next) => {
  // Ошибки валидации и бизнес-логики (HttpError)
  if (err && err.status && err.status < 500) {
    return res.status(err.status).json({ error: err.message });
  }
  console.error('Ошибка сервера:', err);
  // Нарушения ограничений PostgreSQL
  if (err.code === '23505') {
    return res.status(409).json({ error: 'Запись с такими уникальными данными уже существует' });
  }
  if (err.code === '23503') {
    return res.status(409).json({ error: 'Невозможно выполнить операцию: запись связана с другими данными' });
  }
  if (err.code === '23514') {
    return res.status(400).json({ error: 'Данные не прошли проверку ограничений: ' + (err.detail || err.message) });
  }
  if (err.code === '22P02') {
    return res.status(400).json({ error: 'Некорректный формат переданных данных' });
  }
  return res.status(500).json({ error: 'Внутренняя ошибка сервера' });
});

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';
app.listen(PORT, HOST, () => {
  console.log(`Автосервис API запущен: http://${HOST}:${PORT}`);
});
