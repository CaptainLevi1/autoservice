// ============================================================
//  API-клиент: обёртка над fetch с JWT и обработкой ошибок
// ============================================================

// Хранилище токена: localStorage, а если он недоступен
// (например, сайт открыт в sandbox-iframe превью) — память.
const safeStore = (() => {
  let mem = {};
  let lsOk = false;
  try {
    localStorage.setItem('__as_test', '1');
    localStorage.removeItem('__as_test');
    lsOk = true;
  } catch (e) { lsOk = false; }

  return {
    get(key) {
      try { if (lsOk) return localStorage.getItem(key) || ''; } catch (e) { /* ignore */ }
      return mem[key] || '';
    },
    set(key, value) {
      mem[key] = value || '';
      try {
        if (lsOk) {
          if (value) localStorage.setItem(key, value);
          else localStorage.removeItem(key);
        }
      } catch (e) { /* ignore */ }
    },
  };
})();

const API = {
  BASE: '/api',
  onUnauthorized: null, // колбэк, который приложение устанавливает для возврата на экран входа

  get token() { return safeStore.get('as_token'); },
  set token(v) { safeStore.set('as_token', v); },

  get user() {
    try { return JSON.parse(safeStore.get('as_user') || 'null'); } catch { return null; }
  },
  set user(v) { safeStore.set('as_user', v ? JSON.stringify(v) : ''); },

  async request(method, path, body) {
    const opts = { method, headers: {} };
    if (this.token) opts.headers['Authorization'] = 'Bearer ' + this.token;
    if (body !== undefined) {
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(body);
    }
    let res;
    try {
      res = await fetch(this.BASE + path, opts);
    } catch (e) {
      throw new Error('Нет соединения с сервером. Проверьте, запущен ли бэкенд.');
    }
    let data = null;
    try { data = await res.json(); } catch (e) { /* пустой ответ */ }
    if (res.status === 401) {
      // Сессия истекла (токен был, но сервер его не принял) — возвращаем на экран входа.
      // Ошибку входа (POST /auth/login) просто пробрасываем наверх для показа в форме.
      if (path !== '/auth/login' && this.token) {
        if (typeof this.onUnauthorized === 'function') this.onUnauthorized();
      }
      throw new Error((data && data.error) || 'Требуется авторизация');
    }
    if (!res.ok) {
      throw new Error((data && data.error) || `Ошибка сервера (${res.status})`);
    }
    return data;
  },

  get(path) { return this.request('GET', path); },
  post(path, body) { return this.request('POST', path, body); },
  put(path, body) { return this.request('PUT', path, body); },
  del(path) { return this.request('DELETE', path); },

  qs(params) {
    const p = new URLSearchParams();
    Object.entries(params || {}).forEach(([k, v]) => {
      if (v !== undefined && v !== null && String(v).trim() !== '') p.set(k, String(v).trim());
    });
    const s = p.toString();
    return s ? '?' + s : '';
  },
};
