-- ==============================================================================
-- MPS (Market Prediction System) - Esquema Relacional PostgreSQL
-- Alineado con Docs/Requerimentos/MER/UMLBaseDeDatos.drawio y entidades JPA
-- ==============================================================================

CREATE TABLE IF NOT EXISTS "user" (
    id UUID PRIMARY KEY,
    email VARCHAR(255) NOT NULL UNIQUE,
    password_hash VARCHAR(255) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS asset (
    ticker VARCHAR(20) PRIMARY KEY,
    name VARCHAR(100) NOT NULL,
    sector VARCHAR(50) NOT NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE IF NOT EXISTS user_configuration (
    id UUID PRIMARY KEY,
    user_id UUID NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
    target_ticker VARCHAR(20) NOT NULL REFERENCES asset(ticker) ON DELETE RESTRICT,
    alerts_enabled BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_user_configuration_user_ticker UNIQUE (user_id, target_ticker)
);

CREATE TABLE IF NOT EXISTS alert_history (
    id UUID PRIMARY KEY,
    user_id UUID NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
    ticker VARCHAR(20) NOT NULL REFERENCES asset(ticker) ON DELETE RESTRICT,
    price NUMERIC(18, 4) NOT NULL,
    signal VARCHAR(10) NOT NULL,
    triggered_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_user_configuration_user_id
    ON user_configuration(user_id);

CREATE INDEX IF NOT EXISTS idx_alert_history_user_triggered
    ON alert_history(user_id, triggered_at DESC);
