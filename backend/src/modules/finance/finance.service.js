import { Readable } from 'node:stream'
import Papa from 'papaparse'
import readXlsxFile from 'read-excel-file/node'
import { CATEGORIES } from '../../config/constants.js'
import { query } from '../../db/pool.js'
import { AppError } from '../../utils/errors.js'
import { cashStatus } from '../../utils/format.js'
import { isValidDate, todayWIB } from '../../utils/time.js'

export async function listExpenses({ category, page = 1, page_size = 6 }) {
  const where = []
  const params = []
  if (category) {
    params.push(category)
    where.push(`category = $${params.length}`)
  }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : ''

  const countRes = await query(`SELECT COUNT(*)::int AS total FROM expenses ${whereSql}`, params)
  const total = countRes.rows[0].total
  const totalPages = Math.max(1, Math.ceil(total / page_size))
  const offset = (page - 1) * page_size

  const rowsRes = await query(
    `SELECT id, expense_date AS date, category, amount, note
     FROM expenses
     ${whereSql}
     ORDER BY expense_date DESC, id DESC
     LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, page_size, offset],
  )

  return {
    items: rowsRes.rows,
    page,
    page_size,
    total,
    total_pages: totalPages,
  }
}

export async function getExpenseSummary() {
  const today = todayWIB()
  const monthPrefix = today.slice(0, 7)

  const [revRes, outRes, catRes] = await Promise.all([
    query('SELECT revenue FROM daily_sales WHERE sale_date = $1', [today]),
    query('SELECT COALESCE(SUM(amount), 0)::bigint AS outflow FROM expenses WHERE expense_date = $1', [
      today,
    ]),
    query(
      `SELECT category, COALESCE(SUM(amount), 0)::bigint AS total
       FROM expenses
       WHERE to_char(expense_date, 'YYYY-MM') = $1
       GROUP BY category`,
      [monthPrefix],
    ),
  ])

  const revenue = revRes.rows[0]?.revenue ?? null
  const outflow = outRes.rows[0].outflow
  const ratio = revenue ? outflow / revenue : null

  const byCat = new Map(catRes.rows.map((r) => [r.category, r.total]))
  const month = CATEGORIES.map((category) => ({
    category,
    total: byCat.get(category) || 0,
  })).sort((a, b) => b.total - a.total)

  return {
    today: {
      revenue,
      outflow,
      ratio,
      status: revenue ? cashStatus(ratio) : null,
    },
    month,
  }
}

export async function createExpense({ date, category, amount, note = '' }, userId) {
  const res = await query(
    `INSERT INTO expenses (expense_date, category, amount, note, created_by)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING id, expense_date AS date, category, amount, note`,
    [date, category, Math.round(amount), note || '', userId],
  )
  return res.rows[0]
}

export async function updateExpense(id, { date, category, amount, note = '' }) {
  const res = await query(
    `UPDATE expenses
     SET expense_date = $1, category = $2, amount = $3, note = $4, updated_at = NOW()
     WHERE id = $5
     RETURNING id, expense_date AS date, category, amount, note`,
    [date, category, Math.round(amount), note || '', id],
  )
  if (res.rowCount === 0) {
    throw new AppError(404, 'NOT_FOUND', 'Catatan tidak ditemukan.')
  }
  return res.rows[0]
}

export async function listDailySales(limit = 14) {
  const salesRes = await query(
    `SELECT s.sale_date AS date,
            s.revenue,
            s.source,
            COALESCE(e.outflow, 0)::bigint AS outflow
     FROM daily_sales s
     LEFT JOIN (
       SELECT expense_date, SUM(amount)::bigint AS outflow
       FROM expenses
       GROUP BY expense_date
     ) e ON e.expense_date = s.sale_date
     ORDER BY s.sale_date DESC
     LIMIT $1`,
    [limit],
  )

  return salesRes.rows.map((r) => {
    const ratio = r.revenue ? r.outflow / r.revenue : null
    return {
      date: r.date,
      revenue: r.revenue,
      outflow: r.outflow,
      ratio,
      status: cashStatus(ratio),
      source: r.source,
    }
  })
}

export async function upsertDailySale({ date, revenue }, userId, source = 'Manual') {
  const res = await query(
    `INSERT INTO daily_sales (sale_date, revenue, source, updated_by)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (sale_date) DO UPDATE SET
       revenue = EXCLUDED.revenue,
       source = EXCLUDED.source,
       updated_by = EXCLUDED.updated_by,
       updated_at = NOW()
     RETURNING sale_date AS date, revenue`,
    [date, Math.round(revenue), source, userId],
  )
  return res.rows[0]
}

export const IMPORT_MAX_ROWS = 3700 // ±10 tahun data harian
export const IMPORT_MIN_DATE = '2020-01-01'
export const IMPORT_MAX_REVENUE = 100_000_000_000 // Rp100 miliar per hari: di atas ini pasti salah ketik
const IMPORT_MAX_ERRORS_SHOWN = 100

/**
 * Baca nominal rupiah dari sel CSV/XLSX secara KETAT. Mengembalikan angka, atau NaN bila ragu.
 * Lebih baik menolak baris (dan memberi tahu pengguna) daripada menyimpan angka yang diam-diam salah.
 *   "1.500.000" -> 1500000   "Rp 1.500.000" -> 1500000   "1500000,50" -> 1500000.5   "1.5e6" -> 1500000
 *   "1,500,000" -> 1500000   "12abc" -> NaN              "-5" -> NaN                  "1e30" -> NaN (di luar batas)
 */
export function parseRupiah(raw) {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : NaN
  let t = String(raw ?? '').trim().replace(/^rp\.?\s*/i, '').replace(/\s+/g, '')
  if (t === '') return NaN
  if (/^\d+(\.\d+)?e\+?\d+$/i.test(t)) return Number(t) // notasi ilmiah hasil ekspor spreadsheet
  if (!/^[\d.,]+$/.test(t)) return NaN
  const dots = (t.match(/\./g) || []).length
  const commas = (t.match(/,/g) || []).length
  if (dots > 0 && commas > 0) {
    const lastDot = t.lastIndexOf('.')
    const lastComma = t.lastIndexOf(',')
    const dec = lastDot > lastComma ? '.' : ','
    const thou = dec === '.' ? ',' : '.'
    if ((t.match(new RegExp(`\\${thou}`, 'g')) || []).length < 1) return NaN
    t = t.split(thou).join('').replace(dec, '.')
  } else if (dots > 1) {
    if (!/^\d{1,3}(\.\d{3})+$/.test(t)) return NaN
    t = t.replace(/\./g, '')
  } else if (commas > 1) {
    if (!/^\d{1,3}(,\d{3})+$/.test(t)) return NaN
    t = t.replace(/,/g, '')
  } else if (dots === 1) {
    if (/^\d{1,3}\.\d{3}$/.test(t)) t = t.replace('.', '') // "1.500" = seribu lima ratus (format Indonesia)
  } else if (commas === 1) {
    t = t.replace(',', '.') // koma = desimal (format Indonesia)
  }
  return /^\d+(\.\d+)?$/.test(t) ? Number(t) : NaN
}

async function parseSalesFile(file) {
  if (!file) {
    throw new AppError(422, 'FILE_INVALID', 'File tidak ditemukan.')
  }
  const name = String(file.originalname || '').toLowerCase()
  let rows = []

  try {
    if (name.endsWith('.csv')) {
      const text = file.buffer.toString('utf8')
      rows = Papa.parse(text, {
        header: true,
        skipEmptyLines: true,
        transformHeader: (h) => h.trim().toLowerCase(),
      }).data
    } else if (name.endsWith('.xlsx')) {
      const arr = await readXlsxFile(Readable.from(file.buffer))
      const head = (arr[0] || []).map((h) => String(h ?? '').trim().toLowerCase())
      rows = arr.slice(1).map((r) => Object.fromEntries(head.map((h, i) => [h, r[i]])))
    } else {
      throw new AppError(422, 'FILE_INVALID', 'File tidak didukung. Gunakan .csv atau .xlsx')
    }
  } catch (err) {
    if (err instanceof AppError) throw err
    throw new AppError(422, 'FILE_INVALID', 'File tidak bisa dibaca. Pastikan formatnya benar.')
  }

  if (rows.length > IMPORT_MAX_ROWS) {
    throw new AppError(
      422,
      'FILE_INVALID',
      `File terlalu panjang (${rows.length} baris). Maksimal ${IMPORT_MAX_ROWS} baris per impor.`,
    )
  }

  const sample = rows[0] || {}
  const dk = ['tanggal', 'date'].find((k) => k in sample)
  const vk = ['total_omzet', 'omzet', 'revenue'].find((k) => k in sample)
  if (!dk || !vk) {
    throw new AppError(422, 'FILE_INVALID', 'Kolom wajib tidak ditemukan: tanggal, total_omzet.')
  }

  const existingRes = await query('SELECT sale_date FROM daily_sales')
  const existingDates = new Set(existingRes.rows.map((r) => r.sale_date))

  const seen = new Set()
  const valid = []
  const errors = []
  const today = todayWIB()

  rows.forEach((r, idx) => {
    const row = idx + 2
    let d = r[dk]
    if (d instanceof Date) d = d.toISOString().slice(0, 10)
    d = String(d ?? '').trim()

    const raw = r[vk]
    const value = parseRupiah(raw)

    const bad = (reason) => errors.push({ row, date: d, value: raw ?? '', reason })
    if (!isValidDate(d)) return bad('Format tanggal salah (gunakan YYYY-MM-DD)')
    if (d > today) return bad('Tanggal di masa depan')
    if (d < IMPORT_MIN_DATE) return bad(`Tanggal terlalu lama (sebelum ${IMPORT_MIN_DATE})`)
    if (!Number.isFinite(value)) return bad('Nilai omzet bukan angka')
    if (Math.round(value) <= 0) return bad('Nilai omzet harus lebih dari 0')
    if (value > IMPORT_MAX_REVENUE) return bad('Nilai omzet tidak masuk akal (terlalu besar)')
    if (seen.has(d)) return bad('Tanggal ganda di dalam file')

    seen.add(d)
    valid.push({ row, date: d, value: Math.round(value), overwrite: existingDates.has(d) })
  })

  return { valid, errors }
}

export async function previewSalesImport(file) {
  const { valid, errors } = await parseSalesFile(file)
  return {
    valid: valid.length,
    overwrite: valid.filter((v) => v.overwrite).length,
    errors: errors.slice(0, IMPORT_MAX_ERRORS_SHOWN),
    errors_total: errors.length,
    rows: valid,
  }
}

export async function commitSalesImport(file, userId) {
  const { valid, errors } = await parseSalesFile(file)

  if (valid.length > 0) {
    // Satu perintah massal (unnest) alih-alih ribuan INSERT satu per satu
    await query(
      `INSERT INTO daily_sales (sale_date, revenue, source, updated_by)
       SELECT t.d, t.r, 'Impor', $3
       FROM unnest($1::date[], $2::bigint[]) AS t(d, r)
       ON CONFLICT (sale_date) DO UPDATE SET
         revenue = EXCLUDED.revenue,
         source = 'Impor',
         updated_by = EXCLUDED.updated_by,
         updated_at = NOW()`,
      [valid.map((v) => v.date), valid.map((v) => v.value), userId],
    )
  }

  return {
    imported: valid.length,
    overwritten: valid.filter((v) => v.overwrite).length,
    skipped: errors.length,
  }
}
