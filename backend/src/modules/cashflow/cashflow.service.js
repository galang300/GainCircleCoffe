import { CATEGORIES, THRESHOLDS } from '../../config/constants.js'
import { query } from '../../db/pool.js'
import { AiServiceError, modelApi } from '../../utils/aiClient.js'
import { cashStatus } from '../../utils/format.js'
import { addDays, todayWIB } from '../../utils/time.js'

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des']
const MONTHS_LONG = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
]
const STATUS_LABEL = { sehat: 'Sehat', waspada: 'Waspada', kritis: 'Kritis' }
const SEVERITY = { sehat: 0, waspada: 1, kritis: 2 }
const SERIES_LENGTH = 6

// Pemetaan 6 kategori pengeluaran ke 3 input biaya model (docs/KONTRAK_FASTAPI.md)
const MODEL_FIELD = {
  'Bahan baku': 'cogs_7d_idr',
  'Gaji & upah': 'payroll_7d_idr',
}

// ---------- Periode ----------

const toUTC = (s) => {
  const [y, m, d] = s.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d))
}

/** Senin pada minggu tanggal `s` (YYYY-MM-DD). */
export const startOfWeek = (s) => addDays(s, -((toUTC(s).getUTCDay() + 6) % 7))

const addMonths = (monthKey, n) => {
  const [y, m] = monthKey.split('-').map(Number)
  const d = new Date(Date.UTC(y, m - 1 + n, 1))
  return d.toISOString().slice(0, 7)
}

const dayMonth = (s) => `${Number(s.slice(8, 10))} ${MONTHS[Number(s.slice(5, 7)) - 1]}`

/** Rentang periode berjalan dan label-labelnya. */
export function periodRange(period, today = todayWIB()) {
  if (period === 'week') {
    const start = startOfWeek(today)
    const days = (toUTC(today) - toUTC(start)) / 86400000 + 1
    return {
      period,
      start,
      end: today,
      days,
      label: `Minggu ini (${dayMonth(start)}–${dayMonth(today)})`,
      note: 'Minggu ini · data kasir',
    }
  }
  const start = `${today.slice(0, 7)}-01`
  const day = Number(today.slice(8, 10))
  const monthName = MONTHS_LONG[Number(today.slice(5, 7)) - 1]
  return {
    period: 'month',
    start,
    end: today,
    days: day,
    label: `${monthName} ${today.slice(0, 4)} (s.d. ${day})`,
    note: `${monthName} 1–${day} · data kasir`,
  }
}

// ---------- Agregasi PostgreSQL ----------

async function sumInflow(start, end) {
  const res = await query(
    `SELECT COALESCE(SUM(revenue), 0)::bigint AS total
     FROM daily_sales WHERE sale_date BETWEEN $1 AND $2`,
    [start, end],
  )
  return res.rows[0].total
}

async function outflowByCategory(start, end) {
  const res = await query(
    `SELECT category, COALESCE(SUM(amount), 0)::bigint AS total
     FROM expenses WHERE expense_date BETWEEN $1 AND $2
     GROUP BY category`,
    [start, end],
  )
  const byCat = new Map(res.rows.map((r) => [r.category, r.total]))
  return CATEGORIES.map((category) => ({ category, total: byCat.get(category) || 0 })).sort(
    (a, b) => b.total - a.total,
  )
}

/** Inflow/outflow per bulan atau per minggu untuk 6 periode terakhir (termasuk yang berjalan). */
export async function getSeries({ period = 'month', category } = {}, today = todayWIB()) {
  const isWeek = period === 'week'
  const keys = isWeek
    ? Array.from({ length: SERIES_LENGTH }, (_, i) =>
        addDays(startOfWeek(today), (i - SERIES_LENGTH + 1) * 7),
      )
    : Array.from({ length: SERIES_LENGTH }, (_, i) =>
        addMonths(today.slice(0, 7), i - SERIES_LENGTH + 1),
      )
  const from = isWeek ? keys[0] : `${keys[0]}-01`
  const bucket = isWeek
    ? (col) => `to_char(date_trunc('week', ${col}), 'YYYY-MM-DD')`
    : (col) => `to_char(${col}, 'YYYY-MM')`

  const catFilter = category ? 'AND category = $3' : ''
  const [salesRes, expRes] = await Promise.all([
    query(
      `SELECT ${bucket('sale_date')} AS k, COALESCE(SUM(revenue), 0)::bigint AS total
       FROM daily_sales WHERE sale_date BETWEEN $1 AND $2 GROUP BY k`,
      [from, today],
    ),
    query(
      `SELECT ${bucket('expense_date')} AS k, COALESCE(SUM(amount), 0)::bigint AS total
       FROM expenses WHERE expense_date BETWEEN $1 AND $2 ${catFilter} GROUP BY k`,
      category ? [from, today, category] : [from, today],
    ),
  ])
  const inflow = new Map(salesRes.rows.map((r) => [r.k, r.total]))
  const outflow = new Map(expRes.rows.map((r) => [r.k, r.total]))

  return keys.map((k) => ({
    label: isWeek ? dayMonth(k) : MONTHS[Number(k.slice(5, 7)) - 1],
    inflow: inflow.get(k) || 0,
    outflow: outflow.get(k) || 0,
  }))
}

export async function getCategories({ period = 'month' } = {}, today = todayWIB()) {
  const r = periodRange(period, today)
  return outflowByCategory(r.start, r.end)
}

// ---------- Model klasifikasi ----------

/**
 * Model dilatih dengan agregat 7 hari. Total periode berjalan diskalakan ke 7 hari
 * (×7/jumlah hari) agar besarnya sesuai data latih; rasio dan proporsi kategori tidak berubah.
 */
export function buildModelInput(inflow, categories, days) {
  const scale = 7 / Math.max(days, 1)
  const input = { revenue_7d_idr: 0, cogs_7d_idr: 0, payroll_7d_idr: 0, operating_7d_idr: 0 }
  input.revenue_7d_idr = Math.round(inflow * scale)
  for (const c of categories) {
    const field = MODEL_FIELD[c.category] || 'operating_7d_idr'
    input[field] += Math.round(c.total * scale)
  }
  return input
}

// Cache singkat: halaman Arus Kas memanggil beberapa endpoint sekaligus dengan input yang sama.
const PREDICT_TTL_MS = 30_000
const predictCache = new Map()
let infoCache = null

/** Kosongkan cache model (dipakai tes). */
export function clearModelCache() {
  predictCache.clear()
  infoCache = null
}

async function predict(input) {
  const key = JSON.stringify(input)
  const hit = predictCache.get(key)
  if (hit && hit.expires > Date.now()) return hit.value

  const { status, body } = await modelApi.predict(input)
  if (status !== 200) throw new AiServiceError('model', new Error(`HTTP ${status}`))
  predictCache.clear()
  predictCache.set(key, { value: body, expires: Date.now() + PREDICT_TTL_MS })
  return body
}

async function modelInfo() {
  if (infoCache && infoCache.expires > Date.now()) return infoCache.value
  try {
    const { status, body } = await modelApi.info()
    const value = status === 200 ? body : null
    infoCache = { value, expires: Date.now() + 5 * 60_000 }
    return value
  } catch {
    return null
  }
}

/** Faktor model (log-odds Kritis vs Sehat) dinormalkan jadi porsi pengaruh relatif. */
export function toShap(factors = []) {
  const sum = factors.reduce((s, f) => s + Math.abs(f.value), 0)
  if (!sum) return []
  return factors.map((f) => ({ label: f.category, value: Math.round((f.value / sum) * 100) / 100 }))
}

function buildWarning(status, ratio, mainFactor, period) {
  if (status !== 'waspada' && status !== 'kritis') return null
  const pct = Math.round(ratio * 100)
  const unit = period === 'week' ? 'minggu' : 'bulan'
  return {
    title:
      status === 'kritis'
        ? `Rasio pengeluaran ${pct}% dari omzet, melewati batas ${Math.round(THRESHOLDS.kritis * 100)}%.`
        : `Rasio pengeluaran ${pct}% dari omzet, di atas batas Sehat ${Math.round(THRESHOLDS.sehat * 100)}%.`,
    detail: mainFactor
      ? `Penyumbang terbesar menurut model: ${mainFactor}. Tanyakan ke Asisten AI untuk saran.`
      : 'Tanyakan ke Asisten AI untuk saran.',
    ask: `Kenapa status kas ${unit} ini ${STATUS_LABEL[status].toLowerCase()}?`,
  }
}

const rupiahJt = (n) => {
  const jt = Math.abs(n) / 1e6
  return `${n < 0 ? '-' : ''}Rp ${jt.toFixed(jt >= 10 ? 0 : 1).replace('.', ',')} jt`
}

async function saveAssessment(today, s) {
  await query(
    `INSERT INTO cashflow_assessments (assessed_on, status, ratio, confidence, factor)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (assessed_on) DO UPDATE
       SET status = EXCLUDED.status, ratio = EXCLUDED.ratio, confidence = EXCLUDED.confidence,
           factor = EXCLUDED.factor, updated_at = NOW()`,
    [today, s.status, s.ratio, s.confidence, s.main_factor],
  )
}

/**
 * Hitung status kas periode berjalan: agregat dari PostgreSQL + klasifikasi dari layanan model.
 * Mengembalikan juga `shap` agar endpoint lain tidak perlu memanggil model lagi.
 */
export async function evaluate({ period = 'month', category } = {}, today = todayWIB()) {
  const r = periodRange(period, today)
  const [inflow, categories, series] = await Promise.all([
    sumInflow(r.start, r.end),
    outflowByCategory(r.start, r.end),
    getSeries({ period, category }, today),
  ])
  const totalOut = categories.reduce((s, c) => s + c.total, 0)
  const shownOut = category ? categories.find((c) => c.category === category)?.total || 0 : totalOut
  const top = categories[0]
  const prev = series[series.length - 2]

  const base = {
    inflow,
    outflow: shownOut,
    inflow_note: r.note,
    net_note: prev ? `Sebelumnya (penuh): ${rupiahJt(prev.inflow - prev.outflow)}` : '',
    top_category: totalOut > 0 ? { name: top.category, share: top.total / totalOut } : null,
    period_label: r.label,
    assessment_period: `${r.start}/${r.end}`,
    updated_at: new Date().toISOString(),
    f1: null,
    model_name: null,
  }

  // Data belum cukup: jangan panggil model (docs/KONTRAK_FASTAPI.md, No-Data Guard)
  if (inflow <= 0 || totalOut <= 0) {
    return {
      summary: {
        ...base,
        status: 'belum',
        ratio: null,
        confidence: null,
        main_factor: null,
        warning: null,
        model_error: false,
      },
      shap: [],
      categories,
      series,
      prediction: null,
    }
  }

  const ratio = totalOut / inflow
  let prediction = null
  try {
    prediction = await predict(buildModelInput(inflow, categories, r.days))
  } catch (err) {
    if (!(err instanceof AiServiceError)) throw err
    console.warn('[cashflow] layanan model gagal:', err.cause?.message || err.message)
  }

  const info = prediction ? await modelInfo() : null
  const modelStatus = prediction?.status?.toLowerCase()
  const modelOk = Boolean(STATUS_LABEL[modelStatus])
  // Ambang 70%/90% disetujui owner dan menjadi batas bawah: model boleh menilai lebih parah,
  // tetapi tidak boleh lebih ringan dari aturan (mis. rasio 93% tetap Kritis walau model menilai Waspada).
  const ruleStatus = cashStatus(ratio)
  const byRule = !modelOk || SEVERITY[ruleStatus] > SEVERITY[modelStatus]
  const status = byRule ? ruleStatus : modelStatus
  const mainFactor = modelOk ? prediction.main_factor || null : null

  const summary = {
    ...base,
    status,
    ratio,
    // Keyakinan model hanya ditampilkan bila status memang berasal dari model
    confidence: modelOk && !byRule ? prediction.confidence : null,
    status_basis: !modelOk ? 'aturan' : byRule ? 'ambang' : 'model',
    model_status: modelOk ? modelStatus : null,
    model_confidence: modelOk ? prediction.confidence : null,
    main_factor: mainFactor,
    warning: buildWarning(status, ratio, mainFactor, r.period),
    model_error: !modelOk,
    f1: info?.metrics?.f1 ?? info?.metrics?.f1_macro ?? null,
    model_name: info?.model_name || null,
  }

  if (modelOk && r.period === 'month' && !category) await saveAssessment(today, summary)

  return {
    summary,
    shap: modelOk ? toShap(prediction.factors) : [],
    categories,
    series,
    prediction: modelOk ? prediction : null,
  }
}

export async function getSummary(params) {
  return (await evaluate(params)).summary
}

export async function getShap(params) {
  return (await evaluate(params)).shap
}

// ---------- Ramalan rasio minggu depan ----------

/**
 * Ramalan rasio pengeluaran/omzet 7 hari ke depan (model regresi, POST /forecast layanan model).
 * Input: 7 hari terakhir (termasuk hari ini) dan omzet 7 hari sebelumnya untuk perubahan omzet.
 * Status ramalan selalu memakai ambang 70%/90% owner.
 */
export async function getForecast(today = todayWIB()) {
  const start = addDays(today, -6)
  const [inflow, categories, prevInflow] = await Promise.all([
    sumInflow(start, today),
    outflowByCategory(start, today),
    sumInflow(addDays(today, -13), addDays(today, -7)),
  ])
  const totalOut = categories.reduce((s, c) => s + c.total, 0)
  const base = { period_label: `7 hari terakhir (${dayMonth(start)}–${dayMonth(today)})` }
  if (inflow <= 0 || totalOut <= 0) return { ...base, status: 'belum' }

  let res = null
  try {
    res = await modelApi.forecast({ ...buildModelInput(inflow, categories, 7), revenue_prev_7d_idr: prevInflow })
  } catch (err) {
    if (!(err instanceof AiServiceError)) throw err
    console.warn('[cashflow] layanan forecasting gagal:', err.cause?.message || err.message)
  }
  const f = res?.status === 200 ? res.body : null
  if (!f || typeof f.predicted_ratio !== 'number') return { ...base, status: 'error' }

  return {
    ...base,
    status: 'ok',
    current_ratio: f.current_ratio,
    current_status: cashStatus(f.current_ratio),
    predicted_ratio: f.predicted_ratio,
    predicted_status: cashStatus(f.predicted_ratio),
    range_low: f.range_low,
    range_high: f.range_high,
    trend: f.trend,
    model_name: f.model_name,
    model_version: f.model_version,
    mae_test: f.mae_test,
    beats_baseline: f.beats_baseline,
    warnings: f.warnings || [],
  }
}

export async function getHistory(limit = 12) {
  const res = await query(
    `SELECT id, assessed_on, status, ratio, confidence, factor, updated_at
     FROM cashflow_assessments ORDER BY assessed_on DESC LIMIT $1`,
    [limit],
  )
  return res.rows.map((r) => ({
    id: Number(r.id),
    at: new Date(r.updated_at).toISOString(),
    status: r.status,
    ratio: Number(r.ratio),
    confidence: r.confidence == null ? null : Number(r.confidence),
    factor: r.factor,
  }))
}

export async function getNotifications() {
  const s = await getSummary({ period: 'month' })
  if (!s.warning) return []
  return [
    {
      id: `status-${todayWIB()}`,
      unread: true,
      title: s.warning.title,
      detail: `Early warning · Status ${STATUS_LABEL[s.status]}`,
      created_at: s.updated_at,
    },
  ]
}
