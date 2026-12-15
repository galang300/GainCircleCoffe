import request from 'supertest'
import { beforeAll, afterAll, describe, expect, it } from 'vitest'
import { api, lastOtp, mockMailer, resetDatabase } from './helpers.js'

mockMailer()
process.env.RATE_LIMIT_ENABLED = 'true'

let app, pool
beforeAll(async () => {
  pool = await resetDatabase()
  app = (await import('../../src/app.js')).default
})
afterAll(async () => {
  await pool?.end()
})

describe('Rate limit (aktif)', () => {
  it('login: percobaan ke-11 dalam 15 menit untuk email yang sama -> 429 RATE_LIMITED + retry_after', async () => {
    const statuses = []
    let last
    for (let i = 0; i < 12; i++) {
      last = await request(app).post(`${api}/auth/login`).send({ email: 'raka@email.com', password: 'salah-terus' })
      statuses.push(last.status)
    }
    expect(statuses.slice(0, 10).every((s) => s === 401)).toBe(true)
    expect(statuses[10]).toBe(429)
    expect(last.body.error.code).toBe('RATE_LIMITED')
    expect(last.body.error.retry_after).toBeGreaterThan(0)
    expect(last.headers['retry-after']).toBeDefined()
  })

  it('email lain tidak ikut terkunci', async () => {
    const r = await request(app).post(`${api}/auth/login`).send({ email: 'raka2@email.com', password: 'salah' })
    expect(r.status).toBe(401)
  })

  it('health check tidak pernah dibatasi', async () => {
    for (let i = 0; i < 5; i++) expect((await request(app).get(`${api}/health`)).status).toBe(200)
  })

  it('ganti kata sandi: dibatasi per akun (percobaan ke-11 -> 429 RATE_LIMITED)', async () => {
    const email = 'cp-limit@email.com'
    await request(app).post(`${api}/auth/register`).send({ name: 'CP Limit', email, phone: '081234567809', password: 'password123' })
    const verify = await request(app).post(`${api}/auth/otp/verify`).send({ email, code: lastOtp(email) })
    expect(verify.status).toBe(200)
    const token = verify.body.data.token
    let last
    for (let i = 0; i < 11; i++) {
      last = await request(app)
        .post(`${api}/auth/change-password`)
        .set('Authorization', `Bearer ${token}`)
        .send({ current_password: 'salah-terus', new_password: 'KataSandiBaru123!' })
    }
    expect(last.status).toBe(429)
    expect(last.body.error.code).toBe('RATE_LIMITED')
  })
})
