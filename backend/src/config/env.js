import dotenv from 'dotenv'

dotenv.config()

const toInt = (val, fallback) => {
  const n = Number.parseInt(val, 10)
  return Number.isFinite(n) ? n : fallback
}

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
  jwtSecret: process.env.JWT_SECRET || 'dev_secret_change_me_in_production_32chars',
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '1d',
  otp: {
    expiresMinutes: toInt(process.env.OTP_EXPIRES_MINUTES, 5),
    maxAttempts: toInt(process.env.OTP_MAX_ATTEMPTS, 3),
    resendSeconds: toInt(process.env.OTP_RESEND_SECONDS, 60),
  },
  smtp: {
    host: process.env.SMTP_HOST || '',
    port: toInt(process.env.SMTP_PORT, 587),
    secure: process.env.SMTP_SECURE === 'true',
    user: process.env.SMTP_USER || '',
    pass: process.env.SMTP_PASS || '',
    from: process.env.SMTP_FROM || '"Gain Circle Coffee" <no-reply@gaincircle.id>',
  },
  genai: {
    modelApiUrl: (process.env.MODEL_API_URL || 'http://127.0.0.1:8001').replace(/\/+$/, ''),
    assistantApiUrl: (process.env.ASSISTANT_API_URL || 'http://127.0.0.1:8002').replace(/\/+$/, ''),
    timeoutMs: toInt(process.env.GENAI_TIMEOUT_MS, 10000),
    internalApiKey: process.env.INTERNAL_API_KEY || '',
  },
}
