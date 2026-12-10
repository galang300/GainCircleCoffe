import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

process.env.TELEGRAM_BOT_TOKEN = 'uji-token'
process.env.TELEGRAM_ALLOWED_CHAT_IDS = '111, 222'

vi.mock('../src/db/pool.js', () => ({
  query: vi.fn(async () => ({ rows: [{ id: 'owner-1' }] })),
}))

const summary = {
  status: 'waspada',
  ratio: 0.82,
  confidence: 0.99,
  inflow: 15_650_000,
  outflow: 12_900_000,
  main_factor: 'Bahan baku',
  period_label: 'Desember 2026 (s.d. 10)',
  model_error: false,
  warning: { title: 'Rasio pengeluaran 82% dari omzet, di atas batas Sehat 70%.' },
}
vi.mock('../src/modules/cashflow/cashflow.service.js', () => ({
  getSummary: vi.fn(async () => summary),
}))

const sendMessage = vi.fn()
vi.mock('../src/modules/cashflow/assistant.service.js', () => ({
  sendMessage: (...a) => sendMessage(...a),
}))

const { AppError } = await import('../src/utils/errors.js')
const telegram = await import('../src/integrations/telegram.js')

let sent
beforeEach(() => {
  sent = []
  sendMessage.mockReset()
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url, init) => {
      sent.push({ url, body: JSON.parse(init.body) })
      return { json: async () => ({ ok: true, result: {} }) }
    }),
  )
})
afterEach(() => vi.unstubAllGlobals())

const msg = (chatId, text) => ({ update_id: 1, message: { chat: { id: chatId }, text } })

describe('bot Telegram owner', () => {
  it('menolak chat yang tidak terdaftar dan memberi tahu chat ID-nya', async () => {
    const reply = await telegram.replyFor(999, 'Kenapa status kas waspada?')
    expect(reply).toContain('belum terdaftar')
    expect(reply).toContain('999')
    expect(sendMessage).not.toHaveBeenCalled()
  })

  it('/id selalu menjawab chat ID (untuk pendaftaran)', async () => {
    expect(await telegram.replyFor(999, '/id')).toBe('Chat ID kamu: 999')
  })

  it('/status merangkum status kas dari model', async () => {
    const reply = await telegram.replyFor(111, '/status')
    expect(reply).toContain('WASPADA')
    expect(reply).toContain('Rasio pengeluaran/omzet: 82%')
    expect(reply).toContain('Keyakinan model: 99%')
    expect(reply).toContain('Faktor utama: Bahan baku')
    expect(reply).toContain('Peringatan:')
  })

  it('pertanyaan bebas diteruskan ke Asisten AI atas nama owner', async () => {
    sendMessage.mockResolvedValue({ text: 'Status kas Waspada karena bahan baku.' })
    const reply = await telegram.replyFor(222, 'Kenapa status kas waspada?')
    expect(sendMessage).toHaveBeenCalledWith('owner-1', 'Kenapa status kas waspada?')
    expect(reply).toBe('Status kas Waspada karena bahan baku.')
  })

  it('asisten tidak tersedia: kirim ringkasan tanpa AI', async () => {
    sendMessage.mockRejectedValue(
      new AppError(503, 'AI_UNAVAILABLE', 'Sibuk', { meta: { fallback: 'Status kas Waspada, rasio 82%.' } }),
    )
    const reply = await telegram.replyFor(111, 'Halo?')
    expect(reply).toContain('sedang tidak tersedia')
    expect(reply).toContain('Ringkasan tanpa AI: Status kas Waspada, rasio 82%.')
  })

  it('handleUpdate membalas ke chat pengirim lewat sendMessage', async () => {
    await telegram.handleUpdate(msg(111, '/help'))
    expect(sent).toHaveLength(1)
    expect(sent[0].url).toBe('https://api.telegram.org/botuji-token/sendMessage')
    expect(sent[0].body).toMatchObject({ chat_id: 111 })
    expect(sent[0].body.text).toContain('/status')
  })

  it('error server tidak menghentikan bot', async () => {
    sendMessage.mockRejectedValue(new Error('DB mati'))
    await telegram.handleUpdate(msg(111, 'Kenapa kas waspada?'))
    expect(sent[0].body.text).toContain('terjadi kesalahan')
  })
})
