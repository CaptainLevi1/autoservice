# Автосервис — автоматизация учёта заказ-нарядов

**Курсовой проект по МДК.02.01 «Технология разработки программного обеспечения»**
**Вариант 1. Автосервис**

## Состав проекта

| Компонент | Технологии | Папка |
|---|---|---|
| Фронтенд (SPA) | HTML5, CSS3, JavaScript (без фреймворков) | `frontend/` |
| Бэкенд (REST API) | Node.js, Express, JWT, bcrypt | `backend/` |
| База данных | PostgreSQL (3НФ, 10 таблиц, триггеры) | `database/` |

## Реализованные требования варианта

- **Сущности:** Клиенты, Автомобили, Услуги, Заказы, Мастера, Запчасти (+ Пользователи, Роли, позиции заказов).
- **Оформление заказа на ремонт** с выбором автомобиля, мастера и перечня услуг и запчастей.
- **Расчёт итоговой стоимости** (услуги + запчасти) — автоматический, триггерами PostgreSQL.
- **Поиск и фильтрация заказов** по клиенту, госномеру, дате, статусу и мастеру.
- **Уведомление о низком остатке запчастей** (бейдж, баннер и предупреждение в интерфейсе).
- **Ролевая модель:** регистрация, авторизация (JWT), роли: администратор, менеджер сервиса, мастер.
- **CRUD** для всех справочников, **валидация ввода** на клиенте и сервере, обработка ошибок.
- **Автоматическое списание/возврат запчастей** со склада при добавлении/удалении из заказа.

## Структура проекта

```
autoservice/
├── backend/
│   ├── .env                  # параметры подключения к БД (порт, пароль и т.д.)
│   ├── package.json
│   └── src/
│       ├── server.js         # точка входа Express + раздача frontend
│       ├── db.js             # пул соединений PostgreSQL
│       ├── validate.js       # серверная валидация
│       ├── middleware/auth.js# JWT, проверка ролей
│       └── routes/           # auth, clients, cars, masters, services, parts, orders, dashboard
├── frontend/
│   ├── index.html
│   ├── css/style.css
│   └── js/ api.js, app.js
└── database/
    ├── schema.sql            # БД + таблицы + триггеры (psql)
    ├── seed.sql              # демо-данные (psql)
    ├── pgadmin_01_tables.sql # то же для pgAdmin Query Tool (шаг 1)
    ├── pgadmin_02_seed.sql   # то же для pgAdmin Query Tool (шаг 2)
    └── autoservice_backup.dump # готовая резервная копия (restore через pgAdmin)
```

## Схема базы данных (3НФ)

```
roles 1─∞ users
clients 1─∞ cars 1─∞ orders ∞─1 masters
orders 1─∞ order_services ∞─1 services
orders 1─∞ order_parts    ∞─1 parts
```

| Таблица | Назначение | Ключевые поля |
|---|---|---|
| `roles` | справочник ролей | code, name |
| `users` | пользователи системы | login, password_hash (bcrypt), full_name, role_id |
| `clients` | клиенты | full_name, phone (UNIQUE, CHECK), email, address |
| `cars` | автомобили | client_id → clients, brand, model, year, license_plate (UNIQUE), vin, mileage |
| `masters` | мастера | full_name, specialization, phone, hire_date, is_active |
| `services` | прайс-лист услуг | name (UNIQUE), price, duration_min, is_active |
| `parts` | запчасти (склад) | article (UNIQUE), name, price, stock_quantity, min_stock |
| `orders` | заказ-наряды | order_number (UNIQUE), client_id, car_id, master_id, status (CHECK), total_price |
| `order_services` | услуги в заказе | order_id, service_id, quantity, price_at |
| `order_parts` | запчасти в заказе | order_id, part_id, quantity, price_at |

**Триггеры:**
- `recalc_order_total` — пересчёт `orders.total_price` при любых изменениях `order_services` / `order_parts`;
- `part_stock_adjust` — списание остатка при добавлении запчасти в заказ и возврат при удалении.

**Ограничения целостности:** внешние ключи (`ON DELETE RESTRICT/SET NULL/CASCADE`), `CHECK` на сумму, количество, год выпуска и формат телефона.

---

## Запуск проекта (3 шага)

### Шаг 1. Создать базу данных в pgAdmin 4

**Вариант А — через Query Tool (рекомендуется):**

1. Откройте pgAdmin 4 → подключитесь к серверу PostgreSQL.
2. Правой кнопкой на **Databases** → **Create → Database...**
   - Database: `autoservice`
   - Encoding: `UTF8`
   - нажмите **Save**.
3. Выберите БД `autoservice` → меню **Tools → Query Tool**.
4. Откройте файл `database/pgadmin_01_tables.sql`, нажмите **F5 (Execute)** — создадутся все таблицы, индексы и триггеры.
5. Откройте файл `database/pgadmin_02_seed.sql`, нажмите **F5** — загрузятся демо-данные.

**Вариант Б — восстановление из дампа:**
правой кнопкой на БД `autoservice` → **Restore...** → выберите файл `database/autoservice_backup.dump` → **Restore**.

**Вариант В — через терминал:**
```bash
psql -U postgres -f database/schema.sql     # создаст БД и все таблицы
psql -U postgres -d autoservice -f database/seed.sql
```

### Шаг 2. Настроить подключение к БД

В файле `backend/.env` укажите свои параметры PostgreSQL:

```env
PORT=3000
PGHOST=localhost
PGPORT=5432          # ← ваш порт PostgreSQL
PGUSER=postgres      # ← ваш пользователь
PGPASSWORD=postgres  # ← ваш пароль
PGDATABASE=autoservice
JWT_SECRET=autoservice-secret-key
JWT_EXPIRES=12h
```

### Шаг 3. Установить зависимости и запустить

```bash
cd backend
npm install
npm start
```

Откройте в браузере: **http://localhost:3000**

## Учётные записи (демо-данные)

| Логин | Пароль | Роль | Права |
|---|---|---|---|
| `admin` | `admin123` | Администратор | всё: CRUD, удаление, статусы |
| `manager` | `manager123` | Менеджер сервиса | заказы и справочники: добавление/редактирование |
| `master` | `master123` | Мастер | просмотр, изменение статуса своих заказов |

На экране входа работает вкладка **«Регистрация»** — новые пользователи создаются с ролями «Мастер» или «Менеджер».

## Основные сценарии работы

1. **Оформление заказа:** раздел «Заказы» → «＋ Новый заказ» → выбрать клиента и его автомобиль, мастера, добавить услуги и запчасти (количество, цены и сумма пересчитываются автоматически) → «Оформить заказ».
   - При добавлении запчастей остаток на складе списывается автоматически; если остатка не хватает — появится сообщение об ошибке.
2. **Поиск и фильтрация заказов:** по номеру, клиенту, госномеру, марке/модели, статусу, диапазону дат, мастеру.
3. **Низкий остаток:** при остатке запчасти ≤ минимального появляется красный бейдж на разделе «Запчасти», баннер в шапке и предупреждение при входе; кнопка «Пополнить» увеличивает остаток.
4. **Частичное редактирование заказа:** изменить статус, мастера, описание; состав услуг/запчастей можно менять до выполнения заказа.
5. **Удаление заказа** (администратор) автоматически возвращает запчасти на склад.

## REST API (кратко)

| Метод | Маршрут | Описание | Доступ |
|---|---|---|---|
| POST | `/api/auth/login` | вход, выдача JWT | все |
| POST | `/api/auth/register` | регистрация | все |
| GET | `/api/auth/me` | текущий пользователь | по токену |
| GET/POST/PUT/DELETE | `/api/clients[/:id]` | клиенты (CRUD) | admin, manager |
| GET/POST/PUT/DELETE | `/api/cars[/:id]` | автомобили (CRUD) | admin, manager |
| GET/POST/PUT/DELETE | `/api/masters[/:id]` | мастера (CRUD) | admin, manager |
| GET/POST/PUT/DELETE | `/api/services[/:id]` | услуги (CRUD) | admin, manager |
| GET/POST/PUT/DELETE | `/api/parts[/:id]` | запчасти (CRUD) | admin, manager |
| POST | `/api/parts/:id/refill` | пополнение остатка | admin, manager |
| GET/POST/PUT/DELETE | `/api/orders[/:id]` | заказы (поиск, фильтры, CRUD) | admin, manager, master (статус) |
| PUT | `/api/orders/:id/services`, `/api/orders/:id/parts` | замена состава заказа | admin, manager |
| GET | `/api/dashboard/summary` | сводка + низкий остаток | любой авторизованный |

Примеры запросов к API:

```bash
# вход
curl -X POST http://localhost:3000/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{"login":"admin","password":"admin123"}'

# поиск заказов по госномеру и статусу
curl "http://localhost:3000/api/orders?search=А123ВС96&status=done" \
  -H "Authorization: Bearer <TOKEN>"
```

## Примечания для защиты

- **Нормализация:** справочники (`roles`, `services`, `parts`, `masters`) вынесены отдельно; в `orders` хранятся только внешние ключи; в позициях заказа фиксируется цена на момент оформления (`price_at`) — устранены транзитивные зависимости.
- **Итоговая стоимость** заказа не вводится вручную — её всегда пересчитывает триггер БД, поэтому данные не могут разойтись.
- **Валидация** выполняется дважды: в браузере (немедленные сообщения в формах) и на сервере (HTTP 400 с текстом ошибки), а ограничения БД (`CHECK`, `UNIQUE`, внешние ключи) — третий рубеж защиты.
- **Ошибки БД** перехватываются централизованным обработчиком Express и возвращаются понятным текстом (например, «Невозможно удалить клиента: у него 2 заказа»).
