import { CATEGORIES } from '../../config/constants.js'
import { query } from '../../db/pool.js'
import { cashStatus } from '../../utils/format.js'
import { fetchModelInfo, predictCashflow } from '../../utils/genaiClient.js'
import {
  addDays,
  addMonths,
  dayNumber,
  formatDayMonth,
  monthKey,
  monthLabel,
  startOfWeek,
  todayWIB,
} from '../../utils/time.js'

let cachedModelF1 = null
const predCache = new Map()

function getCachedPred(key) {
  const entry = predCache.get(key)
  if (entry && entry.expiresAt > Date.now()) return entry.value
  predCache.delete(key)
  return null
}

function setCachedPred(key, value) {
  predCache.set(key, { value, expiresAt: Date.now() + 5000 })
}

function monthLastDay(key) {
  const [y, m] = key.split('-').map(Number)
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10)
}

function buildBuckets(period, today) {
  if (period === 'week') {
    const thisWeekStart = startOfWeek(today)
    return Array.from({ length: 6 }, (_, i) => {
      const start = addDays(thisWeekStart, (i - 5) * 7)
      const end = i === 5 ? today : addDays(start, 6)
      return { key: start, label: formatDayMonth(start), start, end }
    })
  }

  const thisMonth = monthKey(today)
  return Array.from({ length: 6 }, (_, i) => {
    const key = addMonths(thisMonth, i - 5)
    return {
      key,
      label: monthLabel(key),
      start: `${key}-01`,
      end: i === 5 ? today : monthLastDay(key),
    }
  })
}

function mapExpensesToModelGroups(catTotals) {
  const cogs = catTotals.get('Bahan baku') || 0
  const payroll = catTotals.get('Gaji & upah') || 0
  const operating =
    (catTotals.get('Sewa & utilitas') || 0) +
    (catTotals.get('Marketing & event') || 0) +
    (catTotals.get('Peralatan & perawatan') || 0) +
    (catTotals.get('Lainnya') || 0)
  return { cogs, payroll, operating }
}

async function getModelF1() {
  if (cachedModelF1 != null) return cachedModelF1
  try {
    const res = await fetchModelInfo()
    const macroF1 = res.ok ? res.data?.metrics?.macro_f1 ?? res.data?.metrics?.f1_macro : null
    if (typeof macroF1 === 'number' && Number.isFinite(macroF1)) {
      cachedModelF1 = macroF1
      return cachedModelF1
    }
  } catch {
    // Abaikan jika /model/info gagal; tidak memblokir ringkasan
  }
  return null
}

async function recordHistoryAndNotification(period, bucketKey, summary) {
  if (!summary || summary.status === 'belum' || summary.model_error) return

  const lastHist = await query(
    `SELECT status, inflow, outflow
     FROM cashflow_history
     WHERE period_type = $1 AND period_key = $2
     ORDER BY evaluated_at DESC, id DESC
     LIMIT 1`,
    [period, bucketKey],
  )
  const prev = lastHist.rows[0]
  if (
    !prev ||
    prev.status !== summary.status ||
    prev.inflow !== Math.round(summary.inflow) ||
    prev.outflow !== Math.round(summary.outflow)
  ) {
    await query(
      `INSERT INTO cashflow_history (period_type, period_key, status, ratio, confidence, factor, inflow, outflow)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [
        period,
        bucketKey,
        summary.status,
        summary.ratio ?? 0,
        summary.confidence,
        summary.main_factor || 'Rasio pengeluaran / omzet',
        Math.round(summary.inflow),
        Math.round(summary.outflow),
      ],
    )
  }

  if (summary.status === 'waspada' || summary.status === 'kritis') {
    const dedupeKey = `${period}:${bucketKey}:${summary.status}`
    const title =
      summary.status === 'kritis'
        ? 'Rasio pengeluaran melewati 90% dari omzet.'
        : `Status kas ${period === 'week' ? 'minggu' : 'bulan'} ini Waspada (${Math.round((summary.ratio || 0) * 100)}%).`
    const detail = summary.top_category?.name
      ? `Faktor utama: ${summary.top_category.name} · Early warning`
      : 'Early warning'

    await query(
      `INSERT INTO notifications (dedupe_key, unread, title, detail)
       VALUES ($1, TRUE, $2, $3)
       ON CONFLICT (dedupe_key) DO UPDATE SET
         title = EXCLUDED.title,
         detail = EXCLUDED.detail`,
      [dedupeKey, title, detail],
    )
  }
}

export async function buildCashflowSnapshot({
  period = 'month',
  category = '',
  persist = true,
  includePrediction = true,
} = {}) {
  const today = todayWIB()
  const buckets = buildBuckets(period, today)
  const rangeStart = buckets[0].start
  const rangeEnd = buckets[buckets.length - 1].end
  const sevenDaysStart = addDays(today, -6)
  const queryStart = sevenDaysStart < rangeStart ? sevenDaysStart : rangeStart

  const [salesRes, expRes] = await Promise.all([
    query(
      `SELECT sale_date AS date, revenue
       FROM daily_sales
       WHERE sale_date >= $1 AND sale_date <= $2`,
      [queryStart, rangeEnd],
    ),
    query(
      `SELECT expense_date AS date, category, amount
       FROM expenses
       WHERE expense_date >= $1 AND expense_date <= $2`,
      [queryStart, rangeEnd],
    ),
  ])

  const series = buckets.map((b) => {
    let inflow = 0
    for (const s of salesRes.rows) {
      if (s.date >= b.start && s.date <= b.end) inflow += s.revenue
    }
    let outflow = 0
    for (const e of expRes.rows) {
      if (e.date >= b.start && e.date <= b.end && (!category || e.category === category)) {
        outflow += e.amount
      }
    }
    return { label: b.label, inflow, outflow }
  })

  const curBucket = buckets[buckets.length - 1]
  const prevBucket = buckets[buckets.length - 2]

  // Agregat keseluruhan periode aktif (untuk status kas & kartu KPI)
  let periodInflow = 0
  for (const s of salesRes.rows) {
    if (s.date >= curBucket.start && s.date <= curBucket.end) periodInflow += s.revenue
  }

  let prevInflow = 0
  for (const s of salesRes.rows) {
    if (s.date >= prevBucket.start && s.date <= prevBucket.end) prevInflow += s.revenue
  }

  const periodCatMap = new Map()
  let periodOutflow = 0
  for (const e of expRes.rows) {
    if (e.date >= curBucket.start && e.date <= curBucket.end) {
      periodOutflow += e.amount
      periodCatMap.set(e.category, (periodCatMap.get(e.category) || 0) + e.amount)
    }
  }

  let prevOutflow = 0
  for (const e of expRes.rows) {
    if (e.date >= prevBucket.start && e.date <= prevBucket.end) prevOutflow += e.amount
  }

  const categories = CATEGORIES.map((cat) => ({
    category: cat,
    total: periodCatMap.get(cat) || 0,
  })).sort((a, b) => b.total - a.total)

  const topCat = categories[0]
  const totalOutflow = periodOutflow
  const ratio = periodInflow > 0 ? totalOutflow / periodInflow : null

  // Agregat 7 hari untuk model klasifikasi ML
  let rev7d = 0
  for (const s of salesRes.rows) {
    if (s.date >= sevenDaysStart && s.date <= today) rev7d += s.revenue
  }
  const cat7d = new Map()
  for (const e of expRes.rows) {
    if (e.date >= sevenDaysStart && e.date <= today) {
      cat7d.set(e.category, (cat7d.get(e.category) || 0) + e.amount)
    }
  }
  const exp7dGroups = mapExpensesToModelGroups(cat7d)
  const exp7dTotal = exp7dGroups.cogs + exp7dGroups.payroll + exp7dGroups.operating

  const use7d = rev7d > 0 && exp7dTotal > 0
  const periodGroups = mapExpensesToModelGroups(periodCatMap)
  const mlInput = use7d
    ? {
        period_start: sevenDaysStart,
        period_end: today,
        is_period_complete: true,
        source_type: 'owner_aggregate',
        revenue_7d_idr: rev7d,
        cogs_7d_idr: exp7dGroups.cogs,
        payroll_7d_idr: exp7dGroups.payroll,
        operating_7d_idr: exp7dGroups.operating,
      }
    : periodInflow > 0 && periodOutflow > 0
      ? {
          period_start: curBucket.start,
          period_end: curBucket.end,
          is_period_complete: true,
          source_type: 'owner_aggregate',
          revenue_7d_idr: periodInflow,
          cogs_7d_idr: periodGroups.cogs,
          payroll_7d_idr: periodGroups.payroll,
          operating_7d_idr: periodGroups.operating,
        }
      : null

  const d = dayNumber(today)
  const periodLabel =
    period === 'week'
      ? 'Minggu ini'
      : `${monthLabel(monthKey(today))} ${today.slice(0, 4)} (s.d. ${d})`

  const inflowNote =
    period === 'week'
      ? 'Minggu ini · data kasir'
      : `${monthLabel(monthKey(today))} 1–${d} · data kasir`

  const prevNet = prevInflow - prevOutflow
  const netNote =
    prevInflow === 0 && prevOutflow === 0
      ? 'Belum ada data periode sebelumnya'
      : `Sebelumnya (penuh): ${prevNet >= 0 ? 'Rp ' : '-Rp '}${(Math.abs(prevNet) / 1e6).toFixed(1).replace('.', ',')} jt`

  if (periodInflow <= 0) {
    return {
      summary: {
        status: 'belum',
        ratio: null,
        confidence: null,
        inflow: 0,
        outflow: totalOutflow,
        f1: null,
        model_error: false,
        inflow_note: inflowNote,
        net_note: netNote,
        top_category: topCat && totalOutflow > 0 ? { name: topCat.category, share: topCat.total / totalOutflow } : null,
        main_factor: null,
        period_label: periodLabel,
        warning: null,
        updated_at: new Date().toISOString(),
      },
      series,
      categories,
      shap: [],
      modelPrediction: null,
    }
  }

  let status = cashStatus(ratio)
  let confidence = null
  let mainFactor = topCat ? topCat.category : 'Rasio pengeluaran / omzet'
  let shap = []
  let modelError = false
  let modelPrediction = null
  let f1 = null

  if (mlInput && includePrediction) {
    const cacheKey = JSON.stringify(mlInput)
    try {
      const cached = getCachedPred(cacheKey)
      const [predRes, f1Val] = await Promise.all([
        cached ? Promise.resolve(cached) : predictCashflow(mlInput),
        getModelF1(),
      ])
      if (!cached && predRes.ok && predRes.data) {
        setCachedPred(cacheKey, predRes)
      }
      f1 = f1Val
      if (!predRes.ok || !predRes.data) {
        modelError = true
      } else if (predRes.data.status && predRes.data.status !== 'BELUM_ADA_DATA') {
        const pred = predRes.data
        status = String(pred.status).toLowerCase()
        confidence = pred.confidence ?? null
        mainFactor = pred.main_factor || mainFactor
        shap = Array.isArray(pred.factors)
          ? pred.factors.map((f) => ({ label: f.category, value: f.value }))
          : []
        modelPrediction = {
          predicted_status_next_week: pred.status,
          confidence: pred.confidence,
          probabilities: pred.probabilities,
          status_current_week: pred.rule_status || pred.status,
          status_current_week_source: 'dihitung_dari_rasio',
          derived_features: pred.derived_features,
        }
      }
    } catch {
      modelError = true
    }
  }

  const warning =
    !modelError && (status === 'waspada' || status === 'kritis')
      ? {
          title:
            status === 'kritis'
              ? 'Rasio pengeluaran melewati 90% dari omzet.'
              : `Pengeluaran ${topCat?.category?.toLowerCase() || 'operasional'} mendominasi (${Math.round(((topCat?.total || 0) / (totalOutflow || 1)) * 100)}%).`,
          detail:
            status === 'kritis'
              ? 'Segera evaluasi pos pengeluaran terbesar atau tanyakan saran efisiensi ke Asisten AI.'
              : 'Pantau pengeluaran berikutnya agar status tidak naik ke Kritis. Tanyakan ke Asisten AI untuk detail.',
          ask: `Kenapa status kas ${period === 'week' ? 'minggu' : 'bulan'} ini ${status}?`,
        }
      : null

  const summary = {
    status,
    ratio,
    confidence,
    inflow: periodInflow,
    outflow: totalOutflow,
    f1,
    model_error: modelError,
    inflow_note: inflowNote,
    net_note: netNote,
    top_category:
      topCat && totalOutflow > 0
        ? { name: topCat.category, share: topCat.total / totalOutflow }
        : { name: '–', share: 0 },
    main_factor: mainFactor,
    period_label: periodLabel,
    warning,
    updated_at: new Date().toISOString(),
  }

  if (persist) {
    await recordHistoryAndNotification(period, curBucket.key, summary)
  }

  return { summary, series, categories, shap, modelPrediction }
}

export async function getCashflowHistory() {
  const res = await query(
    `SELECT id, evaluated_at AS at, status, ratio, confidence, factor
     FROM cashflow_history
     ORDER BY evaluated_at DESC, id DESC
     LIMIT 20`,
  )
  return res.rows.map((r) => ({
    ...r,
    at: new Date(r.at).toISOString(),
  }))
}

export async function getNotifications() {
  const existing = await query(
    `SELECT id, unread, title, detail, created_at
     FROM notifications
     ORDER BY created_at DESC, id DESC
     LIMIT 20`,
  )
  if (existing.rowCount === 0) {
    await buildCashflowSnapshot({ period: 'month', persist: true })
    const refreshed = await query(
      `SELECT id, unread, title, detail, created_at
       FROM notifications
       ORDER BY created_at DESC, id DESC
       LIMIT 20`,
    )
    return refreshed.rows.map((r) => ({
      id: String(r.id),
      unread: r.unread,
      title: r.title,
      detail: r.detail,
      created_at: new Date(r.created_at).toISOString(),
    }))
  }

  return existing.rows.map((r) => ({
    id: String(r.id),
    unread: r.unread,
    title: r.title,
    detail: r.detail,
    created_at: new Date(r.created_at).toISOString(),
  }))
}
