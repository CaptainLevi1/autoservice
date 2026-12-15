/* ============================================================
   Автосервис — SPA (vanilla JS)
   Разделы: панель, заказы, клиенты, автомобили, услуги, запчасти, мастера
   ============================================================ */

const state = {
  user: API.user,
  view: 'dashboard',
  lowStock: [],
  caches: { clients: null, cars: null, services: null, parts: null, masters: null },
};

/* ------------------------- Утилиты ------------------------- */
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

function esc(s) {
  return String(s ?? '')
    .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;').replaceAll("'", '&#039;');
}

const nfMoney = new Intl.NumberFormat('ru-RU', { style: 'currency', currency: 'RUB', minimumFractionDigits: 0, maximumFractionDigits: 2 });
const money = (n) => nfMoney.format(Number(n || 0));

function fmtDT(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}
function fmtD(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric' });
}
function todayISO() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

const isAdmin = () => state.user?.role === 'admin';
const canManage = () => ['admin', 'manager'].includes(state.user?.role);
const isMechanic = () => state.user?.role === 'mechanic';

/* ------------------------- Toast ------------------------- */
function toast(message, type = 'ok') {
  const root = $('#toast-root');
  const el = document.createElement('div');
  el.className = `toast ${type === 'error' ? 'error' : type === 'info' ? 'info' : ''}`;
  el.textContent = message;
  root.appendChild(el);
  setTimeout(() => { el.style.opacity = '0'; el.style.transition = 'opacity .25s'; }, 3600);
  setTimeout(() => el.remove(), 4000);
}

/* ------------------------- Modal ------------------------- */
function openModal(html, { onMount, size = '' } = {}) {
  const root = $('#modal-root');
  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay';
  overlay.innerHTML = `<div class="modal ${size}">${html}</div>`;
  const close = () => { overlay.remove(); document.removeEventListener('keydown', onKey); };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  overlay.addEventListener('mousedown', (e) => { if (e.target === overlay) close(); });
  document.addEventListener('keydown', onKey);
  $$('.modal-close', overlay).forEach((b) => b.addEventListener('click', close));
  root.appendChild(overlay);
  const firstInput = $('input:not([type=hidden]), select, textarea', overlay);
  if (firstInput) setTimeout(() => firstInput.focus(), 40);
  if (onMount) onMount(overlay, close);
  return close;
}

function confirmModal(title, text, onConfirm, { danger = true, confirmLabel = 'Удалить' } = {}) {
  openModal(`
    <div class="modal-head"><h3>${esc(title)}</h3><button class="modal-close">✕</button></div>
    <div class="modal-body"><p style="color:var(--muted)">${esc(text)}</p></div>
    <div class="modal-foot">
      <button class="btn" data-act="cancel">Отмена</button>
      <button class="btn ${danger ? 'btn-danger' : 'btn-primary'}" data-act="ok">${esc(confirmLabel)}</button>
    </div>`, {
    size: 'modal-sm',
    onMount(overlay, close) {
      $('[data-act=cancel]', overlay).addEventListener('click', close);
      $('[data-act=ok]', overlay).addEventListener('click', async () => {
        try { await onConfirm(); close(); } catch (e) { toast(e.message, 'error'); }
      });
    },
  });
}

/* ------------------------- Общие загрузчики справочников ------------------------- */
async function loadRefs(force = false) {
  const need = force || !state.caches.clients;
  if (need) {
    const [clients, services, parts, masters] = await Promise.all([
      API.get('/clients'), API.get('/services'), API.get('/parts'), API.get('/masters'),
    ]);
    state.caches.clients = clients;
    state.caches.services = services;
    state.caches.parts = parts;
    state.caches.masters = masters;
  }
  return state.caches;
}
async function loadCars(clientId) {
  const q = clientId ? `?client_id=${clientId}` : '';
  return API.get('/cars' + q);
}

/* ============================================================
   АВТОРИЗАЦИЯ
   ============================================================ */
function initLoginScreen() {
  const tabs = $$('.login-tab');
  const loginForm = $('#login-form');
  const regForm = $('#register-form');

  tabs.forEach((tab) => tab.addEventListener('click', () => {
    tabs.forEach((t) => t.classList.toggle('active', t === tab));
    const mode = tab.dataset.tab;
    loginForm.hidden = mode !== 'login';
    regForm.hidden = mode !== 'register';
  }));

  const doLogin = async () => {
    const errBox = $('#login-error');
    errBox.hidden = true;
    const login = $('#login-username').value.trim();
    const password = $('#login-password').value;
    if (!login || !password) { errBox.textContent = 'Введите логин и пароль'; errBox.hidden = false; return; }
    const btn = $('#login-submit');
    btn.disabled = true;
    try {
      const res = await API.post('/auth/login', { login, password });
      API.token = res.token;
      API.user = res.user;
      state.user = res.user;
      enterApp();
    } catch (err) {
      errBox.textContent = err.message;
      errBox.hidden = false;
    } finally {
      btn.disabled = false;
    }
  };

  $('#login-submit').addEventListener('click', doLogin);
  // Enter в полях входа (без <form>, т.к. в sandbox-iframe отправка форм заблокирована)
  ['#login-username', '#login-password'].forEach((sel) => {
    $(sel).addEventListener('keydown', (e) => { if (e.key === 'Enter') doLogin(); });
  });

  const doRegister = async () => {
    const errBox = $('#register-error');
    errBox.hidden = true;
    const payload = {
      full_name: $('#reg-fullname').value.trim(),
      login: $('#reg-login').value.trim(),
      password: $('#reg-password').value,
      role: $('#reg-role').value,
    };
    if (!payload.full_name || payload.full_name.length < 3) { errBox.textContent = 'Укажите ФИО (не короче 3 символов)'; errBox.hidden = false; return; }
    if (payload.login.length < 3) { errBox.textContent = 'Логин должен быть не короче 3 символов'; errBox.hidden = false; return; }
    if (payload.password.length < 6) { errBox.textContent = 'Пароль должен быть не короче 6 символов'; errBox.hidden = false; return; }
    try {
      await API.post('/auth/register', payload);
      toast('Регистрация успешна! Теперь войдите в систему', 'info');
      tabs[0].click();
      $('#login-username').value = payload.login;
      $('#login-password').value = '';
    } catch (err) {
      errBox.textContent = err.message;
      errBox.hidden = false;
    }
  };

  $('#register-submit').addEventListener('click', doRegister);
  ['#reg-fullname', '#reg-login', '#reg-password'].forEach((sel) => {
    $(sel).addEventListener('keydown', (e) => { if (e.key === 'Enter') doRegister(); });
  });
}

function enterApp() {
  $('#login-screen').hidden = true;
  $('#app').hidden = false;
  const u = state.user;
  if (!u) return;
  $('#user-name').textContent = u.full_name;
  $('#user-role').textContent = u.role_name || u.role;
  $('#user-avatar').textContent = (u.full_name || '?').trim().charAt(0).toUpperCase();
  refreshLowStock(true);
  navigate(state.view || 'dashboard');
}

// Выход на экран входа без перезагрузки страницы
function showLoginScreen() {
  API.token = ''; API.user = '';
  state.user = null;
  state.view = 'dashboard';
  state.orderFilters = {}; state.clientSearch = ''; state.carSearch = '';
  state.serviceSearch = ''; state.partSearch = ''; state.masterSearch = '';
  state.lowFilters = {};
  state.caches = { clients: null, cars: null, services: null, parts: null, masters: null };
  $('#app').hidden = true;
  $('#login-screen').hidden = false;
  const err = $('#login-error');
  if (err) { err.hidden = true; err.textContent = ''; }
  const pwd = $('#login-password');
  if (pwd) pwd.value = '';
}

/* ============================================================
   УВЕДОМЛЕНИЯ О НИЗКОМ ОСТАТКЕ ЗАПЧАСТЕЙ
   ============================================================ */
async function refreshLowStock(showToast = false) {
  try {
    const s = await API.get('/dashboard/summary');
    state.lowStock = s.low_stock || [];
    state.summary = s;
    // Бейдж с количеством позиций ниже минимального остатка — на разделе «Запчасти»
    const partsNav = $('.nav-item[data-view=parts]');
    if (partsNav) {
      let b = $('.nav-badge', partsNav);
      if (!b) { b = document.createElement('span'); b.className = 'nav-badge'; partsNav.appendChild(b); }
      b.hidden = state.lowStock.length === 0;
      b.textContent = state.lowStock.length;
    }
    const alertsWrap = $('#alerts-wrap');
    if (alertsWrap) {
      alertsWrap.innerHTML = state.lowStock.length
        ? `<button class="alert-chip" id="low-alert-chip" title="Открыть список запчастей">⚠ Низкий остаток: ${state.lowStock.length}</button>`
        : '';
      const chip = $('#low-alert-chip');
      if (chip) chip.addEventListener('click', () => { state.lowFilters = { low_stock: true }; navigate('parts'); });
    }
    if (showToast && state.lowStock.length) {
      toast(`Внимание: ${state.lowStock.length} запчаст${state.lowStock.length === 1 ? 'ь' : 'ей'} ниже минимального остатка`, 'error');
    }
  } catch (e) { /* не критично */ }
}

/* ============================================================
   РОУТЕР
   ============================================================ */
const VIEWS = {
  dashboard: { title: 'Панель управления', subtitle: 'Сводка по автосервису', render: renderDashboard },
  orders:    { title: 'Заказы (заказ-наряды)', subtitle: 'Оформление, поиск и фильтрация заказов', render: renderOrders },
  clients:   { title: 'Клиенты', subtitle: 'База клиентов сервиса', render: renderClients },
  cars:      { title: 'Автомобили', subtitle: 'Автомобили клиентов', render: renderCars },
  services:  { title: 'Услуги', subtitle: 'Прайс-лист сервиса', render: renderServices },
  parts:     { title: 'Запчасти', subtitle: 'Складской учёт запчастей', render: renderParts },
  masters:   { title: 'Мастера', subtitle: 'Сотрудники сервиса', render: renderMasters },
};

function navigate(view) {
  if (!API.token || !state.user) return;
  if (!VIEWS[view]) view = 'dashboard';
  state.view = view;
  $$('.nav-item').forEach((n) => n.classList.toggle('active', n.dataset.view === view));
  $('#page-title').textContent = VIEWS[view].title;
  $('#page-subtitle').textContent = VIEWS[view].subtitle;
  VIEWS[view].render().catch((e) => {
    $('#view').innerHTML = `<div class="panel"><p class="muted">Ошибка загрузки: ${esc(e.message)}</p></div>`;
  });
}
// Совместимость со старыми вызовами
const route = () => navigate(state.view || 'dashboard');

/* ============================================================
   ПАНЕЛЬ УПРАВЛЕНИЯ
   ============================================================ */
async function renderDashboard() {
  const [s, recent] = await Promise.all([
    API.get('/dashboard/summary'),
    API.get('/orders'),
  ]);
  state.summary = s;
  state.lowStock = s.low_stock;
  refreshLowStock();
  const stMap = { 'new': ['Новый', 'badge-new'], 'in_progress': ['В работе', 'badge-in_progress'], 'done': ['Выполнен', 'badge-done'], 'cancelled': ['Отменён', 'badge-cancelled'] };
  const totalOrders = s.orders_count || 1;

  $('#view').innerHTML = `
    <div class="cards">
      <div class="stat-card"><div class="stat-label">Клиенты</div><div class="stat-value">${s.clients_count}</div><div class="stat-sub">в базе сервиса</div></div>
      <div class="stat-card"><div class="stat-label">Автомобили</div><div class="stat-value">${s.cars_count}</div><div class="stat-sub">на обслуживании</div></div>
      <div class="stat-card"><div class="stat-label">Активные заказы</div><div class="stat-value stat-accent">${s.active_orders_count}</div><div class="stat-sub">всего заказов: ${s.orders_count}</div></div>
      <div class="stat-card"><div class="stat-label">Выручка (выполнено)</div><div class="stat-value">${money(s.done_revenue)}</div><div class="stat-sub">по завершённым заказам</div></div>
      <div class="stat-card"><div class="stat-label">Низкий остаток</div><div class="stat-value" style="color:${s.low_stock.length ? 'var(--red)' : 'var(--green)'}">${s.low_stock.length}</div><div class="stat-sub">позиций запчастей</div></div>
    </div>

    <div class="grid-2">
      <div class="panel">
        <div class="panel-title">Заказы по статусам</div>
        ${['new', 'in_progress', 'done', 'cancelled'].map((k) => {
          const row = s.by_status.find((r) => r.status === k) || { n: 0, total: 0 };
          return `
            <div style="margin-bottom:12px">
              <div class="flex" style="justify-content:space-between">
                <span class="badge ${stMap[k][1]}">${stMap[k][0]}</span>
                <span class="muted">${row.n} шт. · ${money(row.total)}</span>
              </div>
              <div class="progress-bar"><div style="width:${Math.round(row.n / totalOrders * 100)}%"></div></div>
            </div>`;
        }).join('')}
      </div>

      <div class="panel">
        <div class="panel-title">⚠ Уведомления о низком остатке</div>
        ${s.low_stock.length === 0
          ? `<p class="muted">Все запчасти в достаточном количестве 👍</p>`
          : `<table class="mini-table">
              <thead><tr><th>Запчасть</th><th class="num">Остаток</th><th class="num">Мин.</th>${canManage() ? '<th></th>' : ''}</tr></thead>
              <tbody>${s.low_stock.map((p) => `
                <tr>
                  <td><div class="cell-main">${esc(p.name)}</div><div class="cell-sub">${esc(p.article)}</div></td>
                  <td class="num"><span class="badge badge-low">${p.stock_quantity} ${esc(p.unit)}</span></td>
                  <td class="num muted">${p.min_stock}</td>
                  ${canManage() ? `<td class="num"><button class="btn btn-sm" data-refill="${p.id}" data-name="${esc(p.name)}">Пополнить</button></td>` : ''}
                </tr>`).join('')}
              </tbody>
            </table>`}
      </div>
    </div>

    <div class="panel">
      <div class="panel-title">Последние заказы <button class="link-btn right" id="all-orders-link">Все заказы →</button></div>
      <div class="table-wrap" style="border:none">
        <table class="data">
          <thead><tr><th>№</th><th>Дата</th><th>Клиент</th><th>Автомобиль</th><th>Мастер</th><th>Статус</th><th class="num">Сумма</th></tr></thead>
          <tbody>${recent.slice(0, 6).map((o) => {
            const [lbl, cls] = stMap[o.status];
            return `<tr>
              <td class="cell-main">${esc(o.order_number)}</td>
              <td>${fmtDT(o.created_at)}</td>
              <td>${esc(o.client_name)}</td>
              <td>${esc(o.car_name)} <span class="badge-plate">${esc(o.license_plate)}</span></td>
              <td>${esc(o.master_name || '—')}</td>
              <td><span class="badge ${cls}">${lbl}</span></td>
              <td class="num"><b>${money(o.total_price)}</b></td>
            </tr>`;
          }).join('') || '<tr><td colspan="7" class="empty-row">Заказов пока нет</td></tr>'}</tbody>
        </table>
      </div>
    </div>`;

  $('#all-orders-link')?.addEventListener('click', () => navigate('orders'));
  $$('[data-refill]').forEach((b) => b.addEventListener('click', () => openRefillModal(Number(b.dataset.refill), b.dataset.name, () => renderDashboard())));
}

/* ============================================================
   ЗАКАЗЫ
   ============================================================ */
const STATUS = {
  new: ['Новый', 'badge-new'],
  in_progress: ['В работе', 'badge-in_progress'],
  done: ['Выполнен', 'badge-done'],
  cancelled: ['Отменён', 'badge-cancelled'],
};

async function renderOrders() {
  await loadRefs(false);
  const f = state.orderFilters || (state.orderFilters = {});
  const view = $('#view');

  view.innerHTML = `
    <div class="toolbar">
      <label class="field search-wide">Поиск (№, клиент, госномер, авто)
        <input id="of-search" type="text" placeholder="Например: А123ВС96 или Иванов" value="${esc(f.search || '')}">
      </label>
      <label class="field">Статус
        <select id="of-status">
          <option value="">Все</option>
          ${Object.entries(STATUS).map(([k, v]) => `<option value="${k}" ${f.status === k ? 'selected' : ''}>${v[0]}</option>`).join('')}
        </select>
      </label>
      <label class="field">Дата с
        <input id="of-from" type="date" value="${esc(f.date_from || '')}">
      </label>
      <label class="field">Дата по
        <input id="of-to" type="date" value="${esc(f.date_to || '')}">
      </label>
      <label class="field">Мастер
        <select id="of-master">
          <option value="">Все</option>
          ${state.caches.masters.map((m) => `<option value="${m.id}" ${String(f.master_id) === String(m.id) ? 'selected' : ''}>${esc(m.full_name)}</option>`).join('')}
        </select>
      </label>
      <label class="field">Клиент
        <select id="of-client">
          <option value="">Все</option>
          ${state.caches.clients.map((c) => `<option value="${c.id}" ${String(f.client_id) === String(c.id) ? 'selected' : ''}>${esc(c.full_name)}</option>`).join('')}
        </select>
      </label>
      <button class="btn" id="of-reset">Сбросить</button>
      <div class="spacer"></div>
      ${canManage() ? '<button class="btn btn-primary" id="order-add">＋ Новый заказ</button>' : ''}
    </div>
    <div id="orders-table"></div>`;

  const applyFilters = () => {
    state.orderFilters = {
      search: $('#of-search').value.trim(),
      status: $('#of-status').value,
      date_from: $('#of-from').value,
      date_to: $('#of-to').value,
      master_id: $('#of-master').value,
      client_id: $('#of-client').value,
    };
    loadOrdersTable();
  };
  ['#of-status', '#of-from', '#of-to', '#of-master', '#of-client'].forEach((s) => $(s).addEventListener('change', applyFilters));
  let searchTimer;
  $('#of-search').addEventListener('input', () => { clearTimeout(searchTimer); searchTimer = setTimeout(applyFilters, 350); });
  $('#of-reset').addEventListener('click', () => {
    state.orderFilters = {};
    renderOrders();
  });
  $('#order-add')?.addEventListener('click', () => openOrderModal(null));
  loadOrdersTable();
}

async function loadOrdersTable() {
  const box = $('#orders-table');
  if (!box) return;
  const f = state.orderFilters || {};
  box.innerHTML = '<div class="panel"><p class="muted">Загрузка…</p></div>';
  try {
    const orders = await API.get('/orders' + API.qs(f));
    box.innerHTML = `
      <div class="table-wrap">
        <table class="data">
          <thead><tr>
            <th>№ заказа</th><th>Создан</th><th>Клиент</th><th>Автомобиль</th><th>Мастер</th><th>Статус</th><th class="num">Сумма</th><th></th>
          </tr></thead>
          <tbody>
            ${orders.map((o) => {
              const [lbl, cls] = STATUS[o.status];
              return `<tr>
                <td class="cell-main">${esc(o.order_number)}</td>
                <td>${fmtDT(o.created_at)}</td>
                <td><div class="cell-main">${esc(o.client_name)}</div><div class="cell-sub">${esc(o.client_phone)}</div></td>
                <td><div class="cell-main">${esc(o.car_name)}</div><div class="cell-sub">${o.car_year || ''} · <span class="badge-plate">${esc(o.license_plate)}</span></div></td>
                <td>${esc(o.master_name || '—')}</td>
                <td><span class="badge ${cls}">${lbl}</span></td>
                <td class="num"><b>${money(o.total_price)}</b></td>
                <td>
                  <div class="row-actions">
                    <button class="btn btn-sm" data-view-id="${o.id}" title="Подробнее">👁</button>
                    ${canManage() ? `<button class="btn btn-sm" data-edit-id="${o.id}" title="Изменить">✏️</button>` : ''}
                    ${isAdmin() ? `<button class="btn btn-sm btn-danger" data-del-id="${o.id}" title="Удалить">🗑</button>` : ''}
                  </div>
                </td>
              </tr>`;
            }).join('') || '<tr><td colspan="8" class="empty-row">Заказы не найдены. Измените условия поиска или создайте новый заказ.</td></tr>'}
          </tbody>
        </table>
      </div>
      <p class="muted mt8">Найдено заказов: ${orders.length}</p>`;

    $$('[data-view-id]', box).forEach((b) => b.addEventListener('click', () => openOrderDetail(Number(b.dataset.viewId))));
    $$('[data-edit-id]', box).forEach((b) => b.addEventListener('click', () => openOrderModal(Number(b.dataset.editId), loadOrdersTable)));
    $$('[data-del-id]', box).forEach((b) => b.addEventListener('click', () => {
      confirmModal('Удалить заказ?', 'Заказ и его позиции будут удалены. Запчасти автоматически вернутся на склад.', async () => {
        await API.del(`/orders/${b.dataset.delId}`);
        toast('Заказ удалён, запчасти возвращены на склад');
        refreshLowStock();
        loadOrdersTable();
        if (state.view === 'dashboard') renderDashboard();
      });
    }));
  } catch (e) {
    box.innerHTML = `<div class="panel"><p class="muted">Ошибка: ${esc(e.message)}</p></div>`;
  }
}

/* --- Детали заказа --- */
async function openOrderDetail(id, afterChange) {
  try {
    const o = await API.get(`/orders/${id}`);
    const [lbl, cls] = STATUS[o.status];
    const canChangeStatus = canManage() || (isMechanic() && o.master_id === state.user.id);
    const statusButtons = canChangeStatus
      ? `<label class="field2" style="max-width:220px">Статус заказа
           <select id="detail-status">
             ${Object.entries(STATUS).map(([k, v]) => `<option value="${k}" ${o.status === k ? 'selected' : ''}>${v[0]}</option>`).join('')}
           </select>
         </label>`
      : `<span class="badge ${cls}">${lbl}</span>`;

    openModal(`
      <div class="modal-head">
        <h3>Заказ ${esc(o.order_number)} <span class="badge ${cls}" style="vertical-align:middle">${lbl}</span></h3>
        <button class="modal-close">✕</button>
      </div>
      <div class="modal-body">
        <div class="detail-grid">
          <div class="detail-item"><div class="dt">Клиент</div><div class="dd">${esc(o.client_name)}<br><span class="muted">${esc(o.client_phone || '')}${o.client_email ? ' · ' + esc(o.client_email) : ''}</span></div></div>
          <div class="detail-item"><div class="dt">Автомобиль</div><div class="dd">${esc(o.car_name)}, ${o.car_year || '—'} г.<br><span class="badge-plate">${esc(o.license_plate)}</span>${o.vin ? ` <span class="muted">VIN: ${esc(o.vin)}</span>` : ''}</div></div>
          <div class="detail-item"><div class="dt">Мастер</div><div class="dd">${esc(o.master_name || 'не назначен')}</div></div>
          <div class="detail-item"><div class="dt">Создан / план / завершён</div><div class="dd">${fmtDT(o.created_at)} / ${o.planned_at ? fmtD(o.planned_at) : '—'} / ${o.completed_at ? fmtDT(o.completed_at) : '—'}</div></div>
          <div class="detail-item" style="grid-column:1/-1"><div class="dt">Описание неисправности</div><div class="dd">${esc(o.problem || '—')}</div></div>
        </div>

        <div class="detail-section">
          <h4>Услуги</h4>
          <table class="mini-table">
            <thead><tr><th>Услуга</th><th class="num">Кол-во</th><th class="num">Цена</th><th class="num">Сумма</th></tr></thead>
            <tbody>
              ${o.services.map((s) => `<tr><td>${esc(s.name)}</td><td class="num">${s.quantity}</td><td class="num">${money(s.price_at)}</td><td class="num">${money(s.sum)}</td></tr>`).join('') || '<tr><td colspan="4" class="muted">Услуги не выбраны</td></tr>'}
            </tbody>
          </table>
        </div>
        <div class="detail-section">
          <h4>Запчасти</h4>
          <table class="mini-table">
            <thead><tr><th>Запчасть</th><th class="num">Кол-во</th><th class="num">Цена</th><th class="num">Сумма</th></tr></thead>
            <tbody>
              ${o.parts.map((p) => `<tr><td>${esc(p.name)} <span class="muted">(${esc(p.article)})</span></td><td class="num">${p.quantity} ${esc(p.unit)}</td><td class="num">${money(p.price_at)}</td><td class="num">${money(p.sum)}</td></tr>`).join('') || '<tr><td colspan="4" class="muted">Запчасти не выбраны</td></tr>'}
            </tbody>
          </table>
        </div>
        <div class="total-line">Итого к оплате: <b>${money(o.total_price)}</b></div>
      </div>
      <div class="modal-foot" style="justify-content:space-between;align-items:center">
        ${canChangeStatus ? statusButtons : '<span></span>'}
        <div class="flex">
          ${canManage() && !['done', 'cancelled'].includes(o.status) ? `<button class="btn" id="detail-edit">✏️ Изменить заказ</button>` : ''}
          <button class="btn btn-primary" id="detail-close">Закрыть</button>
        </div>
      </div>`, {
      size: 'modal-lg',
      onMount(overlay, close) {
        $('#detail-close', overlay).addEventListener('click', close);
        const sel = $('#detail-status', overlay);
        if (sel) {
          sel.addEventListener('change', async () => {
            try {
              await API.put(`/orders/${id}`, { status: sel.value });
              toast('Статус заказа обновлён');
              await refreshLowStock();
              loadOrdersTable();
              close();
              if (afterChange) afterChange();
            } catch (e) { toast(e.message, 'error'); }
          });
        }
        const editBtn = $('#detail-edit', overlay);
        if (editBtn) editBtn.addEventListener('click', () => { close(); openOrderModal(id, loadOrdersTable); });
      },
    });
  } catch (e) { toast(e.message, 'error'); }
}

/* --- Создание / редактирование заказа --- */
async function openOrderModal(orderId = null, onSaved) {
  await loadRefs(false);
  const editing = orderId !== null;
  let order = null;
  if (editing) {
    try { order = await API.get(`/orders/${orderId}`); } catch (e) { toast(e.message, 'error'); return; }
  }
  const itemsLocked = editing && ['done', 'cancelled'].includes(order.status);
  const clients = state.caches.clients;
  const masters = state.caches.masters;
  const services = state.caches.services.filter((s) => s.is_active || (order && order.services.some((x) => x.service_id === s.id)));
  const parts = state.caches.parts.filter((p) => p.is_active || (order && order.parts.some((x) => x.part_id === p.id)));

  const selectedClientId = editing ? order.client_id : (clients[0]?.id || '');
  const cars = selectedClientId ? await loadCars(selectedClientId) : [];

  const rows = editing
    ? { services: order.services.map((s) => ({ service_id: s.service_id, quantity: s.quantity })), parts: order.parts.map((p) => ({ part_id: p.part_id, quantity: p.quantity })) }
    : { services: [], parts: [] };

  const serviceOptions = (sel) => services.map((s) => `<option value="${s.id}" ${sel === s.id ? 'selected' : ''}>${esc(s.name)} — ${money(s.price)}</option>`).join('');
  const partOptions = (sel) => parts.map((p) => `<option value="${p.id}" ${sel === p.id ? 'selected' : ''}>${esc(p.name)} (ост. ${p.stock_quantity}) — ${money(p.price)}</option>`).join('');

  openModal(`
    <div class="modal-head"><h3>${editing ? `Заказ ${esc(order.order_number)}` : 'Новый заказ'}</h3><button class="modal-close">✕</button></div>
    <div class="modal-body">
      <div class="form-grid">
        <label class="field2">Клиент *
          <select id="om-client">${clients.map((c) => `<option value="${c.id}" ${c.id === selectedClientId ? 'selected' : ''}>${esc(c.full_name)} — ${esc(c.phone)}</option>`).join('')}</select>
        </label>
        <label class="field2">Автомобиль клиента *
          <select id="om-car"></select>
          <span class="hint" id="om-car-hint"></span>
        </label>
        <label class="field2">Мастер
          <select id="om-master">
            <option value="">— не назначен —</option>
            ${masters.filter((m) => m.is_active || (order && order.master_id === m.id)).map((m) => `<option value="${m.id}" ${order && order.master_id === m.id ? 'selected' : ''}>${esc(m.full_name)} (${esc(m.specialization)})</option>`).join('')}
          </select>
        </label>
        ${editing ? `<label class="field2">Статус
          <select id="om-status">${Object.entries(STATUS).map(([k, v]) => `<option value="${k}" ${order.status === k ? 'selected' : ''}>${v[0]}</option>`).join('')}</select>
        </label>` : ''}
        <label class="field2">Планируемая дата
          <input id="om-planned" type="date" value="${esc(order?.planned_at ? String(order.planned_at).slice(0, 10) : '')}">
        </label>
        <label class="field2 ${editing ? '' : 'span-2'}">Описание неисправности / работ
          <textarea id="om-problem" maxlength="2000" placeholder="Например: стук в подвеске при проезде неровностей">${esc(order?.problem || '')}</textarea>
        </label>
      </div>

      <div class="panel-title" style="margin:16px 0 8px">Состав заказа (услуги + запчасти)</div>
      ${itemsLocked ? '<p class="muted" style="margin-bottom:10px">Заказ выполнен или отменён — состав изменять нельзя.</p>' : ''}
      <div class="items-box" style="${itemsLocked ? 'opacity:.6;pointer-events:none' : ''}">
        <h4>Услуги</h4>
        <div id="om-services"></div>
        <button class="btn btn-sm add-item-btn" id="om-add-service" type="button">＋ Добавить услугу</button>
        <h4 style="margin-top:14px">Запчасти (списываются со склада)</h4>
        <div id="om-parts"></div>
        <button class="btn btn-sm add-item-btn" id="om-add-part" type="button">＋ Добавить запчасть</button>
        <div class="items-total">Итого: <span id="om-total">0 ₽</span></div>
      </div>
      <div id="om-error" class="form-error" hidden style="margin-top:12px"></div>
    </div>
    <div class="modal-foot">
      <button class="btn" id="om-cancel">Отмена</button>
      <button class="btn btn-primary" id="om-save">${editing ? 'Сохранить изменения' : 'Оформить заказ'}</button>
    </div>`, {
    size: 'modal-lg',
    onMount(overlay, close) {
      const carSel = $('#om-car', overlay);
      const carHint = $('#om-car-hint', overlay);
      const svcBox = $('#om-services', overlay);
      const partBox = $('#om-parts', overlay);
      const totalEl = $('#om-total', overlay);

      async function fillCars(preselect) {
        const list = await loadCars($('#om-client', overlay).value);
        state.caches.cars = list;
        carSel.innerHTML = list.length
          ? list.map((c) => `<option value="${c.id}" ${c.id === preselect ? 'selected' : ''}>${esc(c.brand)} ${esc(c.model)}, ${c.year} — ${esc(c.license_plate)}</option>`).join('')
          : '<option value="">— нет автомобилей —</option>';
        carHint.textContent = list.length ? '' : 'У клиента нет автомобилей. Добавьте автомобиль в разделе «Автомобили».';
      }

      function calcTotal() {
        let total = 0;
        $$('.item-line[data-kind=service] input.qty', overlay).forEach((inp) => {
          const svc = services.find((s) => s.id === Number(inp.closest('.item-line').querySelector('select').value));
          const q = Number(inp.value) || 0;
          const sum = svc ? svc.price * q : 0;
          inp.closest('.item-line').querySelector('.sum').textContent = money(sum);
          total += sum;
        });
        $$('.item-line[data-kind=part] input.qty', overlay).forEach((inp) => {
          const part = parts.find((p) => p.id === Number(inp.closest('.item-line').querySelector('select').value));
          const q = Number(inp.value) || 0;
          const sum = part ? part.price * q : 0;
          inp.closest('.item-line').querySelector('.sum').textContent = money(sum);
          total += sum;
        });
        totalEl.textContent = money(total);
      }

      function addServiceRow(data = {}) {
        const div = document.createElement('div');
        div.className = 'item-line';
        div.dataset.kind = 'service';
        div.innerHTML = `
          <select class="pick">${serviceOptions(data.service_id)}</select>
          <input class="qty" type="number" min="1" max="1000" step="1" value="${data.quantity || 1}">
          <div class="sum">0 ₽</div>
          <button class="item-del" type="button" title="Убрать">✕</button>`;
        svcBox.appendChild(div);
        div.querySelector('.pick').addEventListener('change', calcTotal);
        div.querySelector('.qty').addEventListener('input', calcTotal);
        div.querySelector('.item-del').addEventListener('click', () => { div.remove(); calcTotal(); });
        calcTotal();
      }

      function addPartRow(data = {}) {
        const div = document.createElement('div');
        div.className = 'item-line';
        div.dataset.kind = 'part';
        div.innerHTML = `
          <select class="pick">${partOptions(data.part_id)}</select>
          <input class="qty" type="number" min="1" max="1000" step="1" value="${data.quantity || 1}">
          <div class="sum">0 ₽</div>
          <button class="item-del" type="button" title="Убрать">✕</button>`;
        partBox.appendChild(div);
        div.querySelector('.pick').addEventListener('change', calcTotal);
        div.querySelector('.qty').addEventListener('input', calcTotal);
        div.querySelector('.item-del').addEventListener('click', () => { div.remove(); calcTotal(); });
        calcTotal();
      }

      $('#om-add-service', overlay).addEventListener('click', () => addServiceRow());
      $('#om-add-part', overlay).addEventListener('click', () => addPartRow());
      $('#om-client', overlay).addEventListener('change', () => fillCars(null));

      fillCars(editing ? order.car_id : null).then(() => {
        rows.services.forEach((r) => addServiceRow(r));
        rows.parts.forEach((r) => addPartRow(r));
        calcTotal();
      });

      async function save() {
        const errBox = $('#om-error', overlay);
        errBox.hidden = true;
        const showErr = (m) => { errBox.textContent = m; errBox.hidden = false; errBox.scrollIntoView({ block: 'nearest' }); };

        const client_id = Number($('#om-client', overlay).value);
        const car_id = Number($('#om-car', overlay).value);
        if (!client_id) return showErr('Выберите клиента');
        if (!car_id) return showErr('Выберите автомобиль (если у клиента нет авто — добавьте его в разделе «Автомобили»)');

        const servicesPayload = $$('.item-line[data-kind=service]', overlay).map((l) => ({
          service_id: Number(l.querySelector('select').value),
          quantity: Number(l.querySelector('input.qty').value),
        }));
        const partsPayload = $$('.item-line[data-kind=part]', overlay).map((l) => ({
          part_id: Number(l.querySelector('select').value),
          quantity: Number(l.querySelector('input.qty').value),
        }));
        for (const it of [...servicesPayload, ...partsPayload]) {
          if (!Number.isInteger(it.quantity) || it.quantity < 1) return showErr('Количество должно быть целым числом ≥ 1');
        }
        if (!servicesPayload.length && !partsPayload.length) return showErr('Добавьте хотя бы одну услугу или запчасть');

        const payload = {
          client_id,
          car_id,
          master_id: $('#om-master', overlay).value ? Number($('#om-master', overlay).value) : null,
          planned_at: $('#om-planned', overlay).value || null,
          problem: $('#om-problem', overlay).value.trim(),
          services: servicesPayload,
          parts: partsPayload,
        };

        try {
          const btn = $('#om-save', overlay);
          btn.disabled = true;
          if (!editing) {
            const created = await API.post('/orders', payload);
            toast(`Заказ ${created.order_number} оформлен на сумму ${money(created.total_price)}`);
          } else {
            await API.put(`/orders/${orderId}`, {
              status: $('#om-status', overlay).value,
              master_id: payload.master_id,
              planned_at: payload.planned_at,
              problem: payload.problem,
            });
            if (!itemsLocked) {
              await API.put(`/orders/${orderId}/services`, { services: servicesPayload, parts: [] });
              await API.put(`/orders/${orderId}/parts`, { services: [], parts: partsPayload });
            }
            toast('Заказ сохранён');
          }
          close();
          await refreshLowStock();
          if (onSaved) onSaved(); else loadOrdersTable();
        } catch (e) {
          showErr(e.message);
          $('#om-save', overlay).disabled = false;
        }
      }

      $('#om-save', overlay).addEventListener('click', save);
      $('#om-cancel', overlay).addEventListener('click', close);
    },
  });
}

/* ============================================================
   КЛИЕНТЫ
   ============================================================ */
async function renderClients() {
  const view = $('#view');
  const f = state.clientSearch || '';
  view.innerHTML = `
    <div class="toolbar">
      <label class="field search-wide">Поиск (ФИО, телефон, email)
        <input id="cl-search" type="text" value="${esc(f)}" placeholder="Например: Иванов или +7 912">
      </label>
      <button class="btn" id="cl-search-btn">Найти</button>
      <div class="spacer"></div>
      ${canManage() ? '<button class="btn btn-primary" id="cl-add">＋ Добавить клиента</button>' : ''}
    </div>
    <div id="cl-table"></div>`;

  const load = async () => {
    const box = $('#cl-table');
    const list = await API.get('/clients' + API.qs({ search: state.clientSearch || '' }));
    state.caches.clients = null; // сброс кэша
    box.innerHTML = `
      <div class="table-wrap">
        <table class="data">
          <thead><tr><th>ФИО</th><th>Телефон</th><th>Email</th><th>Адрес</th><th class="num">Авто</th><th class="num">Заказы</th><th></th></tr></thead>
          <tbody>
            ${list.map((c) => `<tr>
              <td class="cell-main">${esc(c.full_name)}</td>
              <td>${esc(c.phone)}</td>
              <td>${esc(c.email || '—')}</td>
              <td>${esc(c.address || '—')}</td>
              <td class="num">${c.cars_count}</td>
              <td class="num">${c.orders_count}</td>
              <td><div class="row-actions">
                ${canManage() ? `<button class="btn btn-sm" data-edit="${c.id}" title="Изменить">✏️</button>` : ''}
                ${canManage() ? `<button class="btn btn-sm btn-danger" data-del="${c.id}" title="Удалить">🗑</button>` : ''}
              </div></td>
            </tr>`).join('') || '<tr><td colspan="7" class="empty-row">Клиенты не найдены</td></tr>'}
          </tbody>
        </table>
      </div>
      <p class="muted mt8">Всего клиентов: ${list.length}</p>`;

    $$('[data-edit]', box).forEach((b) => b.addEventListener('click', () => {
      const c = list.find((x) => x.id === Number(b.dataset.edit));
      openClientModal(c, load);
    }));
    $$('[data-del]', box).forEach((b) => b.addEventListener('click', () => {
      const c = list.find((x) => x.id === Number(b.dataset.del));
      confirmModal('Удалить клиента?', `Клиент «${c.full_name}» будет удалён. Удаление невозможно, если у клиента есть автомобили или заказы.`, async () => {
        await API.del(`/clients/${c.id}`);
        toast('Клиент удалён');
        load();
      });
    }));
  };

  $('#cl-search-btn').addEventListener('click', () => { state.clientSearch = $('#cl-search').value.trim(); load(); });
  $('#cl-search').addEventListener('keydown', (e) => { if (e.key === 'Enter') { state.clientSearch = $('#cl-search').value.trim(); load(); } });
  $('#cl-add')?.addEventListener('click', () => openClientModal(null, load));
  load();
}

function openClientModal(client, onSaved) {
  const editing = !!client;
  openModal(`
    <div class="modal-head"><h3>${editing ? 'Редактирование клиента' : 'Новый клиент'}</h3><button class="modal-close">✕</button></div>
    <div class="modal-body">
      <div class="form-grid">
        <label class="field2 span-2">ФИО *
          <input id="cm-name" type="text" maxlength="150" value="${esc(client?.full_name || '')}" placeholder="Иванов Иван Иванович">
        </label>
        <label class="field2">Телефон *
          <input id="cm-phone" type="text" maxlength="20" value="${esc(client?.phone || '')}" placeholder="+7 912 345-67-89">
          <span class="hint">7–20 символов: цифры, пробелы, +, -, скобки</span>
        </label>
        <label class="field2">Email
          <input id="cm-email" type="email" maxlength="100" value="${esc(client?.email || '')}" placeholder="client@mail.ru">
        </label>
        <label class="field2 span-2">Адрес
          <input id="cm-address" type="text" maxlength="200" value="${esc(client?.address || '')}" placeholder="г. Екатеринбург, ул. Ленина, 1">
        </label>
      </div>
      <div id="cm-error" class="form-error" hidden style="margin-top:12px"></div>
    </div>
    <div class="modal-foot">
      <button class="btn" id="cm-cancel">Отмена</button>
      <button class="btn btn-primary" id="cm-save">${editing ? 'Сохранить' : 'Добавить'}</button>
    </div>`, {
    onMount(overlay, close) {
      const errBox = $('#cm-error', overlay);
      const showErr = (m) => { errBox.textContent = m; errBox.hidden = false; };
      $('#cm-cancel', overlay).addEventListener('click', close);
      $('#cm-save', overlay).addEventListener('click', async () => {
        errBox.hidden = true;
        const payload = {
          full_name: $('#cm-name', overlay).value.trim(),
          phone: $('#cm-phone', overlay).value.trim(),
          email: $('#cm-email', overlay).value.trim() || null,
          address: $('#cm-address', overlay).value.trim() || null,
        };
        if (payload.full_name.length < 3) return showErr('ФИО должно быть не короче 3 символов');
        if (!payload.phone) return showErr('Укажите телефон');
        if (payload.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(payload.email)) return showErr('Некорректный формат email');
        try {
          if (editing) { await API.put(`/clients/${client.id}`, payload); toast('Клиент сохранён'); }
          else { await API.post('/clients', payload); toast('Клиент добавлен'); }
          close(); onSaved && onSaved();
        } catch (e) { showErr(e.message); }
      });
    },
  });
}

/* ============================================================
   АВТОМОБИЛИ
   ============================================================ */
async function renderCars() {
  await loadRefs(false);
  const view = $('#view');
  const f = state.carSearch || '';
  view.innerHTML = `
    <div class="toolbar">
      <label class="field search-wide">Поиск (марка, модель, госномер, VIN, владелец)
        <input id="car-search" type="text" value="${esc(f)}" placeholder="Например: А123ВС96 или Camry">
      </label>
      <button class="btn" id="car-search-btn">Найти</button>
      <div class="spacer"></div>
      ${canManage() ? '<button class="btn btn-primary" id="car-add">＋ Добавить автомобиль</button>' : ''}
    </div>
    <div id="car-table"></div>`;

  const load = async () => {
    const box = $('#car-table');
    const [list, clients] = await Promise.all([
      API.get('/cars' + API.qs({ search: state.carSearch || '' })),
      API.get('/clients'),
    ]);
    state.caches.clients = clients;
    box.innerHTML = `
      <div class="table-wrap">
        <table class="data">
          <thead><tr><th>Автомобиль</th><th>Госномер</th><th class="num">Год</th><th>VIN</th><th class="num">Пробег, км</th><th>Владелец</th><th></th></tr></thead>
          <tbody>
            ${list.map((c) => `<tr>
              <td class="cell-main">${esc(c.brand)} ${esc(c.model)}</td>
              <td><span class="badge-plate">${esc(c.license_plate)}</span></td>
              <td class="num">${c.year}</td>
              <td class="cell-sub">${esc(c.vin || '—')}</td>
              <td class="num">${c.mileage != null ? Number(c.mileage).toLocaleString('ru-RU') : '—'}</td>
              <td><div class="cell-main">${esc(c.client_name)}</div><div class="cell-sub">${esc(c.client_phone || '')}</div></td>
              <td><div class="row-actions">
                ${canManage() ? `<button class="btn btn-sm" data-edit="${c.id}" title="Изменить">✏️</button>` : ''}
                ${canManage() ? `<button class="btn btn-sm btn-danger" data-del="${c.id}" title="Удалить">🗑</button>` : ''}
              </div></td>
            </tr>`).join('') || '<tr><td colspan="7" class="empty-row">Автомобили не найдены</td></tr>'}
          </tbody>
        </table>
      </div>
      <p class="muted mt8">Всего автомобилей: ${list.length}</p>`;

    $$('[data-edit]', box).forEach((b) => b.addEventListener('click', () => {
      openCarModal(list.find((x) => x.id === Number(b.dataset.edit)), load);
    }));
    $$('[data-del]', box).forEach((b) => b.addEventListener('click', () => {
      const c = list.find((x) => x.id === Number(b.dataset.del));
      confirmModal('Удалить автомобиль?', `${c.brand} ${c.model} (${c.license_plate}) будет удалён. Удаление невозможно, если по автомобилю есть заказы.`, async () => {
        await API.del(`/cars/${c.id}`);
        toast('Автомобиль удалён');
        load();
      });
    }));
  };

  $('#car-search-btn').addEventListener('click', () => { state.carSearch = $('#car-search').value.trim(); load(); });
  $('#car-search').addEventListener('keydown', (e) => { if (e.key === 'Enter') { state.carSearch = $('#car-search').value.trim(); load(); } });
  $('#car-add')?.addEventListener('click', () => openCarModal(null, load));
  load();
}

function openCarModal(car, onSaved) {
  const editing = !!car;
  const clients = state.caches.clients || [];
  openModal(`
    <div class="modal-head"><h3>${editing ? 'Редактирование автомобиля' : 'Новый автомобиль'}</h3><button class="modal-close">✕</button></div>
    <div class="modal-body">
      <div class="form-grid">
        <label class="field2 span-2">Владелец *
          <select id="crm-client">${clients.map((c) => `<option value="${c.id}" ${car && car.client_id === c.id ? 'selected' : ''}>${esc(c.full_name)} — ${esc(c.phone)}</option>`).join('')}</select>
        </label>
        <label class="field2">Марка *
          <input id="crm-brand" type="text" maxlength="60" value="${esc(car?.brand || '')}" placeholder="Lada">
        </label>
        <label class="field2">Модель *
          <input id="crm-model" type="text" maxlength="60" value="${esc(car?.model || '')}" placeholder="Vesta">
        </label>
        <label class="field2">Год выпуска *
          <input id="crm-year" type="number" min="1950" max="2030" value="${car?.year || 2020}">
        </label>
        <label class="field2">Госномер *
          <input id="crm-plate" type="text" maxlength="12" value="${esc(car?.license_plate || '')}" placeholder="А123ВС96" style="text-transform:uppercase">
        </label>
        <label class="field2">VIN
          <input id="crm-vin" type="text" maxlength="17" value="${esc(car?.vin || '')}" placeholder="17 символов (необязательно)" style="text-transform:uppercase">
        </label>
        <label class="field2">Пробег, км
          <input id="crm-mileage" type="number" min="0" value="${car?.mileage ?? ''}" placeholder="Например: 45000">
        </label>
      </div>
      <div id="crm-error" class="form-error" hidden style="margin-top:12px"></div>
    </div>
    <div class="modal-foot">
      <button class="btn" id="crm-cancel">Отмена</button>
      <button class="btn btn-primary" id="crm-save">${editing ? 'Сохранить' : 'Добавить'}</button>
    </div>`, {
    onMount(overlay, close) {
      const errBox = $('#crm-error', overlay);
      const showErr = (m) => { errBox.textContent = m; errBox.hidden = false; };
      $('#crm-cancel', overlay).addEventListener('click', close);
      $('#crm-save', overlay).addEventListener('click', async () => {
        errBox.hidden = true;
        const payload = {
          client_id: Number($('#crm-client', overlay).value),
          brand: $('#crm-brand', overlay).value.trim(),
          model: $('#crm-model', overlay).value.trim(),
          year: Number($('#crm-year', overlay).value),
          license_plate: $('#crm-plate', overlay).value.trim().toUpperCase(),
          vin: $('#crm-vin', overlay).value.trim().toUpperCase() || null,
          mileage: $('#crm-mileage', overlay).value === '' ? null : Number($('#crm-mileage', overlay).value),
        };
        if (!payload.brand) return showErr('Укажите марку автомобиля');
        if (!payload.model) return showErr('Укажите модель автомобиля');
        if (!(payload.year >= 1950 && payload.year <= 2030)) return showErr('Год выпуска должен быть в диапазоне 1950–2030');
        if (!payload.license_plate) return showErr('Укажите госномер');
        if (payload.vin && !/^[A-HJ-NPR-Z0-9]{17}$/.test(payload.vin)) return showErr('VIN должен состоять из 17 латинских букв и цифр (без I, O, Q)');
        if (payload.mileage != null && payload.mileage < 0) return showErr('Пробег не может быть отрицательным');
        try {
          if (editing) { await API.put(`/cars/${car.id}`, payload); toast('Автомобиль сохранён'); }
          else { await API.post('/cars', payload); toast('Автомобиль добавлен'); }
          close(); onSaved && onSaved();
        } catch (e) { showErr(e.message); }
      });
    },
  });
}

/* ============================================================
   УСЛУГИ
   ============================================================ */
async function renderServices() {
  const view = $('#view');
  const f = state.serviceSearch || '';
  view.innerHTML = `
    <div class="toolbar">
      <label class="field search-wide">Поиск по названию или описанию
        <input id="sv-search" type="text" value="${esc(f)}" placeholder="Например: масла">
      </label>
      <button class="btn" id="sv-search-btn">Найти</button>
      <div class="spacer"></div>
      ${canManage() ? '<button class="btn btn-primary" id="sv-add">＋ Добавить услугу</button>' : ''}
    </div>
    <div id="sv-table"></div>`;

  const load = async () => {
    const box = $('#sv-table');
    const list = await API.get('/services' + API.qs({ search: state.serviceSearch || '' }));
    state.caches.services = null;
    box.innerHTML = `
      <div class="table-wrap">
        <table class="data">
          <thead><tr><th>Услуга</th><th>Описание</th><th class="num">Цена</th><th class="num">Длительность</th><th>Статус</th><th></th></tr></thead>
          <tbody>
            ${list.map((s) => `<tr>
              <td class="cell-main">${esc(s.name)}</td>
              <td class="cell-sub" style="max-width:340px">${esc(s.description || '—')}</td>
              <td class="num"><b>${money(s.price)}</b></td>
              <td class="num">${s.duration_min} мин</td>
              <td>${s.is_active ? '<span class="badge badge-ok">Активна</span>' : '<span class="badge badge-archive">Архив</span>'}</td>
              <td><div class="row-actions">
                ${canManage() ? `<button class="btn btn-sm" data-edit="${s.id}" title="Изменить">✏️</button>` : ''}
                ${isAdmin() ? `<button class="btn btn-sm btn-danger" data-del="${s.id}" title="Удалить / в архив">🗑</button>` : ''}
              </div></td>
            </tr>`).join('') || '<tr><td colspan="6" class="empty-row">Услуги не найдены</td></tr>'}
          </tbody>
        </table>
      </div>
      <p class="muted mt8">Всего услуг: ${list.length}</p>`;

    $$('[data-edit]', box).forEach((b) => b.addEventListener('click', () => openServiceModal(list.find((x) => x.id === Number(b.dataset.edit)), load)));
    $$('[data-del]', box).forEach((b) => b.addEventListener('click', () => {
      const s = list.find((x) => x.id === Number(b.dataset.del));
      confirmModal('Удалить услугу?', `Услуга «${s.name}» будет удалена. Если она используется в заказах — она будет перенесена в архив.`, async () => {
        const res = await API.del(`/services/${s.id}`);
        toast(res.soft ? res.message : 'Услуга удалена');
        load();
      });
    }));
  };

  $('#sv-search-btn').addEventListener('click', () => { state.serviceSearch = $('#sv-search').value.trim(); load(); });
  $('#sv-search').addEventListener('keydown', (e) => { if (e.key === 'Enter') { state.serviceSearch = $('#sv-search').value.trim(); load(); } });
  $('#sv-add')?.addEventListener('click', () => openServiceModal(null, load));
  load();
}

function openServiceModal(service, onSaved) {
  const editing = !!service;
  openModal(`
    <div class="modal-head"><h3>${editing ? 'Редактирование услуги' : 'Новая услуга'}</h3><button class="modal-close">✕</button></div>
    <div class="modal-body">
      <div class="form-grid">
        <label class="field2 span-2">Название *
          <input id="sm-name" type="text" maxlength="150" value="${esc(service?.name || '')}" placeholder="Например: Замена масла двигателя">
        </label>
        <label class="field2">Стоимость, ₽ *
          <input id="sm-price" type="number" min="0" step="0.01" value="${service?.price ?? ''}" placeholder="1500">
        </label>
        <label class="field2">Длительность, мин *
          <input id="sm-duration" type="number" min="5" step="5" value="${service?.duration_min ?? 60}">
        </label>
        <label class="field2 span-2">Описание
          <textarea id="sm-desc" maxlength="2000" placeholder="Что входит в услугу">${esc(service?.description || '')}</textarea>
        </label>
        <label class="check-row span-2 checkbox-row">
          <input id="sm-active" type="checkbox" ${service ? (service.is_active ? 'checked' : '') : 'checked'}> Услуга активна (отображается в прайсе)
        </label>
      </div>
      <div id="sm-error" class="form-error" hidden style="margin-top:12px"></div>
    </div>
    <div class="modal-foot">
      <button class="btn" id="sm-cancel">Отмена</button>
      <button class="btn btn-primary" id="sm-save">${editing ? 'Сохранить' : 'Добавить'}</button>
    </div>`, {
    onMount(overlay, close) {
      const errBox = $('#sm-error', overlay);
      const showErr = (m) => { errBox.textContent = m; errBox.hidden = false; };
      $('#sm-cancel', overlay).addEventListener('click', close);
      $('#sm-save', overlay).addEventListener('click', async () => {
        errBox.hidden = true;
        const payload = {
          name: $('#sm-name', overlay).value.trim(),
          description: $('#sm-desc', overlay).value.trim() || null,
          price: Number($('#sm-price', overlay).value),
          duration_min: Number($('#sm-duration', overlay).value),
          is_active: $('#sm-active', overlay).checked,
        };
        if (payload.name.length < 2) return showErr('Укажите название услуги');
        if (!(payload.price >= 0)) return showErr('Стоимость должна быть числом ≥ 0');
        if (!(payload.duration_min >= 5)) return showErr('Длительность должна быть не меньше 5 минут');
        try {
          if (editing) { await API.put(`/services/${service.id}`, payload); toast('Услуга сохранена'); }
          else { await API.post('/services', payload); toast('Услуга добавлена'); }
          close(); onSaved && onSaved();
        } catch (e) { showErr(e.message); }
      });
    },
  });
}

/* ============================================================
   ЗАПЧАСТИ
   ============================================================ */
async function renderParts() {
  const view = $('#view');
  const f = state.partSearch || '';
  const lowOnly = state.lowFilters?.low_stock ? true : false;
  view.innerHTML = `
    <div class="toolbar">
      <label class="field search-wide">Поиск (артикул, наименование)
        <input id="pt-search" type="text" value="${esc(f)}" placeholder="Например: OIL или фильтр">
      </label>
      <label class="checkbox-row" style="padding-bottom:9px">
        <input id="pt-low" type="checkbox" ${lowOnly ? 'checked' : ''}> Только с низким остатком
      </label>
      <button class="btn" id="pt-search-btn">Найти</button>
      <div class="spacer"></div>
      ${canManage() ? '<button class="btn btn-primary" id="pt-add">＋ Добавить запчасть</button>' : ''}
    </div>
    <div id="pt-table"></div>`;

  const load = async () => {
    const box = $('#pt-table');
    const list = await API.get('/parts' + API.qs({ search: state.partSearch || '', low_stock: state.lowFilters?.low_stock ? 1 : '' }));
    state.caches.parts = null;
    box.innerHTML = `
      <div class="table-wrap">
        <table class="data">
          <thead><tr><th>Артикул</th><th>Наименование</th><th class="num">Цена</th><th class="num">Остаток</th><th class="num">Мин. остаток</th><th>Статус</th><th></th></tr></thead>
          <tbody>
            ${list.map((p) => `<tr>
              <td class="cell-sub">${esc(p.article)}</td>
              <td class="cell-main">${esc(p.name)}</td>
              <td class="num"><b>${money(p.price)}</b></td>
              <td class="num">${p.is_low ? `<span class="badge badge-low">${p.stock_quantity} ${esc(p.unit)}</span>` : `<span class="badge badge-ok">${p.stock_quantity} ${esc(p.unit)}</span>`}</td>
              <td class="num muted">${p.min_stock}</td>
              <td>${p.is_active ? '<span class="badge badge-ok">Активна</span>' : '<span class="badge badge-archive">Архив</span>'}</td>
              <td><div class="row-actions">
                ${canManage() ? `<button class="btn btn-sm" data-refill="${p.id}" title="Пополнить остаток">＋</button>` : ''}
                ${canManage() ? `<button class="btn btn-sm" data-edit="${p.id}" title="Изменить">✏️</button>` : ''}
                ${isAdmin() ? `<button class="btn btn-sm btn-danger" data-del="${p.id}" title="Удалить / в архив">🗑</button>` : ''}
              </div></td>
            </tr>`).join('') || '<tr><td colspan="7" class="empty-row">Запчасти не найдены</td></tr>'}
          </tbody>
        </table>
      </div>
      <p class="muted mt8">Всего позиций: ${list.length}${list.filter((p) => p.is_low).length ? ` · <span style="color:var(--red)">ниже минимума: ${list.filter((p) => p.is_low).length}</span>` : ''}</p>`;

    $$('[data-edit]', box).forEach((b) => b.addEventListener('click', () => openPartModal(list.find((x) => x.id === Number(b.dataset.edit)), load)));
    $$('[data-refill]', box).forEach((b) => b.addEventListener('click', () => {
      const p = list.find((x) => x.id === Number(b.dataset.refill));
      openRefillModal(p.id, p.name, () => { load(); refreshLowStock(); });
    }));
    $$('[data-del]', box).forEach((b) => b.addEventListener('click', () => {
      const p = list.find((x) => x.id === Number(b.dataset.del));
      confirmModal('Удалить запчасть?', `Запчасть «${p.name}» будет удалена. Если она используется в заказах — она будет перенесена в архив.`, async () => {
        const res = await API.del(`/parts/${p.id}`);
        toast(res.soft ? res.message : 'Запчасть удалена');
        refreshLowStock();
        load();
      });
    }));
  };

  $('#pt-search-btn').addEventListener('click', () => { state.partSearch = $('#pt-search').value.trim(); load(); });
  $('#pt-search').addEventListener('keydown', (e) => { if (e.key === 'Enter') { state.partSearch = $('#pt-search').value.trim(); load(); } });
  $('#pt-low').addEventListener('change', (e) => {
    state.lowFilters = { low_stock: e.target.checked };
    load();
  });
  $('#pt-add')?.addEventListener('click', () => openPartModal(null, load));
  load();
}

function openPartModal(part, onSaved) {
  const editing = !!part;
  openModal(`
    <div class="modal-head"><h3>${editing ? 'Редактирование запчасти' : 'Новая запчасть'}</h3><button class="modal-close">✕</button></div>
    <div class="modal-body">
      <div class="form-grid">
        <label class="field2">Артикул *
          <input id="pm-article" type="text" maxlength="40" value="${esc(part?.article || '')}" placeholder="OIL-5W40-4L" style="text-transform:uppercase">
        </label>
        <label class="field2">Единица измерения
          <input id="pm-unit" type="text" maxlength="20" value="${esc(part?.unit || 'шт')}" placeholder="шт / л / компл">
        </label>
        <label class="field2 span-2">Наименование *
          <input id="pm-name" type="text" maxlength="150" value="${esc(part?.name || '')}" placeholder="Масло моторное 5W-40, 4 л">
        </label>
        <label class="field2">Цена, ₽ *
          <input id="pm-price" type="number" min="0" step="0.01" value="${part?.price ?? ''}" placeholder="3200">
        </label>
        <label class="field2">Остаток на складе *
          <input id="pm-stock" type="number" min="0" step="1" value="${part?.stock_quantity ?? 0}">
        </label>
        <label class="field2">Минимальный остаток *
          <input id="pm-min" type="number" min="0" step="1" value="${part?.min_stock ?? 0}">
          <span class="hint">При остатке ≤ этого значения появится уведомление</span>
        </label>
        <label class="field2" style="justify-content:flex-end">
          <span class="checkbox-row"><input id="pm-active" type="checkbox" ${part ? (part.is_active ? 'checked' : '') : 'checked'}> Активна</span>
        </label>
      </div>
      <div id="pm-error" class="form-error" hidden style="margin-top:12px"></div>
    </div>
    <div class="modal-foot">
      <button class="btn" id="pm-cancel">Отмена</button>
      <button class="btn btn-primary" id="pm-save">${editing ? 'Сохранить' : 'Добавить'}</button>
    </div>`, {
    onMount(overlay, close) {
      const errBox = $('#pm-error', overlay);
      const showErr = (m) => { errBox.textContent = m; errBox.hidden = false; };
      $('#pm-cancel', overlay).addEventListener('click', close);
      $('#pm-save', overlay).addEventListener('click', async () => {
        errBox.hidden = true;
        const payload = {
          article: $('#pm-article', overlay).value.trim().toUpperCase(),
          name: $('#pm-name', overlay).value.trim(),
          unit: $('#pm-unit', overlay).value.trim() || 'шт',
          price: Number($('#pm-price', overlay).value),
          stock_quantity: Number($('#pm-stock', overlay).value),
          min_stock: Number($('#pm-min', overlay).value),
          is_active: $('#pm-active', overlay).checked,
        };
        if (payload.article.length < 2) return showErr('Укажите артикул (не короче 2 символов)');
        if (payload.name.length < 2) return showErr('Укажите наименование');
        if (!(payload.price >= 0)) return showErr('Цена должна быть числом ≥ 0');
        if (!(Number.isInteger(payload.stock_quantity) && payload.stock_quantity >= 0)) return showErr('Остаток должен быть целым числом ≥ 0');
        if (!(Number.isInteger(payload.min_stock) && payload.min_stock >= 0)) return showErr('Минимальный остаток должен быть целым числом ≥ 0');
        try {
          if (editing) { await API.put(`/parts/${part.id}`, payload); toast('Запчасть сохранена'); }
          else { await API.post('/parts', payload); toast('Запчасть добавлена'); }
          close(); await refreshLowStock(); onSaved && onSaved();
        } catch (e) { showErr(e.message); }
      });
    },
  });
}

function openRefillModal(partId, partName, onDone) {
  openModal(`
    <div class="modal-head"><h3>Пополнение остатка</h3><button class="modal-close">✕</button></div>
    <div class="modal-body">
      <p class="muted" style="margin-bottom:12px">Запчасть: <b style="color:var(--text)">${esc(partName)}</b></p>
      <label class="field2">Количество (приход на склад) *
        <input id="rf-qty" type="number" min="1" step="1" value="10">
      </label>
      <div class="flex mt8">
        <button class="btn btn-sm rf-quick" data-q="5">+5</button>
        <button class="btn btn-sm rf-quick" data-q="10">+10</button>
        <button class="btn btn-sm rf-quick" data-q="50">+50</button>
      </div>
      <div id="rf-error" class="form-error" hidden style="margin-top:12px"></div>
    </div>
    <div class="modal-foot">
      <button class="btn" id="rf-cancel">Отмена</button>
      <button class="btn btn-primary" id="rf-save">Пополнить</button>
    </div>`, {
    size: 'modal-sm',
    onMount(overlay, close) {
      const errBox = $('#rf-error', overlay);
      $$('.rf-quick', overlay).forEach((b) => b.addEventListener('click', () => { $('#rf-qty', overlay).value = b.dataset.q; }));
      $('#rf-cancel', overlay).addEventListener('click', close);
      $('#rf-save', overlay).addEventListener('click', async () => {
        errBox.hidden = true;
        const qty = Number($('#rf-qty', overlay).value);
        if (!Number.isInteger(qty) || qty < 1) { errBox.textContent = 'Количество должно быть целым числом ≥ 1'; errBox.hidden = false; return; }
        try {
          const res = await API.post(`/parts/${partId}/refill`, { quantity: qty });
          toast(`Остаток пополнен: теперь ${res.stock_quantity} ${res.unit}`);
          close(); await refreshLowStock(); onDone && onDone();
        } catch (e) { errBox.textContent = e.message; errBox.hidden = false; }
      });
    },
  });
}

/* ============================================================
   МАСТЕРА
   ============================================================ */
async function renderMasters() {
  const view = $('#view');
  const f = state.masterSearch || '';
  view.innerHTML = `
    <div class="toolbar">
      <label class="field search-wide">Поиск (ФИО, специализация, телефон)
        <input id="ms-search" type="text" value="${esc(f)}" placeholder="Например: электрика">
      </label>
      <button class="btn" id="ms-search-btn">Найти</button>
      <div class="spacer"></div>
      ${canManage() ? '<button class="btn btn-primary" id="ms-add">＋ Добавить мастера</button>' : ''}
    </div>
    <div id="ms-table"></div>`;

  const load = async () => {
    const box = $('#ms-table');
    const list = await API.get('/masters' + API.qs({ search: state.masterSearch || '' }));
    state.caches.masters = null;
    box.innerHTML = `
      <div class="table-wrap">
        <table class="data">
          <thead><tr><th>ФИО</th><th>Специализация</th><th>Телефон</th><th>Принят</th><th class="num">Заказы</th><th>Статус</th><th></th></tr></thead>
          <tbody>
            ${list.map((m) => `<tr>
              <td class="cell-main">${esc(m.full_name)}</td>
              <td>${esc(m.specialization)}</td>
              <td>${esc(m.phone || '—')}</td>
              <td>${fmtD(m.hire_date)}</td>
              <td class="num">${m.orders_count}</td>
              <td>${m.is_active ? '<span class="badge badge-ok">Работает</span>' : '<span class="badge badge-archive">Неактивен</span>'}</td>
              <td><div class="row-actions">
                ${canManage() ? `<button class="btn btn-sm" data-edit="${m.id}" title="Изменить">✏️</button>` : ''}
                ${isAdmin() ? `<button class="btn btn-sm btn-danger" data-del="${m.id}" title="Удалить / деактивировать">🗑</button>` : ''}
              </div></td>
            </tr>`).join('') || '<tr><td colspan="7" class="empty-row">Мастера не найдены</td></tr>'}
          </tbody>
        </table>
      </div>
      <p class="muted mt8">Всего мастеров: ${list.length}</p>`;

    $$('[data-edit]', box).forEach((b) => b.addEventListener('click', () => openMasterModal(list.find((x) => x.id === Number(b.dataset.edit)), load)));
    $$('[data-del]', box).forEach((b) => b.addEventListener('click', () => {
      const m = list.find((x) => x.id === Number(b.dataset.del));
      confirmModal('Удалить мастера?', `Мастер «${m.full_name}» будет удалён. Если на него есть заказы — он будет деактивирован.`, async () => {
        const res = await API.del(`/masters/${m.id}`);
        toast(res.soft ? res.message : 'Мастер удалён');
        load();
      });
    }));
  };

  $('#ms-search-btn').addEventListener('click', () => { state.masterSearch = $('#ms-search').value.trim(); load(); });
  $('#ms-search').addEventListener('keydown', (e) => { if (e.key === 'Enter') { state.masterSearch = $('#ms-search').value.trim(); load(); } });
  $('#ms-add')?.addEventListener('click', () => openMasterModal(null, load));
  load();
}

function openMasterModal(master, onSaved) {
  const editing = !!master;
  openModal(`
    <div class="modal-head"><h3>${editing ? 'Редактирование мастера' : 'Новый мастер'}</h3><button class="modal-close">✕</button></div>
    <div class="modal-body">
      <div class="form-grid">
        <label class="field2 span-2">ФИО *
          <input id="mm-name" type="text" maxlength="150" value="${esc(master?.full_name || '')}" placeholder="Петров Иван Сергеевич">
        </label>
        <label class="field2 span-2">Специализация *
          <input id="mm-spec" type="text" maxlength="120" value="${esc(master?.specialization || '')}" placeholder="Двигатель, трансмиссия">
        </label>
        <label class="field2">Телефон
          <input id="mm-phone" type="text" maxlength="20" value="${esc(master?.phone || '')}" placeholder="+7 912 000-11-22">
        </label>
        <label class="field2">Дата приёма
          <input id="mm-hire" type="date" value="${master?.hire_date ? String(master.hire_date).slice(0, 10) : todayISO()}">
        </label>
        <label class="field2 span-2 checkbox-row">
          <input id="mm-active" type="checkbox" ${master ? (master.is_active ? 'checked' : '') : 'checked'}> Работает (активен)
        </label>
      </div>
      <div id="mm-error" class="form-error" hidden style="margin-top:12px"></div>
    </div>
    <div class="modal-foot">
      <button class="btn" id="mm-cancel">Отмена</button>
      <button class="btn btn-primary" id="mm-save">${editing ? 'Сохранить' : 'Добавить'}</button>
    </div>`, {
    onMount(overlay, close) {
      const errBox = $('#mm-error', overlay);
      const showErr = (m) => { errBox.textContent = m; errBox.hidden = false; };
      $('#mm-cancel', overlay).addEventListener('click', close);
      $('#mm-save', overlay).addEventListener('click', async () => {
        errBox.hidden = true;
        const payload = {
          full_name: $('#mm-name', overlay).value.trim(),
          specialization: $('#mm-spec', overlay).value.trim(),
          phone: $('#mm-phone', overlay).value.trim() || null,
          hire_date: $('#mm-hire', overlay).value || null,
          is_active: $('#mm-active', overlay).checked,
        };
        if (payload.full_name.length < 3) return showErr('Укажите ФИО мастера (не короче 3 символов)');
        if (payload.specialization.length < 2) return showErr('Укажите специализацию');
        try {
          if (editing) { await API.put(`/masters/${master.id}`, payload); toast('Данные мастера сохранены'); }
          else { await API.post('/masters', payload); toast('Мастер добавлен'); }
          close(); onSaved && onSaved();
        } catch (e) { showErr(e.message); }
      });
    },
  });
}

/* ============================================================
   ИНИЦИАЛИЗАЦИЯ
   ============================================================ */
document.addEventListener('DOMContentLoaded', async () => {
  initLoginScreen();

  // Навигация (без изменения location — безопасно для sandbox-iframe)
  $$('.nav-item').forEach((item) => item.addEventListener('click', (e) => {
    e.preventDefault();
    navigate(item.dataset.view);
  }));

  $('#logout-btn').addEventListener('click', showLoginScreen);

  $('#refresh-btn').addEventListener('click', () => {
    state.caches = { clients: null, cars: null, services: null, parts: null, masters: null };
    refreshLowStock();
    navigate(state.view);
    toast('Данные обновлены', 'info');
  });

  // Если сессия истекла — возвращаем на экран входа без перезагрузки страницы
  API.onUnauthorized = showLoginScreen;

  // Автовход по сохранённому токену
  if (API.token) {
    try {
      state.user = await API.get('/auth/me');
      API.user = state.user;
      enterApp();
    } catch (e) {
      API.token = ''; API.user = '';
      state.user = null;
    }
  }
});
