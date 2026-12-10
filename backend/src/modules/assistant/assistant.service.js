import { query, withTransaction } from '../../db/pool.js'
import { AppError } from '../../utils/errors.js'
import { askAssistantService } from '../../utils/genaiClient.js'
import { buildCashflowSnapshot, getCashflowHistory } from '../cashflow/cashflow.service.js'

function buildLocalFallback(summary) {
  if (!summary || summary.status === 'belum') {
    return 'Data arus kas periode ini belum cukup (omzet masih kosong). Catat pemasukan dan pengeluaran terlebih dahulu.'
  }
  const pct = Math.round((summary.ratio || 0) * 100)
  return `Status kas ${summary.status}, rasio ${pct}%.`
}

export async function getAssistantHistory(userId) {
  const res = await query(
    `SELECT role, text, intent, intent_score, sources, created_at AS at
     FROM assistant_messages
     WHERE user_id = $1
     ORDER BY created_at ASC, id ASC
     LIMIT 100`,
    [userId],
  )

  return res.rows.map((r) => {
    const base = {
      role: r.role,
      text: r.text,
      at: new Date(r.at).toISOString(),
    }
    if (r.role === 'assistant') {
      base.intent = r.intent
      base.intent_score = r.intent_score
      base.sources = Array.isArray(r.sources) ? r.sources : []
    }
    return base
  })
}

export async function sendAssistantMessage(userId, text) {
  const [snap, history] = await Promise.all([
    buildCashflowSnapshot({ period: 'month', persist: false, includePrediction: true }),
    getCashflowHistory(),
  ])

  const s = snap.summary
  const context = {
    summary: {
      status: s.status,
      ratio: s.ratio,
      confidence: s.confidence,
      inflow: s.inflow,
      outflow: s.outflow,
      top_category:
        s.top_category && s.top_category.name && s.top_category.name !== '–'
          ? s.top_category
          : null,
      main_factor: s.main_factor,
      period_label: s.period_label,
      updated_at: s.updated_at,
    },
    categories: snap.categories.slice(0, 20),
    shap: snap.shap.slice(0, 20),
    series: snap.series.slice(-4),
    history: history.slice(0, 3).map((h) => ({
      at: h.at,
      status: h.status,
      ratio: h.ratio,
      confidence: h.confidence,
      factor: h.factor,
    })),
    model_prediction: snap.modelPrediction || null,
  }

  let aiRes
  try {
    aiRes = await askAssistantService({ text, context })
  } catch {
    throw new AppError(
      503,
      'AI_UNAVAILABLE',
      'Asisten sedang sibuk (kuota API). Coba lagi sebentar ya.',
      { meta: { fallback: buildLocalFallback(s) } },
    )
  }

  if (!aiRes.ok || !aiRes.data?.success) {
    const errBody = aiRes.data?.error || {}
    if (aiRes.status === 422 && errBody.code === 'VALIDATION') {
      throw new AppError(422, 'VALIDATION', errBody.message || 'Pertanyaan tidak valid.', {
        fields: errBody.fields,
      })
    }
    const fallback = errBody.meta?.fallback || buildLocalFallback(s)
    throw new AppError(
      503,
      'AI_UNAVAILABLE',
      errBody.message || 'Asisten sedang sibuk (kuota API). Coba lagi sebentar ya.',
      { meta: { fallback } },
    )
  }

  const reply = aiRes.data.data
  const createdAt = reply.created_at || new Date().toISOString()

  await withTransaction(async (client) => {
    await client.query(
      `INSERT INTO assistant_messages (user_id, role, text, created_at)
       VALUES ($1, 'user', $2, $3)`,
      [userId, text, createdAt],
    )
    await client.query(
      `INSERT INTO assistant_messages (user_id, role, text, intent, intent_score, sources, created_at)
       VALUES ($1, 'assistant', $2, $3, $4, $5::jsonb, $6)`,
      [
        userId,
        reply.text,
        reply.intent || null,
        reply.intent_score ?? null,
        JSON.stringify(reply.sources || []),
        createdAt,
      ],
    )
  })

  return {
    text: reply.text,
    intent: reply.intent,
    intent_score: reply.intent_score,
    sources: reply.sources || [],
    created_at: createdAt,
  }
}
