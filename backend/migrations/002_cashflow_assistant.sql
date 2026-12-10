-- Gain Circle Coffee - Cashflow History, Notifications, and AI Assistant Tables

-- 1. Riwayat evaluasi analisis arus kas
CREATE TABLE IF NOT EXISTS cashflow_history (
  id BIGSERIAL PRIMARY KEY,
  period_type VARCHAR(10) NOT NULL DEFAULT 'month' CHECK (period_type IN ('month', 'week')),
  period_key VARCHAR(20) NOT NULL,
  status VARCHAR(20) NOT NULL CHECK (status IN ('sehat', 'waspada', 'kritis', 'belum')),
  ratio DOUBLE PRECISION NOT NULL DEFAULT 0,
  confidence DOUBLE PRECISION,
  factor VARCHAR(160) NOT NULL DEFAULT '',
  inflow BIGINT NOT NULL DEFAULT 0,
  outflow BIGINT NOT NULL DEFAULT 0,
  evaluated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_cashflow_history_eval ON cashflow_history (evaluated_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_cashflow_history_period ON cashflow_history (period_type, period_key);

-- 2. Notifikasi peringatan dini untuk owner
CREATE TABLE IF NOT EXISTS notifications (
  id BIGSERIAL PRIMARY KEY,
  dedupe_key VARCHAR(120) UNIQUE,
  unread BOOLEAN NOT NULL DEFAULT TRUE,
  title VARCHAR(200) NOT NULL,
  detail VARCHAR(255) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_notifications_created ON notifications (created_at DESC, id DESC);

-- 3. Riwayat percakapan Asisten AI per owner
CREATE TABLE IF NOT EXISTS assistant_messages (
  id BIGSERIAL PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role VARCHAR(20) NOT NULL CHECK (role IN ('user', 'assistant')),
  text TEXT NOT NULL,
  intent VARCHAR(60),
  intent_score DOUBLE PRECISION,
  sources JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_assistant_messages_user ON assistant_messages (user_id, created_at ASC, id ASC);
