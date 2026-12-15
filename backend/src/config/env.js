import dotenv from 'dotenv'

dotenv.config()

const toInt = (val, fallback) => {
  const n = Number.parseInt(val, 10)
  return Number.isFinite(n) ? n : fallback
}

const DEFAULT_JWT_SECRET = 'dev_secret_change_me_in_production_32chars'
// Nilai contoh dari .env.example / dokumentasi: dianggap TIDAK aman karena tertulis di repo publik
const KNOWN_WEAK_SECRETS = [DEFAULT_JWT_SECRET, 'ganti_dengan_secret_acak_minimal_32_karakter']
const isWeakSecret = (v) => !v || v.length < 32 || KNOWN_WEAK_SECRETS.includes(v) || /^(ganti|change|secret|password)/i.test(v)

export const env = {
  port: toInt(process.env.PORT, 5000),
  nodeEnv: process.env.NODE_ENV || 'development',
  corsOrigin: process.env.CORS_ORIGIN || 'http://localhost:5173',
  databaseUrl: process.env.DATABASE_URL || '',
  pg: {
    host: process.env.PGHOST || 'localhost',
    port: toInt(process.env.PGPORT, 5432),
    database: process.env.PGDATABASE || 'gain_circle_coffee',
    user: process.env.PGUSER || 'postgres',
    password: process.env.PGPASSWORD || 'postgres',
  },
  jwtSecret: process.env.JWT_SECRET || DEFAULT_JWT_SECRET,
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '1d',
  // Batas laju (express-rate-limit, memori per proses). Mati otomatis saat NODE_ENV=test kecuali RATE_LIMIT_ENABLED=true
  rateLimit: {
    enabled:
      process.env.RATE_LIMIT_ENABLED != null
        ? process.env.RATE_LIMIT_ENABLED === 'true'
        : (process.env.NODE_ENV || 'development') !== 'test',
  },
  // Aturan bisnis reservasi (lihat docs/KEPUTUSAN.md)
  reservation: {
    maxActivePerUser: toInt(process.env.MAX_ACTIVE_RESERVATIONS, 5),
    maxPerSlot: toInt(process.env.MAX_RESERVATIONS_PER_SLOT, 2),
  },
  otp: {
    expiresMinutes: toInt(process.env.OTP_EXPIRES_MINUTES, 5),
    maxAttempts: toInt(process.env.OTP_MAX_ATTEMPTS, 3),
    resendSeconds: toInt(process.env.OTP_RESEND_SECONDS, 60),
    // Sementara untuk demo: true = login/daftar langsung masuk tanpa OTP email
    disabled: process.env.OTP_DISABLED === 'true',
  },
  ai: {
    modelUrl: (process.env.ML_API_URL || 'http://localhost:8000').replace(/\/+$/, ''),
    assistantUrl: (process.env.ASSISTANT_API_URL || 'http://localhost:8001').replace(/\/+$/, ''),
    internalKey: process.env.INTERNAL_API_KEY || '',
    timeoutMs: toInt(process.env.AI_TIMEOUT_MS, 10000),
  },
  telegram: {
    token: process.env.TELEGRAM_BOT_TOKEN || '',
    allowedChatIds: process.env.TELEGRAM_ALLOWED_CHAT_IDS || '',
  },
  smtp: {
    host: process.env.SMTP_HOST || '',
    port: toInt(process.env.SMTP_PORT, 587),
    secure: process.env.SMTP_SECURE === 'true',
    user: process.env.SMTP_USER || '',
    pass: process.env.SMTP_PASS || '',
    from: process.env.SMTP_FROM || '"Gain Circle Coffee" <no-reply@gaincircle.id>',
  },
}

// Dipanggil saat server menyala (bukan saat tes). Mencegah deploy produksi dengan konfigurasi berbahaya.
export const assertProductionEnv = () => {
  if (env.nodeEnv !== 'production') return
  const problems = []
  if (isWeakSecret(env.jwtSecret)) {
    problems.push(
      'JWT_SECRET wajib diisi string acak minimal 32 karakter dan bukan nilai contoh (buat dengan: node -e "console.log(require(\'crypto\').randomBytes(48).toString(\'base64url\'))")',
    )
  }
  if (env.corsOrigin.split(',').some((o) => o.trim() === '*')) {
    problems.push('CORS_ORIGIN tidak boleh * di produksi; isi dengan alamat frontend (mis. https://gain-circle-coffe.vercel.app)')
  }
  if (!env.databaseUrl && env.pg.host === 'localhost') {
    problems.push('DATABASE_URL belum diisi (mis. connection string Neon dengan ?sslmode=require)')
  }
  if (problems.length) {
    throw new Error(`Konfigurasi produksi belum lengkap: ${problems.join('; ')}`)
  }
  if (!env.smtp.host && !env.otp.disabled) {
    console.warn('[backend] PERINGATAN: SMTP_HOST kosong, kode OTP hanya tercetak di log dan tidak terkirim ke email')
  }
  if (env.otp.disabled) {
    console.warn(
      '[backend] PERINGATAN KEAMANAN: OTP_DISABLED=true di production. Kata sandi saja sudah cukup untuk masuk (termasuk owner). ' +
        'Pakai hanya selama demo, dengan kata sandi akun yang sudah diganti (npm run user:set-password), lalu set OTP_DISABLED=false.',
    )
  }
}
