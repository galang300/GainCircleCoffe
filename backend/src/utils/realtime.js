import { env } from '../config/env.js'

const clients = new Set()
const MAX_CLIENTS = 300

// Payload hanya sinyal "ada perubahan". JANGAN menyertakan kode tiket atau data pribadi: kanal ini publik (tanpa login).
const SAFE_KEYS = ['reason', 'table_id', 'status']
const pickSafe = (payload) => Object.fromEntries(Object.entries(payload).filter(([k]) => SAFE_KEYS.includes(k)))

export function subscribeTableEvents(req, res) {
  if (clients.size >= MAX_CLIENTS) {
    return res.status(503).json({
      success: false,
      error: { code: 'BUSY', message: 'Terlalu banyak koneksi langsung. Muat ulang beberapa saat lagi.' },
    })
  }
  res.setHeader('Content-Type', 'text/event-stream')
  res.setHeader('Cache-Control', 'no-cache, no-transform')
  res.setHeader('Connection', 'keep-alive')
  res.setHeader('X-Accel-Buffering', 'no')
  res.flushHeaders?.()

  const client = { res }
  clients.add(client)

  res.write(`event: connected\ndata: ${JSON.stringify({ at: new Date().toISOString() })}\n\n`)

  const ping = setInterval(() => {
    try {
      res.write(': ping\n\n')
    } catch {
      clearInterval(ping)
      clients.delete(client)
    }
  }, 25_000)

  req.on('close', () => {
    clearInterval(ping)
    clients.delete(client)
  })
}

/** Isi siaran yang aman dikirim ke kanal publik (hanya sinyal perubahan, tanpa kode tiket/data pribadi). */
export function buildTablesUpdatedEvent(payload = {}) {
  return JSON.stringify({
    type: 'tables_updated',
    at: new Date().toISOString(),
    ...pickSafe(payload),
  })
}

export function broadcastTablesUpdated(payload = {}) {
  if (env.nodeEnv === 'test' || clients.size === 0) return
  const data = buildTablesUpdatedEvent(payload)
  for (const client of clients) {
    try {
      client.res.write(`event: tables_updated\ndata: ${data}\n\n`)
    } catch {
      clients.delete(client)
    }
  }
}
