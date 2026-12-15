-- ============================================================================
--  КУРСОВОЙ ПРОЕКТ (ТРПО, Вариант 1 «Автосервис»)
--  База данных «autoservice» для PostgreSQL (нормализация до 3НФ)
--  Запуск: psql -U postgres -f database/schema.sql
-- ============================================================================

DROP DATABASE IF EXISTS autoservice WITH (FORCE);
CREATE DATABASE autoservice ENCODING 'UTF8';

\connect autoservice

-- ----------------------------------------------------------------------------
-- Справочник ролей пользователей
-- ----------------------------------------------------------------------------
CREATE TABLE roles (
    id          SERIAL PRIMARY KEY,
    code        VARCHAR(20)  NOT NULL UNIQUE,          -- admin / manager / mechanic
    name        VARCHAR(60)  NOT NULL UNIQUE
);

-- ----------------------------------------------------------------------------
-- Пользователи системы (авторизация, ролевая модель)
-- ----------------------------------------------------------------------------
CREATE TABLE users (
    id            SERIAL PRIMARY KEY,
    login         VARCHAR(50)  NOT NULL UNIQUE,
    password_hash VARCHAR(100) NOT NULL,
    full_name     VARCHAR(150) NOT NULL,
    role_id       INTEGER      NOT NULL REFERENCES roles(id),
    is_active     BOOLEAN      NOT NULL DEFAULT TRUE,
    created_at    TIMESTAMPTZ  NOT NULL DEFAULT now()
);

-- ----------------------------------------------------------------------------
-- Клиенты
-- ----------------------------------------------------------------------------
CREATE TABLE clients (
    id          SERIAL PRIMARY KEY,
    full_name   VARCHAR(150) NOT NULL,
    phone       VARCHAR(20)  NOT NULL UNIQUE,
    email       VARCHAR(100),
    address     VARCHAR(200),
    created_at  TIMESTAMPTZ  NOT NULL DEFAULT now(),
    CONSTRAINT chk_clients_phone CHECK (phone ~ '^\+?[0-9\s\-()]{7,20}$')
);

-- ----------------------------------------------------------------------------
-- Автомобили клиентов
-- ----------------------------------------------------------------------------
CREATE TABLE cars (
    id            SERIAL PRIMARY KEY,
    client_id     INTEGER      NOT NULL REFERENCES clients(id) ON DELETE RESTRICT,
    brand         VARCHAR(60)  NOT NULL,
    model         VARCHAR(60)  NOT NULL,
    year          SMALLINT     NOT NULL CHECK (year BETWEEN 1950 AND 2030),
    license_plate VARCHAR(12)  NOT NULL UNIQUE,
    vin           VARCHAR(17)  UNIQUE,
    mileage       INTEGER      CHECK (mileage >= 0)
);
CREATE INDEX idx_cars_client ON cars(client_id);

-- ----------------------------------------------------------------------------
-- Мастера
-- ----------------------------------------------------------------------------
CREATE TABLE masters (
    id               SERIAL PRIMARY KEY,
    full_name        VARCHAR(150) NOT NULL,
    specialization   VARCHAR(120) NOT NULL,
    phone            VARCHAR(20),
    hire_date        DATE         NOT NULL DEFAULT CURRENT_DATE,
    is_active        BOOLEAN      NOT NULL DEFAULT TRUE
);

-- ----------------------------------------------------------------------------
-- Услуги (прайс-лист)
-- ----------------------------------------------------------------------------
CREATE TABLE services (
    id           SERIAL PRIMARY KEY,
    name         VARCHAR(150)   NOT NULL UNIQUE,
    description  TEXT,
    price        NUMERIC(12,2)  NOT NULL CHECK (price >= 0),
    duration_min INTEGER        NOT NULL DEFAULT 60 CHECK (duration_min > 0),
    is_active    BOOLEAN        NOT NULL DEFAULT TRUE
);

-- ----------------------------------------------------------------------------
-- Запчасти (склад)
-- ----------------------------------------------------------------------------
CREATE TABLE parts (
    id             SERIAL PRIMARY KEY,
    article        VARCHAR(40)   NOT NULL UNIQUE,
    name           VARCHAR(150)  NOT NULL,
    unit           VARCHAR(20)   NOT NULL DEFAULT 'шт',
    price          NUMERIC(12,2) NOT NULL CHECK (price >= 0),
    stock_quantity INTEGER       NOT NULL DEFAULT 0 CHECK (stock_quantity >= 0),
    min_stock      INTEGER       NOT NULL DEFAULT 0 CHECK (min_stock >= 0),
    is_active      BOOLEAN       NOT NULL DEFAULT TRUE
);

-- ----------------------------------------------------------------------------
-- Заказы (заказ-наряды)
-- ----------------------------------------------------------------------------
CREATE TABLE orders (
    id            SERIAL PRIMARY KEY,
    order_number  VARCHAR(20)   NOT NULL UNIQUE,
    client_id     INTEGER       NOT NULL REFERENCES clients(id) ON DELETE RESTRICT,
    car_id        INTEGER       NOT NULL REFERENCES cars(id)    ON DELETE RESTRICT,
    master_id     INTEGER       REFERENCES masters(id) ON DELETE SET NULL,
    status        VARCHAR(20)   NOT NULL DEFAULT 'new'
                  CHECK (status IN ('new','in_progress','done','cancelled')),
    problem       TEXT,
    created_at    TIMESTAMPTZ   NOT NULL DEFAULT now(),
    planned_at    DATE,
    completed_at  TIMESTAMPTZ,
    total_price   NUMERIC(12,2) NOT NULL DEFAULT 0
);
CREATE INDEX idx_orders_client ON orders(client_id);
CREATE INDEX idx_orders_car    ON orders(car_id);
CREATE INDEX idx_orders_status ON orders(status);

-- ----------------------------------------------------------------------------
-- Позиции заказа: услуги (сколько и по какой цене на момент заказа)
-- ----------------------------------------------------------------------------
CREATE TABLE order_services (
    id           SERIAL PRIMARY KEY,
    order_id     INTEGER       NOT NULL REFERENCES orders(id)   ON DELETE CASCADE,
    service_id   INTEGER       NOT NULL REFERENCES services(id) ON DELETE RESTRICT,
    quantity     INTEGER       NOT NULL DEFAULT 1 CHECK (quantity > 0),
    price_at     NUMERIC(12,2) NOT NULL CHECK (price_at >= 0),
    UNIQUE (order_id, service_id)
);

-- ----------------------------------------------------------------------------
-- Позиции заказа: запчасти
-- ----------------------------------------------------------------------------
CREATE TABLE order_parts (
    id          SERIAL PRIMARY KEY,
    order_id    INTEGER       NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    part_id     INTEGER       NOT NULL REFERENCES parts(id)  ON DELETE RESTRICT,
    quantity    INTEGER       NOT NULL DEFAULT 1 CHECK (quantity > 0),
    price_at    NUMERIC(12,2) NOT NULL CHECK (price_at >= 0),
    UNIQUE (order_id, part_id)
);

-- ----------------------------------------------------------------------------
-- Триггеры: автоматический пересчёт итоговой стоимости заказа
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION recalc_order_total() RETURNS TRIGGER AS $$
DECLARE
    v_order_id INTEGER;
BEGIN
    v_order_id := COALESCE(NEW.order_id, OLD.order_id);
    UPDATE orders
       SET total_price = COALESCE((SELECT SUM(quantity * price_at) FROM order_services WHERE order_id = v_order_id), 0)
                       + COALESCE((SELECT SUM(quantity * price_at) FROM order_parts    WHERE order_id = v_order_id), 0)
    WHERE id = v_order_id;
    RETURN COALESCE(NEW, OLD);
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_services_recalc AFTER INSERT OR UPDATE OR DELETE ON order_services
FOR EACH ROW EXECUTE FUNCTION recalc_order_total();

CREATE TRIGGER trg_parts_recalc AFTER INSERT OR UPDATE OR DELETE ON order_parts
FOR EACH ROW EXECUTE FUNCTION recalc_order_total();

-- ----------------------------------------------------------------------------
-- Триггер: списание остатка запчасти при добавлении в заказ,
--          возврат остатка при удалении из заказа
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION part_stock_adjust() RETURNS TRIGGER AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        UPDATE parts SET stock_quantity = stock_quantity - NEW.quantity WHERE id = NEW.part_id;
    ELSIF TG_OP = 'DELETE' THEN
        UPDATE parts SET stock_quantity = stock_quantity + OLD.quantity WHERE id = OLD.part_id;
    ELSIF TG_OP = 'UPDATE' THEN
        UPDATE parts SET stock_quantity = stock_quantity + OLD.quantity - NEW.quantity WHERE id = NEW.part_id;
    END IF;
    RETURN COALESCE(NEW, OLD);
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_order_parts_stock AFTER INSERT OR UPDATE OR DELETE ON order_parts
FOR EACH ROW EXECUTE FUNCTION part_stock_adjust();
