// Bot Telegram untuk owner: tanya Asisten AI Arus Kas dan cek status kas dari Telegram.
// Aktif bila TELEGRAM_BOT_TOKEN diisi. Hanya chat ID di TELEGRAM_ALLOWED_CHAT_IDS yang dilayani.
// Memakai long polling (getUpdates), jadi tidak butuh URL publik/webhook.
import { env } from '../config/env.js'
import { query } from '../db/pool.js'
import * as assistantService from '../modules/cashflow/assistant.service.js'
import { getSummary } from '../modules/cashflow/cashflow.service.js'
import { AppError } from '../utils/errors.js'

const API = 'https://api.telegram.org'
const POLL_TIMEOUT_S = 25
const RETRY_DELAY_MS = 5000
const STATUS_LABEL = { sehat: 'SEHAT', waspada: 'WASPADA', kritis: 'KRITIS', belum: 'BELUM ADA DATA' }

const HELP_TEXT = [
  'Halo! Saya Asisten AI Arus Kas Gain Circle Coffee.',
  '',
  'Perintah:',
  '/status - ringkasan status kas bulan ini',
  '/id - tampilkan chat ID kamu',
  '',
  'Atau langsung tanya, misalnya: "Kenapa status kas bulan ini waspada?"',
].join('\n')

const rupiahJt = (n) => `Rp ${(n / 1e6).toFixed(1).replace('.', ',')} jt`

export function formatStatus(s) {
  if (s.status === 'belum') {
    return `Status kas ${s.period_label}: BELUM ADA DATA.\nCatat omzet dan pengeluaran di dashboard terlebih dahulu.`
  }
  const lines = [
    `Status kas ${s.period_label}: ${STATUS_LABEL[s.status]}`,
    `Rasio pengeluaran/omzet: ${Math.round(s.ratio * 100)}%`,
    `Pemasukan: ${rupiahJt(s.inflow)} | Pengeluaran: ${rupiahJt(s.outflow)}`,
  ]
  if (s.confidence != null) lines.push(`Keyakinan model: ${Math.round(s.confidence * 100)}%`)
  if (s.status_basis === 'ambang' && s.model_status) {
    lines.push(`Status mengikuti ambang owner; model menilai ${s.model_status}.`)
  }
  if (s.main_factor) lines.push(`Faktor utama: ${s.main_factor}`)
  if (s.model_error) lines.push('Catatan: model sedang tidak tersedia, status dihitung dari aturan rasio.')
  if (s.warning) lines.push('', `Peringatan: ${s.warning.title}`)
  return lines.join('\n')
}

export function allowedChatIds() {
  return new Set(
    env.telegram.allowedChatIds
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
  )
}

let ownerIdCache = null
async function ownerUserId() {
  if (ownerIdCache) return ownerIdCache
  const res = await query(`SELECT id FROM users WHERE role = 'owner' ORDER BY created_at LIMIT 1`)
  ownerIdCache = res.rows[0]?.id || null
  return ownerIdCache
}

/** Tentukan balasan untuk satu pesan masuk. Dipisah dari I/O agar mudah diuji. */
export async function replyFor(chatId, text) {
  const command = text.trim().split(/\s+/)[0].toLowerCase().replace(/@.*$/, '')
  if (command === '/id') return `Chat ID kamu: ${chatId}`

  if (!allowedChatIds().has(String(chatId))) {
    return (
      `Maaf, chat ini belum terdaftar sebagai owner Gain Circle Coffee.\n` +
      `Chat ID kamu: ${chatId}. Minta admin menambahkannya ke TELEGRAM_ALLOWED_CHAT_IDS.`
    )
  }
  if (command === '/start' || command === '/help') return HELP_TEXT
  if (command === '/status') return formatStatus(await getSummary({ period: 'month' }))

  const ownerId = await ownerUserId()
  if (!ownerId) return 'Akun owner belum ada di sistem.'
  try {
    const answer = await assistantService.sendMessage(ownerId, text.trim().slice(0, 300))
    return answer.text
  } catch (err) {
    if (err instanceof AppError && err.code === 'AI_UNAVAILABLE') {
      const fallback = err.meta?.fallback ? `\n\nRingkasan tanpa AI: ${err.meta.fallback}` : ''
      return `Asisten AI sedang tidak tersedia, coba lagi sebentar.${fallback}`
    }
    if (err instanceof AppError && err.code === 'VALIDATION') return err.message
    throw err
  }
}

async function telegram(method, body, signal) {
  const res = await fetch(`${API}/bot${env.telegram.token}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  })
  const json = await res.json()
  if (!json.ok) throw new Error(`Telegram ${method}: ${json.description || res.status}`)
  return json.result
}

export async function handleUpdate(update) {
  const message = update.message
  if (!message?.text) return
  const chatId = message.chat.id
  let reply
  try {
    reply = await replyFor(chatId, message.text)
  } catch (err) {
    console.error('[telegram] gagal memproses pesan:', err.message)
    reply = 'Maaf, terjadi kesalahan di server. Coba lagi nanti.'
  }
  await telegram('sendMessage', { chat_id: chatId, text: reply })
}

/** Mulai long polling. Mengembalikan fungsi stop. */
export function startTelegramBot() {
  if (!env.telegram.token) return () => {}
  const controller = new AbortController()
  let offset = 0
  let stopped = false

  const loop = async () => {
    console.log('[telegram] bot aktif (long polling)')
    while (!stopped) {
      try {
        const updates = await telegram(
          'getUpdates',
          { offset, timeout: POLL_TIMEOUT_S, allowed_updates: ['message'] },
          controller.signal,
        )
        for (const update of updates) {
          offset = update.update_id + 1
          await handleUpdate(update)
        }
      } catch (err) {
        if (stopped) break
        console.error('[telegram] polling error:', err.message)
        await new Promise((r) => setTimeout(r, RETRY_DELAY_MS))
      }
    }
  }
  loop()

  return () => {
    stopped = true
    controller.abort()
  }
}
