-- 003: pengerasan OTP
-- verified_at membedakan kode yang sudah berhasil dipakai (tidak boleh dikirim ulang)
-- dari kode yang hanya digantikan / kedaluwarsa (boleh dikirim ulang dalam jendela tantangan).
ALTER TABLE otp_codes ADD COLUMN IF NOT EXISTS verified_at TIMESTAMPTZ;

-- Pembersihan rutin (dipakai reconcile job) memerlukan indeks waktu
CREATE INDEX IF NOT EXISTS idx_otp_created ON otp_codes (created_at);
