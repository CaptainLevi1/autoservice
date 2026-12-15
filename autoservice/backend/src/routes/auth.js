const express = require('express');
const bcrypt = require('bcryptjs');
const { query } = require('../db');
const { signToken, authRequired } = require('../middleware/auth');

const router = express.Router();

// POST /api/auth/login — вход в систему
router.post('/login', async (req, res, next) => {
  try {
    const { login, password } = req.body || {};
    if (!login || !password) {
      return res.status(400).json({ error: 'Укажите логин и пароль' });
    }
    const r = await query(
      `SELECT u.id, u.login, u.password_hash, u.full_name, u.is_active, r.code AS role_code, r.name AS role_name
         FROM users u JOIN roles r ON r.id = u.role_id
        WHERE lower(u.login) = lower($1)`,
      [String(login).trim()]
    );
    const user = r.rows[0];
    if (!user) return res.status(401).json({ error: 'Неверный логин или пароль' });
    if (!user.is_active) return res.status(403).json({ error: 'Учётная запись деактивирована' });
    const ok = await bcrypt.compare(String(password), user.password_hash);
    if (!ok) return res.status(401).json({ error: 'Неверный логин или пароль' });

    const token = signToken(user);
    return res.json({
      token,
      user: { id: user.id, login: user.login, full_name: user.full_name, role: user.role_code, role_name: user.role_name },
    });
  } catch (e) {
    return next(e);
  }
});

// POST /api/auth/register — регистрация (роль по умолчанию: master, может менять только admin)
router.post('/register', async (req, res, next) => {
  try {
    const { login, password, full_name, role } = req.body || {};
    if (!login || !password || !full_name) {
      return res.status(400).json({ error: 'Заполните логин, пароль и ФИО' });
    }
    if (String(login).trim().length < 3) {
      return res.status(400).json({ error: 'Логин должен быть не короче 3 символов' });
    }
    if (String(password).length < 6) {
      return res.status(400).json({ error: 'Пароль должен быть не короче 6 символов' });
    }
    const exists = await query('SELECT 1 FROM users WHERE lower(login) = lower($1)', [String(login).trim()]);
    if (exists.rowCount) return res.status(409).json({ error: 'Пользователь с таким логином уже существует' });

    const roleCode = role === 'manager' ? 'manager' : 'mechanic';
    const roleRow = await query('SELECT id, code, name FROM roles WHERE code = $1', [roleCode]);
    const hash = await bcrypt.hash(String(password), 10);
    const inserted = await query(
      `INSERT INTO users (login, password_hash, full_name, role_id)
       VALUES ($1, $2, $3, $4)
       RETURNING id, login, full_name, is_active`,
      [String(login).trim(), hash, String(full_name).trim(), roleRow.rows[0].id]
    );
    return res.status(201).json({ ...inserted.rows[0], role: roleCode, role_name: roleRow.rows[0].name });
  } catch (e) {
    return next(e);
  }
});

// GET /api/auth/me — текущий пользователь
router.get('/me', authRequired, async (req, res, next) => {
  try {
    const r = await query(
      `SELECT u.id, u.login, u.full_name, u.is_active, r.code AS role, r.name AS role_name
         FROM users u JOIN roles r ON r.id = u.role_id WHERE u.id = $1`,
      [req.user.id]
    );
    if (!r.rowCount) return res.status(404).json({ error: 'Пользователь не найден' });
    return res.json(r.rows[0]);
  } catch (e) {
    return next(e);
  }
});

module.exports = router;
