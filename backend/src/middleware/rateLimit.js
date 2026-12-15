import rateLimit from 'express-rate-limit'
import { env } from '../config/env.js'

const tooMany = (message) => (req, res) => {
  const retryAfter = Math.max(1, Math.ceil(((req.rateLimit?.resetTime?.getTime?.() ?? Date.now() + 60_000) - Date.now()) / 1000))
  res.set('Retry-After', String(retryAfter))
  res.status(429).json({
    success: false,
    error: { code: 'RATE_LIMITED', message, retry_after: retryAfter },
  })
}

const base = {
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  skip: () => !env.rateLimit.enabled,
}

const emailOf = (req) => String(req.body?.email || '').trim().toLowerCase().slice(0, 254)

/** Seluruh API: longgar, hanya untuk meredam banjir permintaan dari satu IP. */
export const globalLimiter = rateLimit({
  ...base,
  windowMs: 60_000,
  limit: 600,
  skip: (req) => !env.rateLimit.enabled || req.path === '/health' || req.path.startsWith('/events/'),
  handler: tooMany('Terlalu banyak permintaan. Tunggu sebentar lalu coba lagi.'),
})

/** Login/registrasi: 10 percobaan per 15 menit per kombinasi IP + email. */
export const loginLimiter = rateLimit({
  ...base,
  windowMs: 15 * 60_000,
  limit: 10,
  keyGenerator: (req) => `${req.ip}|${emailOf(req)}`,
  handler: tooMany('Terlalu banyak percobaan masuk. Coba lagi beberapa menit lagi.'),
})

/** Verifikasi / kirim ulang OTP: 12 per 15 menit per IP + email. */
export const otpLimiter = rateLimit({
  ...base,
  windowMs: 15 * 60_000,
  limit: 12,
  keyGenerator: (req) => `${req.ip}|${emailOf(req)}`,
  handler: tooMany('Terlalu banyak percobaan kode. Coba lagi nanti.'),
})

/** Asisten AI (kuota LLM berbayar): 10 pesan per menit per akun. Pasang SETELAH requireAuth. */
export const assistantLimiter = rateLimit({
  ...base,
  windowMs: 60_000,
  limit: 10,
  keyGenerator: (req) => `u:${req.user?.id ?? req.ip}`,
  handler: tooMany('Terlalu cepat. Asisten bisa dipakai 10 pesan per menit.'),
})

/** Ganti kata sandi: 10 percobaan per 15 menit per akun. Pasang SETELAH requireAuth. */
export const changePasswordLimiter = rateLimit({
  ...base,
  windowMs: 15 * 60_000,
  limit: 10,
  keyGenerator: (req) => `cp:${req.user?.id ?? req.ip}`,
  handler: tooMany('Terlalu banyak percobaan ganti kata sandi. Coba lagi nanti.'),
})
