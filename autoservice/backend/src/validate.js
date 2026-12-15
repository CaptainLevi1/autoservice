// Небольшие помощники валидации входных данных
class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function str(value, field, { min = 1, max = 200, required = true } = {}) {
  const v = value === undefined || value === null ? '' : String(value).trim();
  if (!v) {
    if (required) throw new HttpError(400, `Поле «${field}» обязательно для заполнения`);
    return null;
  }
  if (v.length < min) throw new HttpError(400, `Поле «${field}» должно быть не короче ${min} символов`);
  if (v.length > max) throw new HttpError(400, `Поле «${field}» должно быть не длиннее ${max} символов`);
  return v;
}

function num(value, field, { min = -Infinity, max = Infinity, required = true, integer = false } = {}) {
  if (value === undefined || value === null || value === '') {
    if (required) throw new HttpError(400, `Поле «${field}» обязательно для заполнения`);
    return null;
  }
  const n = Number(String(value).replace(',', '.'));
  if (!Number.isFinite(n)) throw new HttpError(400, `Поле «${field}» должно быть числом`);
  if (integer && !Number.isInteger(n)) throw new HttpError(400, `Поле «${field}» должно быть целым числом`);
  if (n < min) throw new HttpError(400, `Поле «${field}» не может быть меньше ${min}`);
  if (n > max) throw new HttpError(400, `Поле «${field}» не может быть больше ${max}`);
  return n;
}

function date(value, field, { required = false } = {}) {
  const v = value === undefined || value === null ? '' : String(value).trim();
  if (!v) {
    if (required) throw new HttpError(400, `Поле «${field}» обязательно для заполнения`);
    return null;
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || Number.isNaN(Date.parse(v))) {
    throw new HttpError(400, `Поле «${field}» должно быть датой в формате ГГГГ-ММ-ДД`);
  }
  return v;
}

function phone(value, field, { required = true } = {}) {
  const v = value === undefined || value === null ? '' : String(value).trim();
  if (!v) {
    if (required) throw new HttpError(400, `Поле «${field}» обязательно для заполнения`);
    return null;
  }
  if (!/^\+?[0-9\s\-()]{7,20}$/.test(v)) {
    throw new HttpError(400, `Поле «${field}» должно содержать корректный номер телефона`);
  }
  return v;
}

function idParam(value, field = 'id') {
  const n = Number(value);
  if (!Number.isInteger(n) || n <= 0) throw new HttpError(400, `Некорректный идентификатор (${field})`);
  return n;
}

function wrap(fn) {
  return (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
}

module.exports = { HttpError, str, num, date, phone, idParam, wrap };
