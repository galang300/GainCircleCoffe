-- Riwayat penilaian status kas (satu baris per hari, ditimpa bila dihitung ulang)
CREATE TABLE IF NOT EXISTS cashflow_assessments (
  id BIGSERIAL PRIMARY KEY,
  assessed_on DATE NOT NULL UNIQUE,
  status VARCHAR(10) NOT NULL CHECK (status IN ('sehat', 'waspada', 'kritis')),
  ratio NUMERIC(8, 4) NOT NULL,
  confidence NUMERIC(5, 4),
  factor VARCHAR(160),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Percakapan owner dengan Asisten AI Arus Kas
CREATE TABLE IF NOT EXISTS assistant_messages (
  id BIGSERIAL PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role VARCHAR(10) NOT NULL CHECK (role IN ('user', 'assistant')),
  text TEXT NOT NULL,
  intent VARCHAR(40),
  intent_score NUMERIC(4, 3),
  sources JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_assistant_messages_user ON assistant_messages (user_id, created_at);
