import { query } from '../../db/pool.js'
import { AiServiceError, assistantApi } from '../../utils/aiClient.js'
import { AppError } from '../../utils/errors.js'
import { evaluate, getHistory } from './cashflow.service.js'

const UNAVAILABLE_MSG = 'Asisten sedang tidak tersedia. Coba lagi sebentar ya.'
const STATUS_LABEL = { sehat: 'Sehat', waspada: 'Waspada', kritis: 'Kritis', belum: 'Belum ada data' }

/** Ringkasan tanpa AI saat layanan asisten tidak bisa dijangkau sama sekali. */
function localFallback(s) {
  if (s.status === 'belum') return `Status kas ${s.period_label}: belum ada data omzet dan pengeluaran.`
  return `Status kas ${s.period_label}: ${STATUS_LABEL[s.status]}, rasio pengeluaran ${Math.round(
    s.ratio * 100,
  )}% dari omzet.`
}

/** Konteks sesuai skema CashflowContext di GEN-AI/assistant/app/schemas.py. */
export function buildContext({ summary, categories, series, shap, prediction }, history) {
  const context = {
    summary: {
      status: summary.status,
      ratio: summary.ratio,
      confidence: summary.confidence,
      inflow: summary.inflow,
      outflow: summary.outflow,
      top_category: summary.top_category,
      main_factor: summary.main_factor,
      period_label: summary.period_label,
      updated_at: summary.updated_at,
    },
    categories,
    shap,
    series,
    history: history.map(({ at, status, ratio, confidence, factor }) => ({
      at,
      status,
      ratio,
      confidence,
      factor,
    })),
  }
  // Respons POST /predict apa adanya; asisten hanya membaca status, keyakinan, probabilitas, faktor
  if (prediction) {
    context.model_prediction = {
      status: prediction.status,
      confidence: prediction.confidence,
      probabilities: prediction.probabilities,
      main_factor: prediction.main_factor,
      factors: prediction.factors,
      model_version: prediction.model_version,
    }
  }
  return context
}

async function saveExchange(userId, text, answer) {
  await query(
    `INSERT INTO assistant_messages (user_id, role, text) VALUES ($1, 'user', $2)`,
    [userId, text],
  )
  await query(
    `INSERT INTO assistant_messages (user_id, role, text, intent, intent_score, sources)
     VALUES ($1, 'assistant', $2, $3, $4, $5::jsonb)`,
    [userId, answer.text, answer.intent, answer.intent_score, JSON.stringify(answer.sources || [])],
  )
}

export async function sendMessage(userId, text) {
  const [evaluation, history] = await Promise.all([evaluate({ period: 'month' }), getHistory()])
  const context = buildContext(evaluation, history)

  let res
  try {
    res = await assistantApi.answer({ text, context })
  } catch (err) {
    if (!(err instanceof AiServiceError)) throw err
    console.warn('[assistant] layanan asisten gagal:', err.cause?.message || err.message)
    throw new AppError(503, 'AI_UNAVAILABLE', UNAVAILABLE_MSG, {
      meta: { fallback: localFallback(evaluation.summary) },
    })
  }

  const { status, body } = res
  if (status === 200 && body?.success) {
    await saveExchange(userId, text, body.data)
    return body.data
  }
  if (status === 422) {
    throw new AppError(422, 'VALIDATION', body?.error?.message || 'Pertanyaan tidak valid.', {
      fields: body?.error?.fields,
    })
  }
  if (status === 401) console.error('[assistant] INTERNAL_API_KEY tidak cocok dengan layanan asisten')
  throw new AppError(503, 'AI_UNAVAILABLE', body?.error?.message || UNAVAILABLE_MSG, {
    meta: { fallback: body?.error?.meta?.fallback || localFallback(evaluation.summary) },
  })
}

export async function getMessages(userId, limit = 100) {
  const res = await query(
    `SELECT role, text, intent, intent_score, sources, created_at
     FROM (
       SELECT * FROM assistant_messages WHERE user_id = $1 ORDER BY created_at DESC, id DESC LIMIT $2
     ) recent
     ORDER BY created_at ASC, id ASC`,
    [userId, limit],
  )
  return res.rows.map((r) => ({
    role: r.role,
    text: r.text,
    at: new Date(r.created_at).toISOString(),
    ...(r.role === 'assistant'
      ? {
          intent: r.intent,
          intent_score: r.intent_score == null ? null : Number(r.intent_score),
          sources: r.sources || [],
        }
      : {}),
  }))
}
