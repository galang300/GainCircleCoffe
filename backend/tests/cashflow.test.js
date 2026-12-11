import { beforeEach, describe, expect, it, vi } from 'vitest'

// Data PostgreSQL tiruan untuk periode 1–10 Desember 2026
const db = { inflow: 0, inflowByStart: {}, categories: [], saved: [], messages: [] }

vi.mock('../src/db/pool.js', () => ({
  query: vi.fn(async (sql, params = []) => {
    const s = sql.replace(/\s+/g, ' ').trim()
    if (s.includes('FROM daily_sales WHERE sale_date BETWEEN $1 AND $2 GROUP BY k')) return { rows: [] }
    if (s.includes('FROM expenses WHERE expense_date BETWEEN $1 AND $2') && s.includes('GROUP BY k'))
      return { rows: [] }
    if (s.includes('SUM(revenue)')) return { rows: [{ total: db.inflowByStart[params[0]] ?? db.inflow }] }
    if (s.includes('GROUP BY category')) return { rows: db.categories }
    if (s.startsWith('INSERT INTO cashflow_assessments')) {
      db.saved.push(params)
      return { rows: [] }
    }
    if (s.includes('FROM cashflow_assessments')) return { rows: [] }
    if (s.startsWith('INSERT INTO assistant_messages')) {
      db.messages.push(params)
      return { rows: [] }
    }
    throw new Error(`Query tidak dikenal di tes: ${s}`)
  }),
}))

const modelPredict = vi.fn()
const modelForecast = vi.fn()
const assistantAnswer = vi.fn()
vi.mock('../src/utils/aiClient.js', async (orig) => {
  const actual = await orig()
  return {
    AiServiceError: actual.AiServiceError,
    modelApi: {
      predict: (...a) => modelPredict(...a),
      forecast: (...a) => modelForecast(...a),
      info: async () => ({ status: 200, body: { model_name: 'Logistic Regression', metrics: {} } }),
    },
    assistantApi: { answer: (...a) => assistantAnswer(...a) },
  }
})

const { AiServiceError } = await import('../src/utils/aiClient.js')
const cashflow = await import('../src/modules/cashflow/cashflow.service.js')
const assistant = await import('../src/modules/cashflow/assistant.service.js')

const TODAY = '2026-12-10'
const PREDICTION = {
  status: 'WASPADA',
  confidence: 0.99,
  main_factor: 'Bahan baku',
  factors: [
    { category: 'Bahan baku', value: 15 },
    { category: 'Omzet', value: -5 },
  ],
}

function withData() {
  db.inflow = 10_000_000
  db.categories = [
    { category: 'Bahan baku', total: 5_000_000 },
    { category: 'Gaji & upah', total: 2_000_000 },
    { category: 'Sewa & utilitas', total: 1_000_000 },
    { category: 'Lainnya', total: 500_000 },
  ]
}

beforeEach(() => {
  db.inflow = 0
  db.inflowByStart = {}
  db.categories = []
  db.saved = []
  db.messages = []
  cashflow.clearModelCache()
  modelPredict.mockReset()
  modelForecast.mockReset()
  assistantAnswer.mockReset()
})

describe('periode & input model', () => {
  it('menghitung rentang bulan dan minggu berjalan', () => {
    expect(cashflow.periodRange('month', TODAY)).toMatchObject({ start: '2026-12-01', days: 10 })
    // 10 Des 2026 hari Kamis -> Senin 7 Des
    expect(cashflow.periodRange('week', TODAY)).toMatchObject({ start: '2026-12-07', days: 4 })
  })

  it('memetakan 6 kategori ke 3 biaya model dan menskalakan ke 7 hari', () => {
    const input = cashflow.buildModelInput(
      10_000_000,
      [
        { category: 'Bahan baku', total: 5_000_000 },
        { category: 'Gaji & upah', total: 2_000_000 },
        { category: 'Sewa & utilitas', total: 1_000_000 },
        { category: 'Marketing & event', total: 500_000 },
      ],
      10,
    )
    expect(input).toEqual({
      revenue_7d_idr: 7_000_000,
      cogs_7d_idr: 3_500_000,
      payroll_7d_idr: 1_400_000,
      operating_7d_idr: 1_050_000,
    })
  })

  it('menormalkan faktor model menjadi porsi pengaruh', () => {
    expect(cashflow.toShap(PREDICTION.factors)).toEqual([
      { label: 'Bahan baku', value: 0.75 },
      { label: 'Omzet', value: -0.25 },
    ])
    expect(cashflow.toShap([])).toEqual([])
  })
})

describe('evaluasi status kas', () => {
  it('status belum tanpa memanggil model bila data kosong', async () => {
    const { summary, shap } = await cashflow.evaluate({ period: 'month' }, TODAY)
    expect(summary).toMatchObject({ status: 'belum', ratio: null, warning: null, model_error: false })
    expect(shap).toEqual([])
    expect(modelPredict).not.toHaveBeenCalled()
  })

  it('memakai status dan faktor dari model, lalu menyimpan riwayat', async () => {
    withData()
    modelPredict.mockResolvedValue({ status: 200, body: PREDICTION })
    const { summary, shap } = await cashflow.evaluate({ period: 'month' }, TODAY)
    expect(summary).toMatchObject({
      status: 'waspada',
      ratio: 0.85,
      confidence: 0.99,
      main_factor: 'Bahan baku',
      model_error: false,
      model_name: 'Logistic Regression',
      status_basis: 'model',
      model_status: 'waspada',
    })
    expect(summary.warning.ask).toBe('Kenapa status kas bulan ini waspada?')
    expect(shap[0]).toEqual({ label: 'Bahan baku', value: 0.75 })
    expect(db.saved).toHaveLength(1)
  })

  it('status mengikuti ambang owner bila model menilai lebih ringan dari aturan', async () => {
    db.inflow = 30_000_000
    db.categories = [
      { category: 'Bahan baku', total: 11_000_000 },
      { category: 'Gaji & upah', total: 10_000_000 },
      { category: 'Sewa & utilitas', total: 7_000_000 },
    ]
    modelPredict.mockResolvedValue({ status: 200, body: { ...PREDICTION, confidence: 1 } })
    const { summary } = await cashflow.evaluate({ period: 'month' }, TODAY)
    expect(summary.ratio).toBeCloseTo(28 / 30)
    expect(summary).toMatchObject({
      status: 'kritis',
      status_basis: 'ambang',
      model_status: 'waspada',
      model_confidence: 1,
      confidence: null,
      main_factor: 'Bahan baku',
    })
    expect(summary.warning.ask).toBe('Kenapa status kas bulan ini kritis?')
    expect(db.saved.at(-1)[1]).toBe('kritis')
  })

  it('model boleh menilai lebih parah dari aturan', async () => {
    withData() // rasio 85% → aturan Waspada
    modelPredict.mockResolvedValue({ status: 200, body: { ...PREDICTION, status: 'KRITIS' } })
    const { summary } = await cashflow.evaluate({ period: 'month' }, TODAY)
    expect(summary).toMatchObject({ status: 'kritis', status_basis: 'model', confidence: 0.99 })
  })

  it('tetap mengembalikan data mentah dengan model_error bila model mati', async () => {
    withData()
    modelPredict.mockRejectedValue(new AiServiceError('model', new Error('ECONNREFUSED')))
    const { summary, shap } = await cashflow.evaluate({ period: 'month', category: 'Lainnya' }, TODAY)
    expect(summary).toMatchObject({
      status: 'waspada', // dari aturan rasio 70/90
      inflow: 10_000_000,
      outflow: 500_000, // difilter kategori
      confidence: null,
      model_error: true,
    })
    expect(shap).toEqual([])
    expect(db.saved).toHaveLength(0)
  })
})

describe('asisten AI', () => {
  it('meneruskan konteks kas ke asisten dan menyimpan percakapan', async () => {
    withData()
    modelPredict.mockResolvedValue({ status: 200, body: PREDICTION })
    const data = { text: 'Jawaban', intent: 'tanya_status_kas', intent_score: 0.9, sources: [] }
    assistantAnswer.mockResolvedValue({ status: 200, body: { success: true, data } })

    await expect(assistant.sendMessage('u1', 'Kenapa waspada?')).resolves.toEqual(data)
    const payload = assistantAnswer.mock.calls[0][0]
    expect(payload.text).toBe('Kenapa waspada?')
    expect(payload.context.summary).toMatchObject({ status: 'waspada', main_factor: 'Bahan baku' })
    expect(payload.context.summary).not.toHaveProperty('warning')
    expect(payload.context.model_prediction).toMatchObject({ status: 'WASPADA', main_factor: 'Bahan baku' })
    expect(db.messages).toHaveLength(2)
  })

  it('503 AI_UNAVAILABLE dengan ringkasan tanpa AI bila layanan asisten mati', async () => {
    withData()
    modelPredict.mockResolvedValue({ status: 200, body: PREDICTION })
    assistantAnswer.mockRejectedValue(new AiServiceError('assistant', new Error('timeout')))

    await expect(assistant.sendMessage('u1', 'Halo')).rejects.toMatchObject({
      status: 503,
      code: 'AI_UNAVAILABLE',
      meta: { fallback: expect.stringContaining('Waspada, rasio pengeluaran 85%') },
    })
    expect(db.messages).toHaveLength(0)
  })

  it('meneruskan fallback dari layanan asisten saat LLM tidak tersedia', async () => {
    withData()
    modelPredict.mockResolvedValue({ status: 200, body: PREDICTION })
    assistantAnswer.mockResolvedValue({
      status: 503,
      body: { success: false, error: { code: 'AI_UNAVAILABLE', message: 'Sibuk', meta: { fallback: 'Ringkasan' } } },
    })
    await expect(assistant.sendMessage('u1', 'Halo')).rejects.toMatchObject({
      status: 503,
      meta: { fallback: 'Ringkasan' },
    })
  })
})

describe('ramalan minggu depan', () => {
  const FORECAST = {
    predicted_ratio: 0.93,
    range_low: 0.85,
    range_high: 1.01,
    current_ratio: 0.85,
    trend: 'naik',
    model_name: 'Random Forest Regressor',
    model_version: 'forecast-rasio-20261211',
    mae_test: 0.082,
    beats_baseline: true,
    warnings: [],
  }

  it('belum tanpa memanggil model bila 7 hari terakhir kosong', async () => {
    expect(await cashflow.getForecast(TODAY)).toMatchObject({ status: 'belum' })
    expect(modelForecast).not.toHaveBeenCalled()
  })

  it('mengirim 7 hari terakhir + omzet 7 hari sebelumnya, status memakai ambang owner', async () => {
    withData()
    db.inflowByStart['2026-11-27'] = 8_000_000
    modelForecast.mockResolvedValue({ status: 200, body: FORECAST })
    const f = await cashflow.getForecast(TODAY)
    expect(modelForecast).toHaveBeenCalledWith({
      revenue_7d_idr: 10_000_000,
      cogs_7d_idr: 5_000_000,
      payroll_7d_idr: 2_000_000,
      operating_7d_idr: 1_500_000,
      revenue_prev_7d_idr: 8_000_000,
    })
    expect(f).toMatchObject({
      status: 'ok',
      period_label: '7 hari terakhir (4 Des–10 Des)',
      current_status: 'waspada',
      predicted_status: 'kritis',
      trend: 'naik',
    })
  })

  it('status error bila layanan model gagal', async () => {
    withData()
    modelForecast.mockRejectedValue(new AiServiceError('model', new Error('timeout')))
    expect(await cashflow.getForecast(TODAY)).toMatchObject({ status: 'error' })
    modelForecast.mockResolvedValue({ status: 503, body: { success: false } })
    expect(await cashflow.getForecast(TODAY)).toMatchObject({ status: 'error' })
  })
})
