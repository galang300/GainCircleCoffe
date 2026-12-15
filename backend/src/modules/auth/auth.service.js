import crypto from 'node:crypto'
import bcrypt from 'bcrypt'
import jwt from 'jsonwebtoken'
import { env } from '../../config/env.js'
import { query, withTransaction } from '../../db/pool.js'
import { sendOtpEmail } from '../../utils/email.js'
import { AppError } from '../../utils/errors.js'
import { maskEmail } from '../../utils/format.js'

const BCRYPT_ROUNDS = 10
// Jendela di mana "kirim ulang kode" masih diizinkan setelah langkah kata sandi berhasil
const OTP_CHALLENGE_WINDOW_MINUTES = 30
// Hash tiruan: dipakai agar waktu respons login email tak dikenal sama dengan email terdaftar
const DUMMY_HASH = bcrypt.hashSync('gain-circle-dummy-password', BCRYPT_ROUNDS)

async function checkPassword(password, hash) {
  const ok = await bcrypt.compare(password, hash || DUMMY_HASH)
  return Boolean(hash) && ok
}

export const publicUser = (u) => ({
  id: u.id,
  name: u.name,
  email: u.email,
  phone: u.phone,
  role: u.role,
})

// HMAC berkunci JWT_SECRET: isi tabel otp_codes saja tidak cukup untuk menebak kode 6 digit secara offline
function hashOtp(code) {
  return crypto.createHmac('sha256', env.jwtSecret).update(String(code)).digest('hex')
}

function signToken(user) {
  const jti = crypto.randomUUID()
  return jwt.sign({ sub: user.id, role: user.role, jti }, env.jwtSecret, {
    algorithm: 'HS256',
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

  try {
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
  } catch (err) {
    if (err.code === '23505') {
      throw new AppError(409, 'EMAIL_ALREADY_REGISTERED', 'Email sudah terdaftar')
    }
    throw err
  }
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
  if (!(await checkPassword(password, user?.password_hash))) {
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
  if (!(await checkPassword(password, user?.password_hash))) {
    throw new AppError(401, 'INVALID_CREDENTIALS', 'Email atau kata sandi salah')
  }

  if (env.otp.disabled) return directSession(user)
  return issueOtp(user.email, 'staff_2fa')
}

export async function verifyOtp({ email, code, scope }) {
  const normalizedEmail = email.toLowerCase()
  const purpose = scope === 'staff' ? 'staff_2fa' : 'email_verification'

  // Satu transaksi: baris OTP terkunci (FOR UPDATE) sehingga permintaan paralel diproses BERURUTAN.
  // Percobaan dikurangi SEBELUM kode dibandingkan, jadi 3 percobaan benar-benar hanya 3 (tidak bisa
  // ditembus dengan permintaan serentak) dan satu kode tidak bisa dipakai dua kali.
  const outcome = await withTransaction(async (client) => {
    const userRes = await client.query(
      'SELECT id, name, email, phone, role, is_verified FROM users WHERE email = $1',
      [normalizedEmail],
    )
    const user = userRes.rows[0]

    const otpRes = await client.query(
      `SELECT id, code_hash, attempts_left, expires_at
       FROM otp_codes
       WHERE email = $1 AND purpose = $2 AND used_at IS NULL
       ORDER BY created_at DESC
       LIMIT 1
       FOR UPDATE`,
      [normalizedEmail, purpose],
    )
    const otp = otpRes.rows[0]

    if (!otp || !user || new Date(otp.expires_at).getTime() <= Date.now()) return { kind: 'expired' }
    if (otp.attempts_left <= 0) return { kind: 'too_many' }

    const left = otp.attempts_left - 1
    await client.query('UPDATE otp_codes SET attempts_left = $2 WHERE id = $1', [otp.id, left])

    const expectedBuf = Buffer.from(otp.code_hash, 'hex')
    const actualBuf = Buffer.from(hashOtp(code), 'hex')
    const match = expectedBuf.length === actualBuf.length && crypto.timingSafeEqual(expectedBuf, actualBuf)

    if (!match) return left <= 0 ? { kind: 'too_many' } : { kind: 'invalid', left }

    if ((scope === 'staff') === (user.role === 'customer')) return { kind: 'forbidden' }

    await client.query('UPDATE otp_codes SET used_at = NOW(), verified_at = NOW() WHERE id = $1', [otp.id])
    if (purpose === 'email_verification' && !user.is_verified) {
      await client.query('UPDATE users SET is_verified = TRUE, updated_at = NOW() WHERE id = $1', [user.id])
    }
    return { kind: 'ok', user }
  })

  switch (outcome.kind) {
    case 'expired':
      throw new AppError(410, 'OTP_EXPIRED', 'Kode kedaluwarsa. Kirim ulang kode.')
    case 'too_many':
      throw new AppError(429, 'OTP_TOO_MANY', 'Percobaan habis. Kirim ulang kode baru.')
    case 'invalid':
      throw new AppError(422, 'OTP_INVALID', 'Kode salah.', { meta: { attempts_left: outcome.left } })
    case 'forbidden':
      throw new AppError(403, 'FORBIDDEN', 'Akun ini tidak bisa masuk lewat pintu ini.')
    default:
      return { token: signToken(outcome.user), user: publicUser(outcome.user) }
  }
}

const OTP_MAX_ISSUED_PER_WINDOW = 6

export async function resendOtp({ email, scope }) {
  const normalizedEmail = email.toLowerCase()
  const purpose = scope === 'staff' ? 'staff_2fa' : 'email_verification'
  const silent = { resend_in: env.otp.resendSeconds }

  return withTransaction(async (client) => {
    const userRes = await client.query(
      'SELECT id, role, is_verified FROM users WHERE email = $1 FOR UPDATE',
      [normalizedEmail],
    )
    const user = userRes.rows[0]

    // Respons dibuat sama untuk email tak dikenal / pintu salah agar daftar akun tidak bisa ditebak
    if (!user) return silent
    if ((scope === 'staff') === (user.role === 'customer')) return silent

    // Kirim ulang hanya sah bila ada tantangan OTP yang BARU dimulai lewat langkah kata sandi/daftar,
    // belum berhasil diverifikasi, dan masih dalam jendela 30 menit. Baris pengguna dikunci (FOR UPDATE)
    // agar permintaan paralel tidak mengirim email OTP ganda.
    const latest = await client.query(
      `SELECT resend_available_at, verified_at
       FROM otp_codes
       WHERE email = $1 AND purpose = $2
       ORDER BY created_at DESC
       LIMIT 1`,
      [normalizedEmail, purpose],
    )
    const row = latest.rows[0]
    const freshChallenge = await client.query(
      `SELECT 1 FROM otp_codes
       WHERE email = $1 AND purpose = $2 AND verified_at IS NULL
         AND created_at > NOW() - ($3 * INTERVAL '1 minute')
       LIMIT 1`,
      [normalizedEmail, purpose, OTP_CHALLENGE_WINDOW_MINUTES],
    )
    if (!row || row.verified_at || freshChallenge.rowCount === 0) return silent

    const countRes = await client.query(
      `SELECT COUNT(*)::int AS total FROM otp_codes
       WHERE email = $1 AND purpose = $2 AND verified_at IS NULL
         AND created_at > NOW() - ($3 * INTERVAL '1 minute')`,
      [normalizedEmail, purpose, OTP_CHALLENGE_WINDOW_MINUTES],
    )
    if (countRes.rows[0].total >= OTP_MAX_ISSUED_PER_WINDOW) {
      throw new AppError(
        429,
        'RATE_LIMITED',
        'Terlalu banyak permintaan kirim ulang kode. Login ulang untuk mendapatkan kode baru.',
        { retry_after: env.otp.resendSeconds },
      )
    }

    const waitMs = new Date(row.resend_available_at).getTime() - Date.now()
    if (waitMs > 0) {
      throw new AppError(429, 'RATE_LIMITED', 'Terlalu banyak percobaan. Tunggu sebentar lalu coba lagi.', {
        retry_after: Math.ceil(waitMs / 1000),
      })
    }

    await issueOtp(normalizedEmail, purpose, client)
    return silent
  })
}

// ---------- Profil akun (fitur "Edit profil") ----------

export async function getProfile(userId) {
  const res = await query('SELECT id, name, email, phone, role FROM users WHERE id = $1', [userId])
  return res.rows[0] ? publicUser(res.rows[0]) : null
}

export async function updateProfile(userId, { name, phone }) {
  const res = await query(
    `UPDATE users SET name = $2, phone = $3, updated_at = NOW()
     WHERE id = $1
     RETURNING id, name, email, phone, role`,
    [userId, name.trim(), phone],
  )
  return publicUser(res.rows[0])
}

export async function changePassword(userId, { current_password, new_password }) {
  const res = await query('SELECT password_hash FROM users WHERE id = $1', [userId])
  const hash = res.rows[0]?.password_hash
  if (!(await checkPassword(current_password, hash))) {
    throw new AppError(422, 'INVALID_CURRENT_PASSWORD', 'Kata sandi saat ini salah', {
      fields: { current_password: 'Kata sandi saat ini salah' },
    })
  }
  if (current_password === new_password) {
    throw new AppError(422, 'VALIDATION_ERROR', 'Kata sandi baru harus berbeda', {
      fields: { new_password: 'Kata sandi baru harus berbeda dari yang lama' },
    })
  }
  const newHash = await bcrypt.hash(new_password, BCRYPT_ROUNDS)
  await query('UPDATE users SET password_hash = $2, updated_at = NOW() WHERE id = $1', [userId, newHash])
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
