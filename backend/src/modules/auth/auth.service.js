import crypto from 'node:crypto'
import bcrypt from 'bcrypt'
import jwt from 'jsonwebtoken'
import { env } from '../../config/env.js'
import { query, withTransaction } from '../../db/pool.js'
import { sendOtpEmail } from '../../utils/email.js'
import { AppError } from '../../utils/errors.js'
import { maskEmail } from '../../utils/format.js'

const BCRYPT_ROUNDS = 10

export const publicUser = (u) => ({
  id: u.id,
  name: u.name,
  email: u.email,
  phone: u.phone,
  role: u.role,
})

function hashOtp(code) {
  return crypto.createHash('sha256').update(String(code)).digest('hex')
}

function signToken(user) {
  const jti = crypto.randomUUID()
  return jwt.sign({ sub: user.id, role: user.role, jti }, env.jwtSecret, {
    expiresIn: env.jwtExpiresIn,
  })
}

// Mode demo (OTP_DISABLED=true): langsung terbitkan sesi tanpa tantangan OTP
function directSession(user) {
  return {
    requires_otp: false,
    token: signToken(user),
    user: publicUser(user),
  }
}

async function issueOtp(email, purpose, dbClient = null) {
  const executor = dbClient || { query }
  const normalizedEmail = email.toLowerCase()
  const code = String(crypto.randomInt(100000, 1000000))
  const codeHash = hashOtp(code)

  // Nonaktifkan OTP sebelumnya yang belum dipakai untuk email & purpose yang sama
  await executor.query(
    `UPDATE otp_codes SET used_at = NOW()
     WHERE email = $1 AND purpose = $2 AND used_at IS NULL`,
    [normalizedEmail, purpose],
  )

  await executor.query(
    `INSERT INTO otp_codes (email, purpose, code_hash, attempts_left, expires_at, resend_available_at)
     VALUES (
       $1,
       $2,
       $3,
       $4,
       NOW() + ($5 * INTERVAL '1 minute'),
       NOW() + ($6 * INTERVAL '1 second')
     )`,
    [
      normalizedEmail,
      purpose,
      codeHash,
      env.otp.maxAttempts,
      env.otp.expiresMinutes,
      env.otp.resendSeconds,
    ],
  )

  await sendOtpEmail({ to: normalizedEmail, code, purpose })

  return {
    requires_otp: true,
    email_masked: maskEmail(normalizedEmail),
    resend_in: env.otp.resendSeconds,
  }
}

export async function registerCustomer({ name, email, phone, password }) {
  const normalizedEmail = email.toLowerCase()
  const existing = await query('SELECT id FROM users WHERE email = $1', [normalizedEmail])
  if (existing.rowCount > 0) {
    throw new AppError(409, 'EMAIL_ALREADY_REGISTERED', 'Email sudah terdaftar')
  }

  const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS)

  const challenge = await withTransaction(async (client) => {
    const inserted = await client.query(
      `INSERT INTO users (name, email, phone, password_hash, role, is_verified)
       VALUES ($1, $2, $3, $4, 'customer', $5)
       RETURNING id, name, email, phone, role`,
      [name.trim(), normalizedEmail, phone, passwordHash, env.otp.disabled],
    )
    if (env.otp.disabled) return directSession(inserted.rows[0])
    return issueOtp(normalizedEmail, 'email_verification', client)
  })

  return challenge
}

export async function loginCustomer({ email, password }) {
  const normalizedEmail = email.toLowerCase()
  const res = await query(
    `SELECT id, name, email, phone, password_hash, role, is_verified
     FROM users
     WHERE email = $1 AND role = 'customer'`,
    [normalizedEmail],
  )

  const user = res.rows[0]
  if (!user || !(await bcrypt.compare(password, user.password_hash))) {
    throw new AppError(401, 'INVALID_CREDENTIALS', 'Email atau kata sandi salah')
  }

  // Jika akun belum verifikasi email saat registrasi, kirim ulang OTP aktivasi
  if (!user.is_verified) {
    if (!env.otp.disabled) return issueOtp(user.email, 'email_verification')
    await query('UPDATE users SET is_verified = TRUE, updated_at = NOW() WHERE id = $1', [user.id])
  }

  return directSession(user)
}

export async function loginStaff({ email, password }) {
  const normalizedEmail = email.toLowerCase()
  const res = await query(
    `SELECT id, name, email, phone, password_hash, role, is_verified
     FROM users
     WHERE email = $1 AND role IN ('staff', 'owner')`,
    [normalizedEmail],
  )

  const user = res.rows[0]
  if (!user || !(await bcrypt.compare(password, user.password_hash))) {
    throw new AppError(401, 'INVALID_CREDENTIALS', 'Email atau kata sandi salah')
  }

  if (env.otp.disabled) return directSession(user)
  return issueOtp(user.email, 'staff_2fa')
}

export async function verifyOtp({ email, code, scope }) {
  const normalizedEmail = email.toLowerCase()
  const purpose = scope === 'staff' ? 'staff_2fa' : 'email_verification'

  const userRes = await query(
    'SELECT id, name, email, phone, role, is_verified FROM users WHERE email = $1',
    [normalizedEmail],
  )
  const user = userRes.rows[0]

  const otpRes = await query(
    `SELECT id, code_hash, attempts_left, expires_at
     FROM otp_codes
     WHERE email = $1 AND purpose = $2 AND used_at IS NULL
     ORDER BY created_at DESC
     LIMIT 1`,
    [normalizedEmail, purpose],
  )
  const otp = otpRes.rows[0]

  if (!otp || !user || new Date(otp.expires_at).getTime() <= Date.now()) {
    throw new AppError(410, 'OTP_EXPIRED', 'Kode kedaluwarsa. Kirim ulang kode.')
  }

  if (otp.attempts_left <= 0) {
    throw new AppError(429, 'OTP_TOO_MANY', 'Percobaan habis. Kirim ulang kode baru.')
  }

  const expectedBuf = Buffer.from(otp.code_hash, 'hex')
  const actualBuf = Buffer.from(hashOtp(code), 'hex')
  const match =
    expectedBuf.length === actualBuf.length && crypto.timingSafeEqual(expectedBuf, actualBuf)

  if (!match) {
    const updated = await query(
      'UPDATE otp_codes SET attempts_left = attempts_left - 1 WHERE id = $1 RETURNING attempts_left',
      [otp.id],
    )
    const left = updated.rows[0].attempts_left
    if (left <= 0) {
      throw new AppError(429, 'OTP_TOO_MANY', 'Percobaan habis. Kirim ulang kode baru.')
    }
    throw new AppError(422, 'OTP_INVALID', 'Kode salah.', { meta: { attempts_left: left } })
  }

  if ((scope === 'staff') === (user.role === 'customer')) {
    throw new AppError(403, 'FORBIDDEN', 'Akun ini tidak bisa masuk lewat pintu ini.')
  }

  await withTransaction(async (client) => {
    await client.query('UPDATE otp_codes SET used_at = NOW() WHERE id = $1', [otp.id])
    if (purpose === 'email_verification' && !user.is_verified) {
      await client.query('UPDATE users SET is_verified = TRUE, updated_at = NOW() WHERE id = $1', [
        user.id,
      ])
    }
  })

  return {
    token: signToken(user),
    user: publicUser(user),
  }
}

export async function resendOtp({ email, scope }) {
  const normalizedEmail = email.toLowerCase()
  const purpose = scope === 'staff' ? 'staff_2fa' : 'email_verification'

  const userRes = await query('SELECT id, role, is_verified FROM users WHERE email = $1', [
    normalizedEmail,
  ])
  const user = userRes.rows[0]

  if (!user) {
    return { resend_in: env.otp.resendSeconds }
  }

  if ((scope === 'staff') === (user.role === 'customer')) {
    return { resend_in: env.otp.resendSeconds }
  }

  const latest = await query(
    `SELECT resend_available_at
     FROM otp_codes
     WHERE email = $1 AND purpose = $2 AND used_at IS NULL
     ORDER BY created_at DESC
     LIMIT 1`,
    [normalizedEmail, purpose],
  )
  if (latest.rowCount > 0) {
    const waitMs = new Date(latest.rows[0].resend_available_at).getTime() - Date.now()
    if (waitMs > 0) {
      const retryAfter = Math.ceil(waitMs / 1000)
      throw new AppError(429, 'RATE_LIMITED', 'Terlalu banyak percobaan. Tunggu sebentar lalu coba lagi.', {
        retry_after: retryAfter,
      })
    }
  }

  await issueOtp(normalizedEmail, purpose)
  return { resend_in: env.otp.resendSeconds }
}

export async function revokeToken(authPayload) {
  if (!authPayload?.jti || !authPayload?.exp) return
  await query(
    `INSERT INTO revoked_tokens (jti, expires_at)
     VALUES ($1, to_timestamp($2))
     ON CONFLICT (jti) DO NOTHING`,
    [authPayload.jti, authPayload.exp],
  )
}
