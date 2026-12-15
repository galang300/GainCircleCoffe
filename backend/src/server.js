import app from './app.js'
import { assertProductionEnv, env } from './config/env.js'
import { pool } from './db/pool.js'
import { startTelegramBot } from './integrations/telegram.js'
import { pruneExpiredAuthData, reconcileReservationsAndTables } from './modules/reservations/reconcile.service.js'

const RECONCILE_INTERVAL_MS = 30_000

assertProductionEnv()

const server = app.listen(env.port, () => {
  console.log(`[backend] Gain Circle API running at http://localhost:${env.port}/api/v1`)
  if (env.otp.disabled) console.warn('[backend] PERINGATAN: OTP_DISABLED=true, login & daftar tanpa OTP email')
  reconcileReservationsAndTables().catch((err) =>
    console.error('[reconcile] initial run error:', err.message),
  )
})

const stopTelegram = startTelegramBot()

const reconcileTimer = setInterval(() => {
  reconcileReservationsAndTables().catch((err) =>
    console.error('[reconcile] periodic run error:', err.message),
  )
}, RECONCILE_INTERVAL_MS)

const pruneTimer = setInterval(
  () => pruneExpiredAuthData().catch((err) => console.error('[prune] error:', err.message)),
  60 * 60_000,
)
pruneTimer.unref()

const shutdown = async () => {
  console.log('[backend] shutting down...')
  setTimeout(() => process.exit(1), 10_000).unref() // paksa keluar bila koneksi (mis. SSE) tidak mau menutup
  clearInterval(reconcileTimer)
  stopTelegram()
  server.close(async () => {
    await pool.end()
    process.exit(0)
  })
}

process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)
