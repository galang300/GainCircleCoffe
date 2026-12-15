import { vi } from 'vitest'

// Kotak surat tiruan: menangkap kode OTP yang "dikirim" (tabel hanya menyimpan hash-nya).
export const mailbox = []
export const lastOtp = (email) => [...mailbox].reverse().find((m) => m.to === email.toLowerCase())?.code

export function mockMailer() {
  vi.mock('../../src/utils/email.js', () => ({
    sendOtpEmail: async ({ to, code, purpose }) => {
      mailbox.push({ to, code, purpose })
      return { delivered: true, mode: 'test' }
    },
  }))
}

/** Reset total database uji lalu migrasi + seed. HANYA untuk database uji. */
export async function resetDatabase() {
  const { pool } = await import('../../src/db/pool.js')
  const url = process.env.DATABASE_URL || ''
  if (!/test|gc_/i.test(url)) throw new Error('Menolak mereset database yang namanya tidak mengandung "test" atau "gc_"')
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;')
  const { runSeed } = await import('../../src/db/seed.js')
  await runSeed(pool)
  mailbox.length = 0
  return pool
}

export const api = '/api/v1'

export async function loginCustomer(request, app, email = 'raka@email.com', password = 'password123') {
  const res = await request(app).post(`${api}/auth/login`).send({ email, password })
  return res.body.data.token
}

export async function loginStaff(request, app, email = 'owner@gaincircle.id', password = 'owner12345') {
  const res = await request(app).post(`${api}/staff/auth/login`).send({ email, password })
  if (res.status !== 200) throw new Error(`login staf gagal: ${res.status} ${JSON.stringify(res.body)}`)
  const v = await request(app).post(`${api}/staff/auth/otp/verify`).send({ email, code: lastOtp(email) })
  return v.body.data.token
}
