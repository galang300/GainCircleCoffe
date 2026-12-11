import { env } from '../config/env.js'

/** Gagal menjangkau layanan GEN-AI (mati, timeout, atau respons bukan JSON). */
export class AiServiceError extends Error {
  constructor(service, cause) {
    super(`Layanan ${service} tidak dapat dijangkau`)
    this.name = 'AiServiceError'
    this.service = service
    this.cause = cause
  }
}

async function call(service, url, { method = 'GET', body } = {}) {
  const headers = { Accept: 'application/json' }
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  if (env.ai.internalKey) headers['X-Internal-Service-Key'] = env.ai.internalKey

  let res
  try {
    res = await fetch(url, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(env.ai.timeoutMs),
    })
  } catch (err) {
    throw new AiServiceError(service, err)
  }

  let json
  try {
    json = await res.json()
  } catch (err) {
    throw new AiServiceError(service, err)
  }
  return { status: res.status, body: json }
}

/** Layanan klasifikasi status kas (GEN-AI/model/api). */
export const modelApi = {
  predict: (input) => call('model', `${env.ai.modelUrl}/predict`, { method: 'POST', body: input }),
  info: () => call('model', `${env.ai.modelUrl}/model/info`),
  forecast: (input) => call('model', `${env.ai.modelUrl}/forecast`, { method: 'POST', body: input }),
}

/** Layanan Asisten AI Arus Kas (GEN-AI/assistant). */
export const assistantApi = {
  answer: (payload) =>
    call('assistant', `${env.ai.assistantUrl}/internal/v1/assistant/answer`, {
      method: 'POST',
      body: payload,
    }),
}
