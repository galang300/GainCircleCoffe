import crypto from 'node:crypto'
import bcrypt from 'bcrypt'
import request from 'supertest'
import { beforeEach, describe, expect, it, vi } from 'vitest'

// Mock email & DB pool agar tes API Express + Joi + JWT + bcrypt dapat berjalan tanpa PostgreSQL daemon
const mem = {
  users: [],
  otps: [],
  revoked: new Set(),
  tables: [],
  tableLogs: [],
  reservations: [],
  resSeq: 200,
  histories: [],
  expenses: [],
  expSeq: 1,
  sales: new Map(),
  lastOtpSent: null,
}

vi.mock('../src/utils/email.js', () => ({
  sendOtpEmail: vi.fn(async ({ to, code, purpose }) => {
    mem.lastOtpSent = { to, code, purpose }
    return { delivered: true, mode: 'test' }
  }),
}))

function runMockQuery(sql, params = []) {
  const s = sql.replace(/\s+/g, ' ').trim()

  if (s.startsWith('SELECT 1 FROM revoked_tokens')) {
    return { rowCount: mem.revoked.has(params[0]) ? 1 : 0, rows: [] }
  }
  if (s.startsWith('INSERT INTO revoked_tokens')) {
    mem.revoked.add(params[0])
    return { rowCount: 1, rows: [] }
  }
  if (s.startsWith('SELECT id, name, email, phone, role, is_verified FROM users WHERE id =')) {
    const u = mem.users.find((x) => x.id === params[0])
    return { rowCount: u ? 1 : 0, rows: u ? [u] : [] }
  }
  if (s.startsWith('SELECT id FROM users WHERE email =')) {
    const u = mem.users.find((x) => x.email === params[0])
    return { rowCount: u ? 1 : 0, rows: u ? [{ id: u.id }] : [] }
  }
  if (s.startsWith('INSERT INTO users')) {
    const u = {
      id: crypto.randomUUID(),
      name: params[0],
      email: params[1],
      phone: params[2],
      password_hash: params[3],
      role: 'customer',
      is_verified: false,
    }
    mem.users.push(u)
    return { rowCount: 1, rows: [u] }
  }
  if (s.includes("FROM users WHERE email = $1 AND role = 'customer'")) {
    const u = mem.users.find((x) => x.email === params[0] && x.role === 'customer')
    return { rowCount: u ? 1 : 0, rows: u ? [u] : [] }
  }
  if (s.includes("FROM users WHERE email = $1 AND role IN ('staff', 'owner')")) {
    const u = mem.users.find((x) => x.email === params[0] && ['staff', 'owner'].includes(x.role))
    return { rowCount: u ? 1 : 0, rows: u ? [u] : [] }
  }
  if (s.startsWith('SELECT id, name, email, phone, role, is_verified FROM users WHERE email =')) {
    const u = mem.users.find((x) => x.email === params[0])
    return { rowCount: u ? 1 : 0, rows: u ? [u] : [] }
  }
  if (s.startsWith('SELECT id, role, is_verified FROM users WHERE email =')) {
    const u = mem.users.find((x) => x.email === params[0])
    return { rowCount: u ? 1 : 0, rows: u ? [u] : [] }
  }
  if (s.startsWith('UPDATE users SET is_verified = TRUE')) {
    const u = mem.users.find((x) => x.id === params[0])
    if (u) u.is_verified = true
    return { rowCount: u ? 1 : 0, rows: [] }
  }
  if (s.startsWith('UPDATE otp_codes SET used_at = NOW() WHERE email =')) {
    mem.otps.forEach((o) => {
      if (o.email === params[0] && o.purpose === params[1] && !o.used_at) o.used_at = new Date()
    })
    return { rowCount: 1, rows: [] }
  }
  if (s.startsWith('INSERT INTO otp_codes')) {
    const o = {
      id: mem.otps.length + 1,
      email: params[0],
      purpose: params[1],
      code_hash: params[2],
      attempts_left: params[3],
      expires_at: new Date(Date.now() + params[4] * 60_000),
      resend_available_at: new Date(Date.now() + params[5] * 1000),
      used_at: null,
      created_at: new Date(),
    }
    mem.otps.push(o)
    return { rowCount: 1, rows: [o] }
  }
  if (s.includes('FROM otp_codes WHERE email = $1 AND purpose = $2 AND used_at IS NULL')) {
    const list = mem.otps
      .filter((o) => o.email === params[0] && o.purpose === params[1] && !o.used_at)
      .sort((a, b) => b.id - a.id)
    const o = list[0]
    return { rowCount: o ? 1 : 0, rows: o ? [o] : [] }
  }
  if (s.startsWith('UPDATE otp_codes SET attempts_left = $2 WHERE id = $1')) {
    const o = mem.otps.find((x) => x.id === params[0])
    o.attempts_left = params[1]
    return { rowCount: 1, rows: [] }
  }
  if (s.startsWith('UPDATE otp_codes SET used_at = NOW(), verified_at = NOW() WHERE id =')) {
    const o = mem.otps.find((x) => x.id === params[0])
    if (o) {
      o.used_at = new Date()
      o.verified_at = new Date()
    }
    return { rowCount: 1, rows: [] }
  }
  // resend: baris OTP terbaru (apa pun status pakainya) + cek jendela tantangan
  if (s.startsWith('SELECT resend_available_at, verified_at FROM otp_codes')) {
    const o = mem.otps
      .filter((x) => x.email === params[0] && x.purpose === params[1])
      .sort((a, b) => b.id - a.id)[0]
    return { rowCount: o ? 1 : 0, rows: o ? [o] : [] }
  }
  if (s.startsWith('SELECT 1 FROM otp_codes WHERE email = $1 AND purpose = $2 AND verified_at IS NULL')) {
    const hit = mem.otps.some(
      (x) =>
        x.email === params[0] &&
        x.purpose === params[1] &&
        !x.verified_at &&
        Date.now() - x.created_at.getTime() < params[2] * 60_000,
    )
    return { rowCount: hit ? 1 : 0, rows: hit ? [{ '?column?': 1 }] : [] }
  }
  if (s.startsWith('SELECT COUNT(*)::int AS total FROM otp_codes WHERE email = $1 AND purpose = $2 AND verified_at IS NULL')) {
    const total = mem.otps.filter(
      (x) =>
        x.email === params[0] &&
        x.purpose === params[1] &&
        !x.verified_at &&
        Date.now() - x.created_at.getTime() < params[2] * 60_000,
    ).length
    return { rowCount: 1, rows: [{ total }] }
  }

  // Tables
  if (s.startsWith('SELECT id, shape, x, y, w, h, seats, area FROM tables')) {
    return { rowCount: mem.tables.length, rows: mem.tables }
  }
  if (s.startsWith('SELECT id, physical_status FROM tables')) {
    return { rowCount: mem.tables.length, rows: mem.tables }
  }
  if (s.startsWith('SELECT id, seats, physical_status FROM tables WHERE id =')) {
    const t = mem.tables.find((x) => x.id === params[0])
    return { rowCount: t ? 1 : 0, rows: t ? [t] : [] }
  }
  if (s.startsWith('SELECT physical_status FROM tables WHERE id =')) {
    const t = mem.tables.find((x) => x.id === params[0])
    return { rowCount: t ? 1 : 0, rows: t ? [t] : [] }
  }
  if (s.startsWith('UPDATE tables SET physical_status =')) {
    const t = mem.tables.find((x) => x.id === params[1])
    if (!t) return { rowCount: 0, rows: [] }
    t.physical_status = params[0]
    return { rowCount: 1, rows: [{ id: t.id, status: t.physical_status }] }
  }
  if (s.startsWith('INSERT INTO table_status_logs')) {
    const entry = {
      id: mem.tableLogs.length + 1,
      table: params[0],
      status: params[1],
      by: params[3],
      at: new Date(),
    }
    mem.tableLogs.unshift(entry)
    return { rowCount: 1, rows: [entry] }
  }
  if (s.includes('FROM table_status_logs')) {
    return { rowCount: mem.tableLogs.length, rows: mem.tableLogs }
  }

  // Reconcile queries
  if (s.includes("WHERE status = 'dikonfirmasi'") && s.includes('FOR UPDATE SKIP LOCKED')) {
    const [today, overdueSlots] = params
    const rows = mem.reservations.filter(
      (r) =>
        r.status === 'dikonfirmasi' &&
        (r.reservation_date < today ||
          (r.reservation_date === today && overdueSlots.includes(r.slot_id))),
    )
    return { rowCount: rows.length, rows }
  }
  if (s.includes("WHERE status = 'check_in'") && s.includes('FOR UPDATE SKIP LOCKED')) {
    const [today, endedSlots] = params
    const rows = mem.reservations.filter(
      (r) =>
        r.status === 'check_in' &&
        (r.reservation_date < today ||
          (r.reservation_date === today && endedSlots.includes(r.slot_id))),
    )
    return { rowCount: rows.length, rows }
  }
  if (s.includes("UPDATE reservations SET status = 'no_show'")) {
    const r = mem.reservations.find((x) => x.id === params[0])
    if (r) r.status = 'no_show'
    return { rowCount: r ? 1 : 0, rows: [] }
  }
  if (s.includes("UPDATE reservations SET status = 'selesai'")) {
    const r = mem.reservations.find((x) => x.id === params[0])
    if (r) r.status = 'selesai'
    return { rowCount: r ? 1 : 0, rows: [] }
  }
  if (s.startsWith('UPDATE tables t SET physical_status')) {
    const [today, activeSlot] = params
    const bookedIds = new Set(
      mem.reservations
        .filter(
          (r) =>
            r.reservation_date === today &&
            r.slot_id === activeSlot &&
            r.status === 'dikonfirmasi',
        )
        .map((r) => r.table_id),
    )
    const updated = []
    for (const t of mem.tables) {
      if (bookedIds.has(t.id) && t.physical_status === 'kosong') {
        t.physical_status = 'dipesan'
        updated.push({ id: t.id })
      }
    }
    return { rowCount: updated.length, rows: updated }
  }
  if (s.startsWith('UPDATE tables SET physical_status =') && s.includes('RETURNING id')) {
    const t = mem.tables.find((x) => x.id === params[0])
    if (t && s.includes("physical_status = 'dipesan'") && t.physical_status === 'dipesan') {
      t.physical_status = 'kosong'
      return { rowCount: 1, rows: [{ id: t.id }] }
    }
    if (t && s.includes("physical_status = 'terisi'") && t.physical_status === 'terisi') {
      t.physical_status = 'perlu_disiapkan'
      return { rowCount: 1, rows: [{ id: t.id }] }
    }
    return { rowCount: 0, rows: [] }
  }

  // Reservations
  if (s.startsWith('SELECT slot_id, table_id, status FROM reservations')) {
    const rows = mem.reservations.filter(
      (r) => r.reservation_date === params[0] && params[1].includes(r.status),
    )
    return { rowCount: rows.length, rows }
  }
  if (s.includes('WHERE user_id = $1 AND idempotency_key = $2')) {
    const r = mem.reservations.find(
      (x) => x.user_id === params[0] && x.idempotency_key === params[1],
    )
    return { rowCount: r ? 1 : 0, rows: r ? [r] : [] }
  }
  if (s.startsWith('SELECT id FROM users WHERE id = $1 FOR UPDATE')) {
    return { rowCount: 1, rows: [{ id: params[0] }] }
  }
  if (s.startsWith('SELECT COUNT(*)::int AS total, COUNT(*) FILTER')) {
    const [userId, date, slot, today] = params
    const mine = mem.reservations.filter(
      (r) => r.user_id === userId && ['dikonfirmasi', 'check_in'].includes(r.status) && r.reservation_date >= today,
    )
    return {
      rowCount: 1,
      rows: [{ total: mine.length, same_slot: mine.filter((r) => r.reservation_date === date && r.slot_id === slot).length }],
    }
  }
  if (s.startsWith("SELECT nextval('reservation_code_seq')")) {
    return { rowCount: 1, rows: [{ seq: mem.resSeq++ }] }
  }
  if (s.startsWith('INSERT INTO reservations')) {
    const blocking = ['dikonfirmasi', 'check_in', 'selesai']
    const conflict = mem.reservations.find(
      (r) =>
        r.reservation_date === params[5] &&
        r.slot_id === params[6] &&
        r.table_id === params[7] &&
        blocking.includes(r.status),
    )
    if (conflict) {
      const err = new Error('duplicate')
      err.code = '23505'
      err.constraint = 'uq_active_reservation_slot'
      throw err
    }
    const created = {
      id: mem.reservations.length + 1,
      code: params[0],
      user_id: params[1],
      customer_name: params[2],
      customer_phone: params[3],
      customer_email: params[4],
      reservation_date: params[5],
      slot_id: params[6],
      table_id: params[7],
      guests: params[8],
      purpose: params[9],
      note: params[10],
      status: 'dikonfirmasi',
      idempotency_key: params[11],
    }
    mem.reservations.push(created)
    return { rowCount: 1, rows: [created] }
  }
  if (s.startsWith('INSERT INTO reservation_histories')) {
    mem.histories.push({
      reservation_id: params[0],
      text: params[1],
      created_at: new Date(),
    })
    return { rowCount: 1, rows: [] }
  }
  if (s.includes('FROM reservations WHERE UPPER(code) = UPPER($1) AND RIGHT(customer_phone, 4) = $2')) {
    const r = mem.reservations.find(
      (x) =>
        x.code.toUpperCase() === params[0].toUpperCase() && x.customer_phone.slice(-4) === params[1],
    )
    return { rowCount: r ? 1 : 0, rows: r ? [r] : [] }
  }
  if (s.includes('FROM reservations WHERE UPPER(code) = UPPER($1) AND user_id = $2')) {
    const r = mem.reservations.find(
      (x) => x.code.toUpperCase() === params[0].toUpperCase() && x.user_id === params[1],
    )
    return { rowCount: r ? 1 : 0, rows: r ? [r] : [] }
  }
  if (s.includes('FROM reservations WHERE UPPER(code) = UPPER($1) FOR UPDATE')) {
    const r = mem.reservations.find((x) => x.code.toUpperCase() === params[0].toUpperCase())
    return { rowCount: r ? 1 : 0, rows: r ? [r] : [] }
  }
  if (s.includes('FROM reservations WHERE UPPER(code) = UPPER($1)')) {
    const r = mem.reservations.find((x) => x.code.toUpperCase() === params[0].toUpperCase())
    return { rowCount: r ? 1 : 0, rows: r ? [r] : [] }
  }
  if (s.includes('FROM reservation_histories WHERE reservation_id = $1')) {
    const rows = mem.histories
      .filter((h) => h.reservation_id === params[0])
      .map((h) => ({ at: h.created_at, text: h.text }))
    return { rowCount: rows.length, rows }
  }
  if (s.startsWith('UPDATE reservations SET status =')) {
    const r = mem.reservations.find((x) => x.id === params[1])
    if (r) r.status = params[0]
    return { rowCount: r ? 1 : 0, rows: [] }
  }

  return { rowCount: 0, rows: [] }
}

vi.mock('../src/db/pool.js', () => ({
  pool: { end: vi.fn() },
  query: vi.fn(async (sql, params) => runMockQuery(sql, params)),
  withTransaction: vi.fn(async (fn) =>
    fn({ query: async (sql, params) => runMockQuery(sql, params) }),
  ),
}))

const { default: app } = await import('../src/app.js')
const { TABLE_LAYOUT } = await import('../src/config/constants.js')
const { addDays, currentSlotId, todayWIB } = await import('../src/utils/time.js')
const { reconcileReservationsAndTables } = await import(
  '../src/modules/reservations/reconcile.service.js'
)
const { resetLookupRateLimits } = await import('../src/modules/reservations/reservations.service.js')

async function seedMemoryDb() {
  mem.users = [
    {
      id: 'cust-1',
      name: 'Raka Pratama',
      email: 'raka@email.com',
      phone: '081200001234',
      password_hash: await bcrypt.hash('password123', 4),
      role: 'customer',
      is_verified: true,
    },
    {
      id: 'staff-1',
      name: 'Sari Wulandari',
      email: 'staf@gaincircle.id',
      phone: '081200005678',
      password_hash: await bcrypt.hash('staf12345', 4),
      role: 'staff',
      is_verified: true,
    },
    {
      id: 'owner-1',
      name: 'Bayu Anggoro',
      email: 'owner@gaincircle.id',
      phone: '081200009012',
      password_hash: await bcrypt.hash('owner12345', 4),
      role: 'owner',
      is_verified: true,
    },
  ]
  mem.otps = []
  mem.revoked.clear()
  mem.tables = TABLE_LAYOUT.map((t) => ({ ...t, physical_status: 'kosong' }))
  mem.tableLogs = []
  mem.reservations = []
  mem.resSeq = 200
  mem.histories = []
  mem.expenses = []
  mem.expSeq = 1
  mem.sales.clear()
  mem.lastOtpSent = null
  resetLookupRateLimits()
}

describe('Gain Circle Core Backend API', () => {
  beforeEach(async () => {
    await seedMemoryDb()
  })

  it('GET /api/v1/health returns ok', async () => {
    const res = await request(app).get('/api/v1/health')
    expect(res.status).toBe(200)
    expect(res.body.success).toBe(true)
    expect(res.body.data.status).toBe('ok')
  })

  it('Customer register -> email OTP verification -> direct login without OTP', async () => {
    const reg = await request(app).post('/api/v1/auth/register').send({
      name: 'Budi Santoso',
      email: 'budi@email.com',
      phone: '+6281234567890',
      password: 'password123',
    })
    expect(reg.status).toBe(201)
    expect(reg.body.data.requires_otp).toBe(true)
    expect(mem.lastOtpSent?.purpose).toBe('email_verification')

    const code = mem.lastOtpSent.code
    // Wrong OTP attempt
    const badOtp = await request(app).post('/api/v1/auth/otp/verify').send({
      email: 'budi@email.com',
      code: '000000',
    })
    expect(badOtp.status).toBe(422)
    expect(badOtp.body.error.code).toBe('OTP_INVALID')
    expect(badOtp.body.error.meta.attempts_left).toBe(2)

    // Correct OTP activates account & returns JWT
    const verify = await request(app).post('/api/v1/auth/otp/verify').send({
      email: 'budi@email.com',
      code,
    })
    expect(verify.status).toBe(200)
    expect(verify.body.data.token).toBeTruthy()
    expect(verify.body.data.user.role).toBe('customer')

    // Subsequent login does NOT require OTP
    const login = await request(app).post('/api/v1/auth/login').send({
      email: 'budi@email.com',
      password: 'password123',
    })
    expect(login.status).toBe(200)
    expect(login.body.data.requires_otp).toBe(false)
    expect(login.body.data.token).toBeTruthy()
  })

  it('Staff/Owner login always requires 2FA OTP and enforces role guard', async () => {
    const login = await request(app).post('/api/v1/staff/auth/login').send({
      email: 'staf@gaincircle.id',
      password: 'staf12345',
    })
    expect(login.status).toBe(200)
    expect(login.body.data.requires_otp).toBe(true)
    expect(mem.lastOtpSent?.purpose).toBe('staff_2fa')

    const verify = await request(app).post('/api/v1/staff/auth/otp/verify').send({
      email: 'staf@gaincircle.id',
      code: mem.lastOtpSent.code,
    })
    expect(verify.status).toBe(200)
    expect(verify.body.data.user.role).toBe('staff')
    const staffToken = verify.body.data.token

    // Customer cannot access staff route
    const custLogin = await request(app).post('/api/v1/auth/login').send({
      email: 'raka@email.com',
      password: 'password123',
    })
    const forbidden = await request(app)
      .get('/api/v1/staff/tables/status')
      .set('Authorization', `Bearer ${custLogin.body.data.token}`)
    expect(forbidden.status).toBe(403)

    // Staff can access table status and update it
    const okStatus = await request(app)
      .get('/api/v1/staff/tables/status')
      .set('Authorization', `Bearer ${staffToken}`)
    expect(okStatus.status).toBe(200)
    expect(okStatus.body.data).toHaveLength(10)
  })

  it('Joi memvalidasi parameter URL (kode tiket, ID meja, ID pengeluaran)', async () => {
    await request(app).post('/api/v1/staff/auth/login').send({
      email: 'staf@gaincircle.id',
      password: 'staf12345',
    })
    const verify = await request(app).post('/api/v1/staff/auth/otp/verify').send({
      email: 'staf@gaincircle.id',
      code: mem.lastOtpSent.code,
    })
    const auth = { Authorization: `Bearer ${verify.body.data.token}` }

    const badCode = await request(app).get('/api/v1/staff/reservations/bukan-kode').set(auth)
    expect(badCode.status).toBe(422)
    expect(badCode.body.error.code).toBe('VALIDATION')
    expect(badCode.body.error.fields.code).toBe('Kode tiket tidak valid.')

    const badPatch = await request(app)
      .patch('/api/v1/staff/reservations/DROP%20TABLE')
      .set(auth)
      .send({ action: 'check_in' })
    expect(badPatch.status).toBe(422)

    const badTable = await request(app)
      .patch('/api/v1/staff/tables/meja-1/status')
      .set(auth)
      .send({ status: 'kosong' })
    expect(badTable.status).toBe(422)
    expect(badTable.body.error.fields.id).toBe('ID meja tidak valid.')

    const badExpense = await request(app)
      .patch('/api/v1/expenses/abc')
      .set(auth)
      .send({ date: '2026-12-10', category: 'Bahan baku', amount: 1000 })
    expect(badExpense.status).toBe(422)
    expect(badExpense.body.error.fields.id).toBe('ID catatan tidak valid.')

    // Kode berformat benar tapi tidak ada tetap 404 (lolos validasi)
    const missing = await request(app).get('/api/v1/staff/reservations/gc-2612-9999').set(auth)
    expect(missing.status).toBe(404)
  })

  it('Reservations: Joi validation, idempotency, double-booking 409, and lookup rate limit 429', async () => {
    const custLogin = await request(app).post('/api/v1/auth/login').send({
      email: 'raka@email.com',
      password: 'password123',
    })
    const token = custLogin.body.data.token
    const date = addDays(todayWIB(), 3)

    // Exceeds T01 seat capacity (2)
    const overCap = await request(app)
      .post('/api/v1/reservations')
      .set('Authorization', `Bearer ${token}`)
      .send({ date, slot: '19-21', table_id: 'T01', guests: 4, purpose: 'Nongkrong' })
    expect(overCap.status).toBe(422)
    expect(overCap.body.error.fields.guests).toMatch(/Maks. 2/)

    // Create valid reservation with Idempotency-Key
    const first = await request(app)
      .post('/api/v1/reservations')
      .set('Authorization', `Bearer ${token}`)
      .set('Idempotency-Key', 'idem-abc-1')
      .send({ date, slot: '19-21', table_id: 'T06', guests: 3, purpose: 'Nongkrong' })
    expect(first.status).toBe(201)
    const code = first.body.data.code

    // Same Idempotency-Key returns same reservation
    const replay = await request(app)
      .post('/api/v1/reservations')
      .set('Authorization', `Bearer ${token}`)
      .set('Idempotency-Key', 'idem-abc-1')
      .send({ date, slot: '19-21', table_id: 'T06', guests: 3, purpose: 'Nongkrong' })
    expect(replay.body.data.code).toBe(code)

    // Different Idempotency-Key on same slot/table triggers 409
    const conflict = await request(app)
      .post('/api/v1/reservations')
      .set('Authorization', `Bearer ${token}`)
      .set('Idempotency-Key', 'idem-abc-2')
      .send({ date, slot: '19-21', table_id: 'T06', guests: 2, purpose: 'Nongkrong' })
    expect(conflict.status).toBe(409)
    expect(conflict.body.error.code).toBe('TABLE_ALREADY_BOOKED')

    // Public lookup works
    const found = await request(app)
      .get('/api/v1/reservations/lookup')
      .query({ code, phone4: '1234' })
    expect(found.status).toBe(200)
    expect(found.body.data.code).toBe(code)

    // 5 consecutive failed lookups trigger 429
    for (let i = 0; i < 5; i++) {
      await request(app).get('/api/v1/reservations/lookup').query({ code: 'GC-0000-0000', phone4: '0000' })
    }
    const limited = await request(app)
      .get('/api/v1/reservations/lookup')
      .query({ code: 'GC-0000-0000', phone4: '0000' })
    expect(limited.status).toBe(429)
    expect(limited.body.error.code).toBe('RATE_LIMITED')
    expect(limited.body.error.retry_after).toBeGreaterThan(0)
  })

  it('Staff reservation lifecycle (no-show guard, check-in) and JWT logout revocation', async () => {
    const custLogin = await request(app).post('/api/v1/auth/login').send({
      email: 'raka@email.com',
      password: 'password123',
    })
    const custToken = custLogin.body.data.token
    const date = addDays(todayWIB(), 2)

    const booked = await request(app)
      .post('/api/v1/reservations')
      .set('Authorization', `Bearer ${custToken}`)
      .send({ date, slot: '19-21', table_id: 'T05', guests: 4, purpose: 'Meeting / kerja' })
    expect(booked.status).toBe(201)
    const code = booked.body.data.code

    await request(app).post('/api/v1/staff/auth/login').send({
      email: 'owner@gaincircle.id',
      password: 'owner12345',
    })
    const ownerVerify = await request(app).post('/api/v1/staff/auth/otp/verify').send({
      email: 'owner@gaincircle.id',
      code: mem.lastOtpSent.code,
    })
    const ownerToken = ownerVerify.body.data.token

    // Future slot cannot be marked no_show
    const earlyNoShow = await request(app)
      .patch(`/api/v1/staff/reservations/${code}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ action: 'no_show' })
    expect(earlyNoShow.status).toBe(422)
    expect(earlyNoShow.body.error.code).toBe('NOT_ALLOWED')

    // Check-in untuk tanggal lain ditolak (hanya sah di hari reservasi)
    const futureCheckIn = await request(app)
      .patch(`/api/v1/staff/reservations/${code}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ action: 'check_in' })
    expect(futureCheckIn.status).toBe(422)
    expect(futureCheckIn.body.error.code).toBe('NOT_ALLOWED')

    // Pada hari-H (slot terakhir, selalu masih berjalan/akan datang) check-in berhasil dan tercatat di riwayat
    const row = mem.reservations.find((r) => r.code === code)
    row.reservation_date = todayWIB()
    row.slot_id = '23-00'
    const checkIn = await request(app)
      .patch(`/api/v1/staff/reservations/${code}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ action: 'check_in' })
    expect(checkIn.status).toBe(200)
    expect(checkIn.body.data.status).toBe('check_in')
    expect(checkIn.body.data.history).toHaveLength(2)

    // Logout revokes JWT immediately
    await request(app).post('/api/v1/auth/logout').set('Authorization', `Bearer ${custToken}`)
    const meAfterLogout = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${custToken}`)
    expect(meAfterLogout.status).toBe(401)
  })

  it('Auto-reconcile marks overdue dikonfirmasi -> no_show, ended check_in -> selesai, and reflects walk-in terisi on live availability', async () => {
    const yesterday = addDays(todayWIB(), -1)
    mem.reservations.push(
      {
        id: 901,
        code: 'GC-2612-0901',
        user_id: 'cust-1',
        customer_name: 'Raka Pratama',
        customer_phone: '081200001234',
        customer_email: 'raka@email.com',
        reservation_date: yesterday,
        slot_id: '19-21',
        table_id: 'T02',
        guests: 2,
        purpose: 'Nongkrong',
        note: '',
        status: 'dikonfirmasi',
      },
      {
        id: 902,
        code: 'GC-2612-0902',
        user_id: 'cust-1',
        customer_name: 'Raka Pratama',
        customer_phone: '081200001234',
        customer_email: 'raka@email.com',
        reservation_date: yesterday,
        slot_id: '17-19',
        table_id: 'T03',
        guests: 2,
        purpose: 'Nongkrong',
        note: '',
        status: 'check_in',
      },
    )

    await reconcileReservationsAndTables()
    expect(mem.reservations.find((r) => r.id === 901).status).toBe('no_show')
    expect(mem.reservations.find((r) => r.id === 902).status).toBe('selesai')

    // Staff marks T04 as 'terisi' (walk-in) and live availability reflects it
    await request(app).post('/api/v1/staff/auth/login').send({
      email: 'staf@gaincircle.id',
      password: 'staf12345',
    })
    const staffVerify = await request(app).post('/api/v1/staff/auth/otp/verify').send({
      email: 'staf@gaincircle.id',
      code: mem.lastOtpSent.code,
    })
    const staffToken = staffVerify.body.data.token

    const upd = await request(app)
      .patch('/api/v1/staff/tables/T04/status')
      .set('Authorization', `Bearer ${staffToken}`)
      .send({ status: 'terisi' })
    expect(upd.status).toBe(200)

    const liveSlot = currentSlotId()
    if (liveSlot) {
      const av = await request(app)
        .get('/api/v1/availability')
        .query({ date: todayWIB(), slot: liveSlot })
      expect(av.status).toBe(200)
      const t04 = av.body.data.tables.find((t) => t.id === 'T04')
      expect(t04.status).toBe('booked')
      expect(t04.display_status).toBe('terisi')
      expect(av.body.data.live?.slot).toBe(liveSlot)
    }
  })
})
