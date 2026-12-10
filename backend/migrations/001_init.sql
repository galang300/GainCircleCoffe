-- Gain Circle Coffee - Core Database Schema (PostgreSQL)
-- Mengacu pada docs/KONTRAK_API.md dan kebutuhan 2FA / Email Verification.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Pengguna (customer, staff, owner)
CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name VARCHAR(120) NOT NULL,
  email VARCHAR(255) NOT NULL UNIQUE,
  phone VARCHAR(20) NOT NULL,
  password_hash TEXT NOT NULL,
  role VARCHAR(20) NOT NULL CHECK (role IN ('customer', 'staff', 'owner')),
  is_verified BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_users_role ON users (role);

-- 2. Kode OTP (Email Verification saat daftar customer & 2FA saat login staff/owner)
CREATE TABLE IF NOT EXISTS otp_codes (
  id BIGSERIAL PRIMARY KEY,
  email VARCHAR(255) NOT NULL,
  purpose VARCHAR(30) NOT NULL CHECK (purpose IN ('email_verification', 'staff_2fa')),
  code_hash TEXT NOT NULL,
  attempts_left INT NOT NULL DEFAULT 3,
  expires_at TIMESTAMPTZ NOT NULL,
  resend_available_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_otp_lookup ON otp_codes (email, purpose, created_at DESC);

-- 3. Daftar JWT yang di-logout sebelum expired
CREATE TABLE IF NOT EXISTS revoked_tokens (
  jti VARCHAR(64) PRIMARY KEY,
  expires_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_revoked_tokens_exp ON revoked_tokens (expires_at);

-- 4. Master denah meja & status fisik meja
CREATE TABLE IF NOT EXISTS tables (
  id VARCHAR(10) PRIMARY KEY,
  shape CHAR(1) NOT NULL CHECK (shape IN ('c', 'r')),
  x INT NOT NULL,
  y INT NOT NULL,
  w INT NOT NULL,
  h INT NOT NULL,
  seats INT NOT NULL CHECK (seats > 0),
  area VARCHAR(50) NOT NULL,
  physical_status VARCHAR(30) NOT NULL DEFAULT 'kosong'
    CHECK (physical_status IN ('kosong', 'dipesan', 'terisi', 'perlu_disiapkan')),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5. Log perubahan status fisik meja oleh staf/owner
CREATE TABLE IF NOT EXISTS table_status_logs (
  id BIGSERIAL PRIMARY KEY,
  table_id VARCHAR(10) NOT NULL REFERENCES tables(id) ON DELETE CASCADE,
  status VARCHAR(30) NOT NULL
    CHECK (status IN ('kosong', 'dipesan', 'terisi', 'perlu_disiapkan')),
  changed_by_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  changed_by_name VARCHAR(60) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_table_logs_created ON table_status_logs (created_at DESC);

-- 6. Sequence & tabel reservasi pelanggan
CREATE SEQUENCE IF NOT EXISTS reservation_code_seq START 200;

CREATE TABLE IF NOT EXISTS reservations (
  id BIGSERIAL PRIMARY KEY,
  code VARCHAR(20) NOT NULL UNIQUE,
  user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  customer_name VARCHAR(120) NOT NULL,
  customer_phone VARCHAR(20) NOT NULL,
  customer_email VARCHAR(255) NOT NULL,
  reservation_date DATE NOT NULL,
  slot_id VARCHAR(10) NOT NULL
    CHECK (slot_id IN ('07-09', '09-11', '11-13', '13-15', '15-17', '17-19', '19-21', '21-23', '23-00')),
  table_id VARCHAR(10) NOT NULL REFERENCES tables(id),
  guests INT NOT NULL CHECK (guests >= 1 AND guests <= 8),
  purpose VARCHAR(50) NOT NULL
    CHECK (purpose IN ('Nongkrong', 'Komunitas', 'Ulang tahun', 'Meeting / kerja')),
  note VARCHAR(200) NOT NULL DEFAULT '',
  status VARCHAR(20) NOT NULL DEFAULT 'dikonfirmasi'
    CHECK (status IN ('dikonfirmasi', 'check_in', 'selesai', 'no_show', 'dibatalkan')),
  idempotency_key VARCHAR(128),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Cegah double-booking pada slot, tanggal, dan meja yang sama jika masih aktif/selesai
CREATE UNIQUE INDEX IF NOT EXISTS uq_active_reservation_slot
  ON reservations (reservation_date, slot_id, table_id)
  WHERE status IN ('dikonfirmasi', 'check_in', 'selesai');

-- Dukungan idempotency per user saat membuat reservasi
CREATE UNIQUE INDEX IF NOT EXISTS uq_reservation_idempotency
  ON reservations (user_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_reservations_user ON reservations (user_id, reservation_date, slot_id);
CREATE INDEX IF NOT EXISTS idx_reservations_date ON reservations (reservation_date, slot_id);
CREATE INDEX IF NOT EXISTS idx_reservations_lookup ON reservations (code);

-- 7. Riwayat perubahan status reservasi
CREATE TABLE IF NOT EXISTS reservation_histories (
  id BIGSERIAL PRIMARY KEY,
  reservation_id BIGINT NOT NULL REFERENCES reservations(id) ON DELETE CASCADE,
  text VARCHAR(255) NOT NULL,
  actor_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_res_histories_res_id ON reservation_histories (reservation_id, created_at ASC);

-- 8. Pengeluaran operasional (staf & owner)
CREATE TABLE IF NOT EXISTS expenses (
  id BIGSERIAL PRIMARY KEY,
  expense_date DATE NOT NULL,
  category VARCHAR(50) NOT NULL
    CHECK (category IN (
      'Bahan baku',
      'Gaji & upah',
      'Sewa & utilitas',
      'Marketing & event',
      'Peralatan & perawatan',
      'Lainnya'
    )),
  amount BIGINT NOT NULL CHECK (amount > 0),
  note VARCHAR(120) NOT NULL DEFAULT '',
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_expenses_date ON expenses (expense_date DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_expenses_category ON expenses (category);

-- 9. Pemasukan / omzet harian (1 tanggal = 1 nilai)
CREATE TABLE IF NOT EXISTS daily_sales (
  sale_date DATE PRIMARY KEY,
  revenue BIGINT NOT NULL CHECK (revenue > 0),
  source VARCHAR(20) NOT NULL CHECK (source IN ('Manual', 'Impor')),
  updated_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
