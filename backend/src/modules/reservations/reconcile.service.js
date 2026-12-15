import { HOLD_MINUTES, SLOTS } from '../../config/constants.js'
import { query, withTransaction } from '../../db/pool.js'
import { broadcastTablesUpdated } from '../../utils/realtime.js'
import { currentSlotId, nowWIB } from '../../utils/time.js'

export async function reconcileReservationsAndTables(now = nowWIB()) {
  const today = now.date
  const activeSlotNow = currentSlotId(now)

  const overdueNoShowSlots = SLOTS.filter((s) => now.minutes >= s.start * 60 + HOLD_MINUTES).map(
    (s) => s.id,
  )
  const endedSlots = SLOTS.filter((s) => now.minutes >= s.end * 60).map((s) => s.id)

  const changed = await withTransaction(async (client) => {
    let updated = false

    // 1. Otomatis no-show untuk reservasi 'dikonfirmasi' yang melewati jam mulai + 15 menit
    const noShowRes = await client.query(
      `SELECT id, table_id, reservation_date, slot_id
       FROM reservations
       WHERE status = 'dikonfirmasi'
         AND (
           reservation_date < $1
           OR (reservation_date = $1 AND slot_id = ANY($2::text[]))
         )
       FOR UPDATE SKIP LOCKED`,
      [today, overdueNoShowSlots],
    )

    for (const row of noShowRes.rows) {
      await client.query(
        `UPDATE reservations SET status = 'no_show', updated_at = NOW() WHERE id = $1`,
        [row.id],
      )
      await client.query(
        `INSERT INTO reservation_histories (reservation_id, text)
         VALUES ($1, 'Ditandai no-show otomatis oleh sistem')`,
        [row.id],
      )
      updated = true

      if (row.reservation_date === today && activeSlotNow && row.slot_id === activeSlotNow) {
        const tableReset = await client.query(
          `UPDATE tables
           SET physical_status = 'kosong', updated_at = NOW()
           WHERE id = $1 AND physical_status = 'dipesan'
           RETURNING id`,
          [row.table_id],
        )
        if (tableReset.rowCount > 0) {
          await client.query(
            `INSERT INTO table_status_logs (table_id, status, changed_by_name)
             VALUES ($1, 'kosong', 'Sistem')`,
            [row.table_id],
          )
        }
      }
    }

    // 2. Otomatis selesai untuk reservasi 'check_in' yang melewati jam selesai slot
    const selesaiRes = await client.query(
      `SELECT id, table_id, reservation_date, slot_id
       FROM reservations
       WHERE status = 'check_in'
         AND (
           reservation_date < $1
           OR (reservation_date = $1 AND slot_id = ANY($2::text[]))
         )
       FOR UPDATE SKIP LOCKED`,
      [today, endedSlots],
    )

    for (const row of selesaiRes.rows) {
      await client.query(
        `UPDATE reservations SET status = 'selesai', updated_at = NOW() WHERE id = $1`,
        [row.id],
      )
      await client.query(
        `INSERT INTO reservation_histories (reservation_id, text)
         VALUES ($1, 'Selesai otomatis oleh sistem')`,
        [row.id],
      )
      updated = true

      if (row.reservation_date === today) {
        const stillCheckedIn = activeSlotNow
          ? await client.query(
              `SELECT 1 FROM reservations
               WHERE reservation_date = $1 AND slot_id = $2 AND table_id = $3 AND status = 'check_in'`,
              [today, activeSlotNow, row.table_id],
            )
          : { rowCount: 0 }

        if (stillCheckedIn.rowCount === 0) {
          const tablePrep = await client.query(
            `UPDATE tables
             SET physical_status = 'perlu_disiapkan', updated_at = NOW()
             WHERE id = $1 AND physical_status = 'terisi'
             RETURNING id`,
            [row.table_id],
          )
          if (tablePrep.rowCount > 0) {
            await client.query(
              `INSERT INTO table_status_logs (table_id, status, changed_by_name)
               VALUES ($1, 'perlu_disiapkan', 'Sistem')`,
              [row.table_id],
            )
          }
        }
      }
    }

    // 3. Sinkronisasi meja 'kosong' -> 'dipesan' bila ada reservasi 'dikonfirmasi' di slot yang sedang berjalan
    if (activeSlotNow) {
      const syncBooked = await client.query(
        `UPDATE tables t
         SET physical_status = 'dipesan', updated_at = NOW()
         FROM reservations r
         WHERE r.table_id = t.id
           AND r.reservation_date = $1
           AND r.slot_id = $2
           AND r.status = 'dikonfirmasi'
           AND t.physical_status = 'kosong'
         RETURNING t.id`,
        [today, activeSlotNow],
      )

      for (const row of syncBooked.rows) {
        await client.query(
          `INSERT INTO table_status_logs (table_id, status, changed_by_name)
           VALUES ($1, 'dipesan', 'Sistem')`,
          [row.id],
        )
        updated = true
      }
    }

    return updated
  })

  if (changed) {
    broadcastTablesUpdated({ reason: 'reconcile' })
  }

  return changed
}

/** Hapus data sementara yang sudah tidak berguna (kode OTP > 1 hari, token logout yang sudah kedaluwarsa). */
export async function pruneExpiredAuthData() {
  const otp = await query("DELETE FROM otp_codes WHERE created_at < NOW() - INTERVAL '1 day'")
  const jwt = await query('DELETE FROM revoked_tokens WHERE expires_at < NOW()')
  return { otp: otp.rowCount, revoked: jwt.rowCount }
}
