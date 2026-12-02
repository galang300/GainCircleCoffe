import { env } from '../config/env.js'

const clients = new Set()

export function subscribeTableEvents(req, res) {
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

export function broadcastTablesUpdated(payload = {}) {
  if (env.nodeEnv === 'test' || clients.size === 0) return
  const data = JSON.stringify({
    type: 'tables_updated',
    at: new Date().toISOString(),
    ...payload,
  })
  for (const client of clients) {
    try {
      client.res.write(`event: tables_updated\ndata: ${data}\n\n`)
    } catch {
      clients.delete(client)
    }
  }
}
