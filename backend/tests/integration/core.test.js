// Tes integrasi dengan PostgreSQL ASLI: membuktikan perilaku yang tidak bisa dibuktikan oleh mock database
// (kunci baris, constraint, transaksi paralel). Jalankan: npm run test:integration
import request from 'supertest'
import { execFileSync } from 'node:child_process'
import { beforeAll, afterAll, describe, expect, it } from 'vitest'
import { api, loginCustomer, loginStaff, mailbox, lastOtp, mockMailer, resetDatabase } from './helpers.js'

mockMailer()

let app, pool, utils, finance, realtime
const addDays = (d, n) => utils.addDays(d, n)
const booking = (date, slot, table_id, extra = {}) => ({ date, slot, table_id, guests: 2, purpose: 'Nongkrong', ...extra })

beforeAll(async () => {
  pool = await resetDatabase()
  app = (await import('../../src/app.js')).default
  utils = await import('../../src/utils/time.js')
  finance = await import('../../src/modules/finance/finance.service.js')
  realtime = await import('../../src/utils/realtime.js')
})
afterAll(async () => {
  await pool?.end()
})

describe('Reservasi (race, idempotensi, batas akun)', () => {
  it('20 permintaan paralel untuk meja+jam yang sama: tepat 1 berhasil, 19 ditolak 409', async () => {
    const token = await loginCustomer(request, app)
    const date = addDays(utils.todayWIB(), 3)
    const rs = await Promise.all(
      Array.from({ length: 20 }, (_, i) =>
        request(app).post(`${api}/reservations`).set('Authorization', `Bearer ${token}`).set('Idempotency-Key', `race-${i}`).send(booking(date, '19-21', 'T05')),
      ),
    )
    expect(rs.filter((r) => r.status === 201)).toHaveLength(1)
    const rejected = rs.filter((r) => r.status === 409)
    expect(rejected).toHaveLength(19)
    expect(new Set(rejected.map((r) => r.body.error.code))).toEqual(new Set(['TABLE_ALREADY_BOOKED']))
  })

  it('Idempotency-Key sama mengembalikan reservasi yang sama; kunci tak valid ditolak 422 (bukan 500)', async () => {
    const token = await loginCustomer(request, app)
    const date = addDays(utils.todayWIB(), 4)
    const send = (key) => request(app).post(`${api}/reservations`).set('Authorization', `Bearer ${token}`).set('Idempotency-Key', key).send(booking(date, '17-19', 'T01'))
    const a = await send('idem-1')
    const b = await send('idem-1')
    expect(a.status).toBe(201)
    expect(b.body.data.code).toBe(a.body.data.code)
    expect((await send('x'.repeat(5000))).status).toBe(422)
    expect((await send('spasi tidak boleh')).status).toBe(422)
  })

  it('batas 2 meja per jam dan 5 reservasi aktif per akun (409 RESERVATION_LIMIT)', async () => {
    const reg = await request(app).post(`${api}/auth/register`).send({ name: 'Uji Batas', email: 'batas@email.com', phone: '081234567890', password: 'password123' })
    expect(reg.status).toBeLessThan(300)
    const v = await request(app).post(`${api}/auth/otp/verify`).send({ email: 'batas@email.com', code: lastOtp('batas@email.com') })
    const t = v.body.data.token
    const date = addDays(utils.todayWIB(), 6)
    const book = (slot, table) => request(app).post(`${api}/reservations`).set('Authorization', `Bearer ${t}`).send(booking(date, slot, table))
    expect((await book('13-15', 'T01')).status).toBe(201)
    expect((await book('13-15', 'T02')).status).toBe(201)
    const third = await book('13-15', 'T03')
    expect(third.status).toBe(409)
    expect(third.body.error.code).toBe('RESERVATION_LIMIT')
    expect((await book('15-17', 'T01')).status).toBe(201)
    expect((await book('17-19', 'T01')).status).toBe(201)
    expect((await book('19-21', 'T01')).status).toBe(201)
    const sixth = await book('21-23', 'T01')
    expect(sixth.status).toBe(409)
    expect(sixth.body.error.code).toBe('RESERVATION_LIMIT')
  })

  it('/reservations/mine menyertakan created_at pada tiap item', async () => {
    const token = await loginCustomer(request, app)
    const res = await request(app).get(`${api}/reservations/mine`).query({ status: 'upcoming' }).set('Authorization', `Bearer ${token}`)
    expect(res.status).toBe(200)
    expect(res.body.data.items.length).toBeGreaterThan(0)
    for (const it of res.body.data.items) expect(Number.isNaN(Date.parse(it.created_at))).toBe(false)
  })
})

describe('OTP', () => {
  it('60 tebakan salah + 1 kode benar secara paralel: tidak ada yang lolos (3 percobaan benar-benar 3)', async () => {
    await request(app).post(`${api}/staff/auth/login`).send({ email: 'staf@gaincircle.id', password: 'staf12345' })
    const real = lastOtp('staf@gaincircle.id')
    const wrong = []
    for (let i = 0; wrong.length < 60; i++) if (String(100000 + i * 13) !== real) wrong.push(String(100000 + i * 13))
    const rs = await Promise.all([...wrong, real].map((code) => request(app).post(`${api}/staff/auth/otp/verify`).send({ email: 'staf@gaincircle.id', code })))
    expect(rs.filter((r) => r.status === 200)).toHaveLength(0)
  })

  it('kode benar yang dikirim 6x paralel hanya bisa dipakai SEKALI', async () => {
    await request(app).post(`${api}/staff/auth/login`).send({ email: 'staf@gaincircle.id', password: 'staf12345' })
    const code = lastOtp('staf@gaincircle.id')
    const rs = await Promise.all(Array.from({ length: 6 }, () => request(app).post(`${api}/staff/auth/otp/verify`).send({ email: 'staf@gaincircle.id', code })))
    expect(rs.filter((r) => r.status === 200)).toHaveLength(1)
  })

  it('kirim ulang OTP tanpa kata sandi tidak mengirim email apa pun (anti bom email)', async () => {
    mailbox.length = 0
    const rs = await Promise.all(['owner@gaincircle.id', 'tidak-ada@email.com'].map((email) => request(app).post(`${api}/auth/otp/resend`).send({ email, scope: 'staff' })))
    expect(rs.map((r) => r.status)).toEqual([200, 200])
    expect(mailbox).toHaveLength(0)
  })

  it('registrasi paralel email yang sama: 1 berhasil (201), sisanya 409 (tanpa 500)', async () => {
    const email = 'par-reg@email.com'
    const rs = await Promise.all(
      Array.from({ length: 5 }, () =>
        request(app).post(`${api}/auth/register`).send({ name: 'Paralel', email, phone: '081234567801', password: 'password123' }),
      ),
    )
    expect(rs.filter((r) => r.status === 201)).toHaveLength(1)
    expect(rs.filter((r) => r.status === 409)).toHaveLength(4)
  })

  it('kirim ulang OTP paralel: hanya 1 email dikirim, sisanya ditolak 429 RATE_LIMITED', async () => {
    const email = 'par-resend@email.com'
    await request(app).post(`${api}/auth/register`).send({ name: 'Resend', email, phone: '081234567802', password: 'password123' })
    await pool.query("UPDATE otp_codes SET resend_available_at = NOW() - INTERVAL '5 seconds' WHERE email = $1", [email])
    mailbox.length = 0
    const rs = await Promise.all(
      Array.from({ length: 5 }, () => request(app).post(`${api}/auth/otp/resend`).send({ email, scope: 'customer' })),
    )
    expect(rs.filter((r) => r.status === 200)).toHaveLength(1)
    expect(rs.filter((r) => r.status === 429)).toHaveLength(4)
    expect(mailbox).toHaveLength(1)
  })
})

describe('Akses & kanal langsung', () => {
  it('matriks peran: pelanggan tak bisa ke staf/keuangan; tanpa token 401; token palsu beralgoritma none ditolak', async () => {
    const cust = await loginCustomer(request, app)
    const staff = await loginStaff(request, app, 'staf@gaincircle.id', 'staf12345')
    expect((await request(app).get(`${api}/staff/tables/status`).set('Authorization', `Bearer ${cust}`)).status).toBe(403)
    expect((await request(app).get(`${api}/expenses`).set('Authorization', `Bearer ${cust}`)).status).toBe(403)
    expect((await request(app).get(`${api}/cashflow/summary`).set('Authorization', `Bearer ${staff}`)).status).toBe(403)
    expect((await request(app).get(`${api}/staff/tables/status`)).status).toBe(401)
    const none = `${Buffer.from('{"alg":"none","typ":"JWT"}').toString('base64url')}.${Buffer.from('{"sub":"x","role":"owner"}').toString('base64url')}.`
    expect((await request(app).get(`${api}/auth/me`).set('Authorization', `Bearer ${none}`)).status).toBe(401)
  })

  it('SSE: payload siaran tidak pernah membawa kode tiket / data pribadi', () => {
    const text = realtime.buildTablesUpdatedEvent({ reason: 'reservation_check_in', code: 'GC-2612-0001', phone: '0812', name: 'Raka' })
    expect(text).toContain('reservation_check_in')
    for (const secret of ['GC-2612-0001', '0812', 'Raka']) expect(text).not.toContain(secret)
  })

  it('lookup tiket: 5 gagal lalu 429 + retry_after; berlaku per kode (termasuk spasi) walau IP berganti', async () => {
    const q = { code: 'GC-0000-0000', phone4: '0000' }
    for (let i = 0; i < 5; i++) expect((await request(app).get(`${api}/reservations/lookup`).set('X-Forwarded-For', `10.0.0.${i}`).query({ ...q, code: `${' '.repeat(i)}${q.code}` })).status).toBe(404)
    const r = await request(app).get(`${api}/reservations/lookup`).query({ ...q, code: `  ${q.code}  ` })
    expect(r.status).toBe(429)
    expect(r.body.error.retry_after).toBeGreaterThan(0)
  })
})

describe('Staf: check-in & pencarian', () => {
  it('check-in hanya di hari reservasi; tanggal lain ditolak 422', async () => {
    const staff = await loginStaff(request, app)
    const cust = await loginCustomer(request, app)
    const date = addDays(utils.todayWIB(), 9)
    const b = await request(app).post(`${api}/reservations`).set('Authorization', `Bearer ${cust}`).send(booking(date, '19-21', 'T08'))
    expect(b.status).toBe(201)
    const code = b.body.data.code
    const early = await request(app).patch(`${api}/staff/reservations/${code}`).set('Authorization', `Bearer ${staff}`).send({ action: 'check_in' })
    expect(early.status).toBe(422)
    await pool.query("UPDATE reservations SET reservation_date = $2, slot_id = '23-00' WHERE code = $1", [code, utils.todayWIB()])
    const ok = await request(app).patch(`${api}/staff/reservations/${code}`).set('Authorization', `Bearer ${staff}`).send({ action: 'check_in' })
    expect(ok.status).toBe(200)
    expect(ok.body.data.status).toBe('check_in')
  })

  it('pencarian dengan karakter wildcard (% dan _) diperlakukan literal', async () => {
    const staff = await loginStaff(request, app)
    const res = await request(app).get(`${api}/staff/reservations`).query({ q: '%' }).set('Authorization', `Bearer ${staff}`)
    expect(res.status).toBe(200)
    expect(res.body.data.items ?? res.body.data).toHaveLength(0)
  })
})

describe('Keuangan: validasi & impor', () => {
  it('parseRupiah: format Indonesia/Inggris/ilmiah benar, ambigu atau sampah ditolak (NaN)', () => {
    const p = finance.parseRupiah
    expect(p('1.500.000')).toBe(1500000)
    expect(p('Rp 1.500.000')).toBe(1500000)
    expect(p('1,500,000')).toBe(1500000)
    expect(p('1500000,50')).toBe(1500000.5)
    expect(p('1.500.000,50')).toBe(1500000.5)
    expect(p('1,500,000.50')).toBe(1500000.5)
    expect(p('1.500')).toBe(1500)
    expect(p('1500.5')).toBe(1500.5)
    expect(p('1e3')).toBe(1000)
    expect(p('1.5e6')).toBe(1500000)
    expect(p(250000)).toBe(250000)
    for (const bad of ['12abc', '-5', '', 'abc', '1.2.3,4,5', '1..5', null, undefined, NaN]) expect(Number.isNaN(p(bad))).toBe(true)
  })

  it('nominal pengeluaran 0.4 / 0 / 1e30 / id aneh -> 422 (bukan 500)', async () => {
    const staff = await loginStaff(request, app)
    const auth = { Authorization: `Bearer ${staff}` }
    for (const amount of [0.4, 0, -1, 1e30]) {
      const r = await request(app).post(`${api}/expenses`).set(auth).send({ date: utils.todayWIB(), category: 'Bahan baku', amount, note: 'x' })
      expect(r.status, `amount ${amount}`).toBe(422)
    }
    expect((await request(app).patch(`${api}/expenses/1abc`).set(auth).send({ amount: 1000 })).status).toBe(422)
    expect((await request(app).patch(`${api}/expenses/99999999999999999999`).set(auth).send({ date: utils.todayWIB(), category: 'Bahan baku', amount: 1000 })).status).toBe(422)
    expect((await request(app).get(`${api}/expenses`).query({ page: '99999999999999999999' }).set(auth)).status).toBe(422)
  })

  it('JSON rusak -> 400 BAD_JSON, badan > 1 MB -> 413', async () => {
    const bad = await request(app).post(`${api}/auth/login`).set('Content-Type', 'application/json').send('{"email": ')
    expect(bad.status).toBe(400)
    expect(bad.body.error.code).toBe('BAD_JSON')
    const big = await request(app).post(`${api}/auth/login`).set('Content-Type', 'application/json').send(JSON.stringify({ email: 'a@b.co', password: 'x'.repeat(1_300_000) }))
    expect(big.status).toBe(413)
  })

  it('impor CSV: notasi ilmiah dibaca benar, baris buruk dilaporkan, komit massal menimpa harian', async () => {
    const staff = await loginStaff(request, app)
    const d1 = addDays(utils.todayWIB(), -3)
    const d2 = addDays(utils.todayWIB(), -2)
    const csv = `tanggal,omzet\n${d1},1e6\n${d2},"1.250.000"\n2026-02-30,5\n${d1},10\n${addDays(utils.todayWIB(), -1)},abc\n`
    const prev = await request(app).post(`${api}/sales/import/preview`).set('Authorization', `Bearer ${staff}`).attach('file', Buffer.from(csv), 'omzet.csv')
    expect(prev.status).toBe(200)
    expect(prev.body.data.valid).toBe(2)
    expect(prev.body.data.errors_total).toBe(3)
    expect(prev.body.data.rows.map((r) => r.value)).toEqual([1000000, 1250000])
    const commit = await request(app).post(`${api}/sales/import/commit`).set('Authorization', `Bearer ${staff}`).attach('file', Buffer.from(csv), 'omzet.csv')
    expect(commit.status).toBe(200)
    const { rows } = await pool.query('SELECT revenue FROM daily_sales WHERE sale_date = $1', [d1])
    expect(Number(rows[0].revenue)).toBe(1000000)
  })

  it('impor melewati batas baris -> 422 FILE_INVALID; laporan galat dipangkas 100 baris', async () => {
    const staff = await loginStaff(request, app)
    const header = 'tanggal,omzet\n'
    const tooLong = header + Array.from({ length: 3701 }, (_, i) => `${addDays('2020-01-01', i)},1000`).join('\n')
    const r1 = await request(app).post(`${api}/sales/import/preview`).set('Authorization', `Bearer ${staff}`).attach('file', Buffer.from(tooLong), 'x.csv')
    expect(r1.status).toBe(422)
    const manyBad = header + Array.from({ length: 500 }, () => '2020-13-45,abc').join('\n')
    const r2 = await request(app).post(`${api}/sales/import/preview`).set('Authorization', `Bearer ${staff}`).attach('file', Buffer.from(manyBad), 'y.csv')
    expect(r2.body.data.errors).toHaveLength(100)
    expect(r2.body.data.errors_total).toBe(500)
  })
})

describe('Profil akun', () => {
  it('PATCH /auth/me memperbarui nama & HP (dinormalkan); email tidak bisa diubah', async () => {
    const t = await loginCustomer(request, app)
    const r = await request(app).patch(`${api}/auth/me`).set('Authorization', `Bearer ${t}`).send({ name: 'Raka Baru', phone: '0812 3456 7890', email: 'orang@lain.com' })
    expect([200, 422]).toContain(r.status)
    const ok = await request(app).patch(`${api}/auth/me`).set('Authorization', `Bearer ${t}`).send({ name: 'Raka Baru', phone: '081234567890' })
    expect(ok.status).toBe(200)
    expect(ok.body.data.name).toBe('Raka Baru')
    expect(ok.body.data.email).toBe('raka@email.com')
    const bad = await request(app).patch(`${api}/auth/me`).set('Authorization', `Bearer ${t}`).send({ name: 'R', phone: 'abc' })
    expect(bad.status).toBe(422)
  })

  it('ganti kata sandi: kata sandi lama salah ditolak, benar berhasil, login memakai yang baru', async () => {
    const t = await loginCustomer(request, app)
    const h = { Authorization: `Bearer ${t}` }
    const wrong = await request(app).post(`${api}/auth/change-password`).set(h).send({ current_password: 'salah-salah', new_password: 'kataSandiBaru123' })
    expect(wrong.status).toBe(422)
    const ok = await request(app).post(`${api}/auth/change-password`).set(h).send({ current_password: 'password123', new_password: 'kataSandiBaru123' })
    expect(ok.status).toBe(200)
    expect((await request(app).post(`${api}/auth/login`).send({ email: 'raka@email.com', password: 'password123' })).status).toBe(401)
    expect((await request(app).post(`${api}/auth/login`).send({ email: 'raka@email.com', password: 'kataSandiBaru123' })).status).toBe(200)
  })
})

describe('Konfigurasi production (fail-fast)', () => {
  const run = (envVars) => {
    try {
      execFileSync(process.execPath, ['--input-type=module', '-e', "import('./src/config/env.js').then((m) => m.assertProductionEnv())"], {
        env: { PATH: process.env.PATH, NODE_ENV: 'production', ...envVars },
        stdio: 'pipe',
      })
      return 0
    } catch (e) {
      return e.status
    }
  }
  const good = { JWT_SECRET: 'x'.repeat(10) + 'Rk9s-acak-yang-benar-benar-panjang-0123456789', DATABASE_URL: 'postgresql://u:p@h/db', CORS_ORIGIN: 'https://gain-circle-coffe.vercel.app' }
  it('menolak secret bawaan, secret contoh .env.example, secret pendek, dan CORS *', () => {
    expect(run({ ...good, JWT_SECRET: 'dev_secret_change_me_in_production_32chars' })).not.toBe(0)
    expect(run({ ...good, JWT_SECRET: 'ganti_dengan_secret_acak_minimal_32_karakter' })).not.toBe(0)
    expect(run({ ...good, JWT_SECRET: 'pendek' })).not.toBe(0)
    expect(run({ ...good, CORS_ORIGIN: '*' })).not.toBe(0)
    expect(run({ ...good, DATABASE_URL: '' })).not.toBe(0)
  })
  it('menerima konfigurasi yang benar', () => {
    expect(run(good)).toBe(0)
  })
})
