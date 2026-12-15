import {
  BLOCKING_STATUSES,
  MAX_BOOKING_DAYS_AHEAD,
  MAX_GUESTS,
  PURPOSES,
  SLOTS,
  slotById,
} from '../../config/constants.js'
import { env } from '../../config/env.js'
import { query, withTransaction } from '../../db/pool.js'
import { AppError } from '../../utils/errors.js'
import { broadcastTablesUpdated } from '../../utils/realtime.js'
import { currentSlotId, futureLimit, isSlotPast, isValidDate, todayWIB } from '../../utils/time.js'
import { reconcileReservationsAndTables } from './reconcile.service.js'

const SLOT_ORDER_SQL = `
  CASE slot_id
    WHEN '07-09' THEN 1
    WHEN '09-11' THEN 2
    WHEN '11-13' THEN 3
    WHEN '13-15' THEN 4
    WHEN '15-17' THEN 5
    WHEN '17-19' THEN 6
    WHEN '19-21' THEN 7
    WHEN '21-23' THEN 8
    WHEN '23-00' THEN 9
    ELSE 99
  END
`

export const toReservationItem = (r) => ({
  code: r.code,
  name: r.customer_name,
  table: r.table_id,
  slot: r.slot_id,
  date: r.reservation_date,
  guests: r.guests,
  status: r.status,
})

// Pembatas laju /reservations/lookup (memori proses): 5 percobaan GAGAL per 60 detik, dihitung per IP
// DAN per kode tiket (jadi menebak 4 digit untuk satu tiket dari banyak IP tetap terhenti).
// Entri kedaluwarsa dibersihkan berkala agar Map tidak membengkak.
const lookupFailures = new Map()
const LOOKUP_MAX_FAILS = 5
const LOOKUP_WINDOW_MS = 60_000

const lookupKeys = (ip, code) => [`ip:${ip}`, `code:${String(code || '').trim().toUpperCase()}`]

function recentFailures(key, now = Date.now()) {
  const list = (lookupFailures.get(key) || []).filter((t) => now - t < LOOKUP_WINDOW_MS)
  if (list.length > 0) lookupFailures.set(key, list)
  else lookupFailures.delete(key)
  return list
}

export function checkLookupRateLimit(ip, code) {
  const now = Date.now()
  for (const key of lookupKeys(ip, code)) {
    const list = recentFailures(key, now)
    if (list.length >= LOOKUP_MAX_FAILS) {
      const retryAfter = Math.max(1, Math.ceil((list[0] + LOOKUP_WINDOW_MS - now) / 1000))
      throw new AppError(
        429,
        'RATE_LIMITED',
        'Terlalu banyak percobaan. Tunggu sebentar lalu coba lagi.',
        { retry_after: retryAfter },
      )
    }
  }
}

export function recordLookupFailure(ip, code) {
  const now = Date.now()
  for (const key of lookupKeys(ip, code)) {
    lookupFailures.set(key, [...recentFailures(key, now), now])
  }
}

export function resetLookupRateLimits() {
  lookupFailures.clear()
}

setInterval(() => {
  const now = Date.now()
  for (const key of [...lookupFailures.keys()]) recentFailures(key, now)
}, LOOKUP_WINDOW_MS).unref()

export async function listTables() {
  const res = await query(
    'SELECT id, shape, x, y, w, h, seats, area FROM tables ORDER BY id ASC',
  )
  return res.rows
}

export async function getAvailability(date, slotId) {
  await reconcileReservationsAndTables()

  const tablesRes = await query('SELECT id, physical_status FROM tables ORDER BY id ASC')
  const tables = tablesRes.rows
  const isToday = date === todayWIB()
  const activeSlotNow = currentSlotId()

  const bookedRes = await query(
    `SELECT slot_id, table_id, status
     FROM reservations
     WHERE reservation_date = $1
       AND status = ANY($2::text[])`,
    [date, BLOCKING_STATUSES],
  )

  const bookedBySlot = new Map()
  for (const row of bookedRes.rows) {
    if (!bookedBySlot.has(row.slot_id)) bookedBySlot.set(row.slot_id, new Map())
    bookedBySlot.get(row.slot_id).set(row.table_id, row.status)
  }

  const computeForSlot = (targetSlot) => {
    const isLive = isToday && targetSlot === activeSlotNow
    const slotMap = bookedBySlot.get(targetSlot) || new Map()
    return tables.map((t) => {
      const resStatus = slotMap.get(t.id)
      let displayStatus = 'kosong'

      if (isLive) {
        if (resStatus === 'check_in' || t.physical_status === 'terisi') {
          displayStatus = 'terisi'
        } else if (t.physical_status === 'perlu_disiapkan') {
          displayStatus = 'perlu_disiapkan'
        } else if (resStatus || t.physical_status === 'dipesan') {
          displayStatus = 'dipesan'
        }
      } else if (resStatus) {
        displayStatus = 'dipesan'
      }

      return {
        id: t.id,
        status: displayStatus === 'kosong' ? 'free' : 'booked',
        display_status: displayStatus,
      }
    })
  }

  if (slotId) {
    const result = computeForSlot(slotId)
    return {
      date,
      slot: slotId,
      is_live_slot: isToday && slotId === activeSlotNow,
      tables: result,
      full: result.every((t) => t.status !== 'free'),
      live:
        isToday && activeSlotNow
          ? { slot: activeSlotNow, tables: computeForSlot(activeSlotNow) }
          : null,
    }
  }

  return {
    date,
    slots: SLOTS.map((s) => {
      const list = computeForSlot(s.id)
      return {
        slot: s.id,
        total: tables.length,
        free: list.filter((t) => t.status === 'free').length,
      }
    }),
  }
}

export async function createReservation(user, body, idempotencyKey) {
  const { date, slot: slotId, table_id: tableId, guests, purpose, note = '' } = body

  if (idempotencyKey) {
    const existing = await query(
      `SELECT code, customer_name, table_id, slot_id, reservation_date, guests, status
       FROM reservations
       WHERE user_id = $1 AND idempotency_key = $2`,
      [user.id, idempotencyKey],
    )
    if (existing.rowCount > 0) {
      return toReservationItem(existing.rows[0])
    }
  }

  await reconcileReservationsAndTables()

  const slot = slotById(slotId)
  const tableRes = await query('SELECT id, seats, physical_status FROM tables WHERE id = $1', [
    tableId,
  ])
  const table = tableRes.rows[0]

  const fields = {}
  const today = todayWIB()
  if (!isValidDate(date) || date < today || date > futureLimit(MAX_BOOKING_DAYS_AHEAD)) {
    fields.date = `Tanggal harus hari ini sampai ${MAX_BOOKING_DAYS_AHEAD} hari ke depan`
  }
  if (!slot) fields.slot = 'Slot tidak valid'
  if (!table) fields.table_id = 'Meja tidak valid'
  if (!Number.isInteger(guests) || guests < 1 || guests > MAX_GUESTS) {
    fields.guests = `Jumlah tamu 1–${MAX_GUESTS}`
  } else if (table && guests > table.seats) {
    fields.guests = `Maks. ${table.seats} untuk meja ${table.id}`
  }
  if (!PURPOSES.includes(purpose)) fields.purpose = 'Keperluan tidak valid'
  if (String(note || '').length > 200) fields.note = 'Catatan maks. 200 karakter'

  if (Object.keys(fields).length > 0) {
    throw new AppError(422, 'VALIDATION', 'Ada isian yang perlu diperbaiki.', { fields })
  }

  if (isSlotPast(date, slot)) {
    throw new AppError(422, 'SLOT_PAST', 'Slot ini sudah lewat. Pilih slot berikutnya.')
  }

  try {
    const result = await withTransaction(async (client) => {
      // Cek status fisik meja bila reservasi untuk slot yang sedang berjalan saat ini
      const liveNow = date === todayWIB() && slotId === currentSlotId()
      if (liveNow) {
        const freshTable = await client.query(
          'SELECT physical_status FROM tables WHERE id = $1 FOR SHARE',
          [table.id],
        )
        const phys = freshTable.rows[0]?.physical_status
        if (phys === 'terisi' || phys === 'perlu_disiapkan') {
          throw new AppError(
            409,
            'TABLE_ALREADY_BOOKED',
            'Meja sudah dipesan. Pilih meja atau jam lain.',
          )
        }
      }

      // Batas per akun (anti-"borong meja"). Baris pengguna dikunci agar permintaan paralel
      // dari akun yang sama diperiksa berurutan dan batas tidak bisa ditembus serentak.
      await client.query('SELECT id FROM users WHERE id = $1 FOR UPDATE', [user.id])
      const activeRes = await client.query(
        `SELECT COUNT(*)::int AS total,
                COUNT(*) FILTER (WHERE reservation_date = $2 AND slot_id = $3)::int AS same_slot
         FROM reservations
         WHERE user_id = $1 AND status IN ('dikonfirmasi', 'check_in') AND reservation_date >= $4`,
        [user.id, date, slotId, todayWIB()],
      )
      const { total: activeTotal, same_slot: activeSameSlot } = activeRes.rows[0]
      if (activeTotal >= env.reservation.maxActivePerUser) {
        throw new AppError(
          409,
          'RESERVATION_LIMIT',
          `Kamu sudah punya ${activeTotal} reservasi aktif (maksimal ${env.reservation.maxActivePerUser}). Selesaikan atau batalkan salah satu dulu.`,
        )
      }
      if (activeSameSlot >= env.reservation.maxPerSlot) {
        throw new AppError(
          409,
          'RESERVATION_LIMIT',
          `Maksimal ${env.reservation.maxPerSlot} meja per akun untuk jam yang sama.`,
        )
      }

      const seqRes = await client.query("SELECT nextval('reservation_code_seq') AS seq")
      const seq = seqRes.rows[0].seq
      const code = `GC-${date.slice(2, 4)}${date.slice(5, 7)}-${String(seq).padStart(4, '0')}`

      const insertRes = await client.query(
        `INSERT INTO reservations (
           code, user_id, customer_name, customer_phone, customer_email,
           reservation_date, slot_id, table_id, guests, purpose, note, status, idempotency_key
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 'dikonfirmasi', $12)
         RETURNING id, code, customer_name, table_id, slot_id, reservation_date, guests, status`,
        [
          code,
          user.id,
          user.name,
          user.phone,
          user.email,
          date,
          slotId,
          table.id,
          guests,
          purpose,
          note || '',
          idempotencyKey || null,
        ],
      )

      const created = insertRes.rows[0]
      await client.query(
        `INSERT INTO reservation_histories (reservation_id, text, actor_user_id)
         VALUES ($1, 'Reservasi dibuat lewat website', $2)`,
        [created.id, user.id],
      )

      return toReservationItem(created)
    })

    broadcastTablesUpdated({ reason: 'reservation_created', date, slot: slotId, table_id: table.id })
    return result
  } catch (err) {
    if (err.code === '23505') {
      if (err.constraint === 'uq_reservation_idempotency' && idempotencyKey) {
        const existing = await query(
          `SELECT code, customer_name, table_id, slot_id, reservation_date, guests, status
           FROM reservations
           WHERE user_id = $1 AND idempotency_key = $2`,
          [user.id, idempotencyKey],
        )
        if (existing.rowCount > 0) return toReservationItem(existing.rows[0])
      }
      throw new AppError(
        409,
        'TABLE_ALREADY_BOOKED',
        'Meja sudah dipesan. Pilih meja atau jam lain.',
      )
    }
    throw err
  }
}

export async function listMyReservations(userId, { status = 'upcoming', page = 1 }) {
  await reconcileReservationsAndTables()
  const pageSize = 5
  const today = todayWIB()
  const isHistory = status === 'history'

  const condition = isHistory
    ? `user_id = $1 AND NOT (status IN ('dikonfirmasi', 'check_in') AND reservation_date >= $2)`
    : `user_id = $1 AND status IN ('dikonfirmasi', 'check_in') AND reservation_date >= $2`

  const orderDir = isHistory ? 'DESC' : 'ASC'

  const countRes = await query(`SELECT COUNT(*)::int AS total FROM reservations WHERE ${condition}`, [
    userId,
    today,
  ])
  const total = countRes.rows[0].total
  const totalPages = Math.max(1, Math.ceil(total / pageSize))
  const offset = (page - 1) * pageSize

  const rowsRes = await query(
    `SELECT code, customer_name, table_id, slot_id, reservation_date, guests, status, created_at
     FROM reservations
     WHERE ${condition}
     ORDER BY reservation_date ${orderDir}, ${SLOT_ORDER_SQL} ${orderDir}, code ${orderDir}
     LIMIT $3 OFFSET $4`,
    [userId, today, pageSize, offset],
  )

  return {
    items: rowsRes.rows.map((r) => ({ ...toReservationItem(r), created_at: r.created_at })),
    page,
    page_size: pageSize,
    total,
    total_pages: totalPages,
  }
}

export async function lookupReservation(ip, { code, phone4 }) {
  checkLookupRateLimit(ip, code)
  await reconcileReservationsAndTables()

  const res = await query(
    `SELECT code, customer_name, table_id, slot_id, reservation_date, guests, status
     FROM reservations
     WHERE UPPER(code) = UPPER($1) AND RIGHT(customer_phone, 4) = $2`,
    [code.trim(), phone4.trim()],
  )

  if (res.rowCount === 0) {
    recordLookupFailure(ip, code)
    throw new AppError(
      404,
      'TICKET_NOT_FOUND',
      'Tiket tidak ditemukan. Periksa kode dan 4 digit WhatsApp.',
    )
  }

  return toReservationItem(res.rows[0])
}

export async function getMyReservationByCode(userId, code) {
  await reconcileReservationsAndTables()
  const res = await query(
    `SELECT code, customer_name, table_id, slot_id, reservation_date, guests, status
     FROM reservations
     WHERE UPPER(code) = UPPER($1) AND user_id = $2`,
    [code.trim(), userId],
  )

  if (res.rowCount === 0) {
    throw new AppError(404, 'NOT_FOUND', 'Tiket tidak ditemukan.')
  }

  return toReservationItem(res.rows[0])
}
