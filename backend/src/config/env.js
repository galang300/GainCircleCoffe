import dotenv from 'dotenv'

dotenv.config()

const toInt = (val, fallback) => {
  const n = Number.parseInt(val, 10)
  return Number.isFinite(n) ? n : fallback
}

const DEFAULT_JWT_SECRET = 'dev_secret_change_me_in_production_32chars'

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
  if (env.jwtSecret === DEFAULT_JWT_SECRET || env.jwtSecret.length < 32) {
    problems.push('JWT_SECRET wajib diisi string acak minimal 32 karakter')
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
}
