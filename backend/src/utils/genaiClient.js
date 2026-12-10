import { env } from '../config/env.js'

async function postJson(baseUrl, path, body) {
  const headers = { 'Content-Type': 'application/json', Accept: 'application/json' }
  if (env.genai.internalApiKey) {
    headers['X-Internal-Service-Key'] = env.genai.internalApiKey
  }

  const res = await fetch(`${baseUrl}${path}`, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(env.genai.timeoutMs),
  })

  const data = await res.json().catch(() => null)
  return { ok: res.ok, status: res.status, data }
}

async function getJson(baseUrl, path) {
  const headers = { Accept: 'application/json' }
  if (env.genai.internalApiKey) {
    headers['X-Internal-Service-Key'] = env.genai.internalApiKey
  }

  const res = await fetch(`${baseUrl}${path}`, {
    method: 'GET',
    headers,
    signal: AbortSignal.timeout(env.genai.timeoutMs),
  })

  const data = await res.json().catch(() => null)
  return { ok: res.ok, status: res.status, data }
}

export async function predictCashflow(payload) {
  return postJson(env.genai.modelApiUrl, '/predict', payload)
}

export async function fetchModelInfo() {
  return getJson(env.genai.modelApiUrl, '/model/info')
}

export async function askAssistantService(payload) {
  return postJson(env.genai.assistantApiUrl, '/internal/v1/assistant/answer', payload)
}
