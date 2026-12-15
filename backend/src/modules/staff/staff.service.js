import { BLOCKING_STATUSES, SLOTS, slotById, slotIndex } from '../../config/constants.js'
import { query, withTransaction } from '../../db/pool.js'
import { AppError } from '../../utils/errors.js'
import { firstName } from '../../utils/format.js'
import { broadcastTablesUpdated } from '../../utils/realtime.js'
import { addDays, canCheckIn, canMarkNoShow, currentSlotId, todayWIB } from '../../utils/time.js'
import { reconcileReservationsAndTables } from '../reservations/reconcile.service.js'
import { toReservationItem } from '../reservations/reservations.service.js'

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

export async function listStaffReservations({ date, status, q, page = 1, page_size = 9 }) {
  await reconcileReservationsAndTables()
  const today = todayWIB()
  const targetDate = date || today
  const isToday = targetDate === today

  const where = ['reservation_date = $1']
  const params = [targetDate]

  if (status) {
    params.push(status)
    where.push(`status = $${params.length}`)
  }

  if (q) {
    params.push(`%${q.toLowerCase().replace(/[\\%_]/g, '\\$&')}%`)
    where.push(`(LOWER(customer_name) LIKE $${params.length} ESCAPE '\\' OR LOWER(code) LIKE $${params.length} ESCAPE '\\')`)
  }

  const whereSql = where.join(' AND ')
  const countRes = await query(`SELECT COUNT(*)::int AS total FROM reservations WHERE ${whereSql}`, params)
  const filteredTotal = countRes.rows[0].total
  const totalPages = Math.max(1, Math.ceil(filteredTotal / page_size))
  const offset = (page - 1) * page_size

  const itemsRes = await query(
    `SELECT code, customer_name, table_id, slot_id, reservation_date, guests, status
     FROM reservations
     WHERE ${whereSql}
     ORDER BY ${SLOT_ORDER_SQL} ASC, code ASC
     LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, page_size, offset],
  )

  // Hitung KPI hari target
  const dayRes = await query(
    `SELECT status, guests, slot_id, table_id
     FROM reservations
     WHERE reservation_date = $1`,
    [targetDate],
  )

  const tableStatsRes = await query(
    `SELECT
       COUNT(*)::int AS total_tables,
       COUNT(*) FILTER (WHERE physical_status = 'terisi')::int AS occupied_tables
     FROM tables`,
  )
  const { total_tables: totalTables, occupied_tables: occupiedTables } = tableStatsRes.rows[0]

  const blockingBySlot = new Map()
  let guestCount = 0
  for (const row of dayRes.rows) {
    if (row.status !== 'dibatalkan') guestCount += row.guests
    if (BLOCKING_STATUSES.includes(row.status)) {
      if (!blockingBySlot.has(row.slot_id)) blockingBySlot.set(row.slot_id, new Set())
      blockingBySlot.get(row.slot_id).add(row.table_id)
    }
  }

  const fullSlots = SLOTS.filter((s) => (blockingBySlot.get(s.id)?.size || 0) >= totalTables)

  let delta = null
  if (isToday) {
    const yesterday = addDays(today, -1)
    const yRes = await query(
      'SELECT COUNT(*)::int AS total FROM reservations WHERE reservation_date = $1',
      [yesterday],
    )
    delta = dayRes.rowCount - yRes.rows[0].total
  }

  return {
    items: itemsRes.rows.map(toReservationItem),
    page,
    page_size,
    total: filteredTotal,
    total_pages: totalPages,
    kpi: {
      total: dayRes.rowCount,
      guests: guestCount,
      occupied: isToday ? occupiedTables : 0,
      tables: totalTables,
      full_slots: fullSlots.length,
      full_slot_labels: fullSlots.map((s) => s.short),
      delta,
    },
  }
}

async function fetchFullReservation(code, executor = { query }) {
  const res = await executor.query(
    `SELECT id, code, customer_name, customer_phone, customer_email,
            reservation_date, slot_id, table_id, guests, purpose, note, status
     FROM reservations
     WHERE UPPER(code) = UPPER($1)`,
    [code.trim()],
  )

  if (res.rowCount === 0) {
    throw new AppError(404, 'NOT_FOUND', 'Reservasi tidak ditemukan.')
  }

  const row = res.rows[0]
  const histRes = await executor.query(
    `SELECT created_at AS at, text
     FROM reservation_histories
     WHERE reservation_id = $1
     ORDER BY created_at ASC, id ASC`,
    [row.id],
  )

  return {
    internalId: row.id,
    data: {
      ...toReservationItem(row),
      purpose: row.purpose,
      note: row.note,
      phone: row.customer_phone,
      email: row.customer_email,
      history: histRes.rows.map((h) => ({
        at: new Date(h.at).toISOString(),
        text: h.text,
      })),
    },
  }
}

export async function getStaffReservation(code) {
  await reconcileReservationsAndTables()
  const { data } = await fetchFullReservation(code)
  return data
}

export async function actOnReservation(code, { action, reason }, actor) {
  const by = firstName(actor.name)
  const today = todayWIB()
  const liveSlot = currentSlotId()

  await withTransaction(async (client) => {
    const res = await client.query(
      `SELECT id, code, table_id, reservation_date, slot_id, status
       FROM reservations
       WHERE UPPER(code) = UPPER($1)
       FOR UPDATE`,
      [code.trim()],
    )

    if (res.rowCount === 0) {
      throw new AppError(404, 'NOT_FOUND', 'Reservasi tidak ditemukan.')
    }

    const r = res.rows[0]
    let nextStatus
    let historyText

    if (action === 'check_in') {
      if (r.status !== 'dikonfirmasi') {
        throw new AppError(
          422,
          'NOT_ALLOWED',
          'Hanya reservasi berstatus Dikonfirmasi yang bisa check-in.',
        )
      }
      if (!canCheckIn(r)) {
        throw new AppError(
          422,
          'NOT_ALLOWED',
          'Check-in hanya bisa dilakukan pada hari reservasi dan sebelum jam slot berakhir.',
        )
      }
      nextStatus = 'check_in'
      historyText = `Check-in oleh ${by}`
    } else if (action === 'no_show') {
      if (!canMarkNoShow(r)) {
        throw new AppError(
          422,
          'NOT_ALLOWED',
          'No-show baru bisa ditandai 15 menit setelah jam mulai.',
        )
      }
      nextStatus = 'no_show'
      historyText = `Ditandai no-show oleh ${by}`
    } else if (action === 'cancel') {
      if (!['dikonfirmasi', 'check_in'].includes(r.status)) {
        throw new AppError(422, 'NOT_ALLOWED', 'Reservasi ini tidak bisa dibatalkan.')
      }
      nextStatus = 'dibatalkan'
      historyText = `Dibatalkan oleh ${by}${reason ? `: ${reason}` : ''}`
    } else {
      throw new AppError(422, 'NOT_ALLOWED', 'Aksi tidak dikenal.')
    }

    await client.query(
      'UPDATE reservations SET status = $1, updated_at = NOW() WHERE id = $2',
      [nextStatus, r.id],
    )
    await client.query(
      'INSERT INTO reservation_histories (reservation_id, text, actor_user_id) VALUES ($1, $2, $3)',
      [r.id, historyText, actor.id],
    )

    // Sinkronkan status fisik meja jika reservasi berada pada slot yang sedang berjalan saat ini
    if (r.reservation_date === today && liveSlot && r.slot_id === liveSlot) {
      if (action === 'check_in') {
        const updatedTable = await client.query(
          `UPDATE tables SET physical_status = 'terisi', updated_at = NOW()
           WHERE id = $1 AND physical_status <> 'terisi'
           RETURNING id`,
          [r.table_id],
        )
        if (updatedTable.rowCount > 0) {
          await client.query(
            `INSERT INTO table_status_logs (table_id, status, changed_by_user_id, changed_by_name)
             VALUES ($1, 'terisi', $2, $3)`,
            [r.table_id, actor.id, by],
          )
        }
      } else if (action === 'no_show' || action === 'cancel') {
        const allowedFrom = action === 'cancel' ? ['dipesan', 'terisi'] : ['dipesan']
        const updatedTable = await client.query(
          `UPDATE tables SET physical_status = 'kosong', updated_at = NOW()
           WHERE id = $1 AND physical_status = ANY($2::text[])
           RETURNING id`,
          [r.table_id, allowedFrom],
        )
        if (updatedTable.rowCount > 0) {
          await client.query(
            `INSERT INTO table_status_logs (table_id, status, changed_by_user_id, changed_by_name)
             VALUES ($1, 'kosong', $2, $3)`,
            [r.table_id, actor.id, by],
          )
        }
      }
    }
  })

  broadcastTablesUpdated({ reason: `reservation_${action}` })
  const { data } = await fetchFullReservation(code)
  return data
}

export async function getTablesStatus() {
  await reconcileReservationsAndTables()
  const today = todayWIB()
  const currentSlot = currentSlotId()
  const minSlotIdx = currentSlot ? slotIndex(currentSlot) : 0

  const tablesRes = await query('SELECT id, physical_status FROM tables ORDER BY id ASC')
  const upcomingRes = await query(
    `SELECT table_id, slot_id
     FROM reservations
     WHERE reservation_date = $1 AND status = 'dikonfirmasi'`,
    [today],
  )

  return tablesRes.rows.map((t) => {
    const candidates = upcomingRes.rows
      .filter((r) => r.table_id === t.id && slotIndex(r.slot_id) >= minSlotIdx)
      .sort((a, b) => slotIndex(a.slot_id) - slotIndex(b.slot_id))
    const nextSlot = candidates[0] ? slotById(candidates[0].slot_id)?.short || null : null
    return {
      id: t.id,
      status: t.physical_status,
      next: nextSlot,
    }
  })
}

export async function updateTableStatus(tableId, status, actor) {
  const by = firstName(actor.name)

  const updated = await withTransaction(async (client) => {
    const res = await client.query(
      `UPDATE tables
       SET physical_status = $1, updated_at = NOW()
       WHERE id = $2
       RETURNING id, physical_status AS status`,
      [status, tableId],
    )
    if (res.rowCount === 0) {
      throw new AppError(404, 'NOT_FOUND', 'Meja tidak ditemukan.')
    }

    await client.query(
      `INSERT INTO table_status_logs (table_id, status, changed_by_user_id, changed_by_name)
       VALUES ($1, $2, $3, $4)`,
      [tableId, status, actor.id, by],
    )

    return res.rows[0]
  })

  broadcastTablesUpdated({ reason: 'table_status_changed', table_id: tableId, status })
  return updated
}

export async function getTablesLog() {
  await reconcileReservationsAndTables()
  const res = await query(
    `SELECT id, created_at AS at, table_id AS "table", status, changed_by_name AS "by"
     FROM table_status_logs
     ORDER BY created_at DESC, id DESC
     LIMIT 50`,
  )
  return res.rows.map((r) => ({
    ...r,
    at: new Date(r.at).toISOString(),
  }))
}
