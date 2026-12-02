import { THRESHOLDS } from '../config/constants.js'

export function normalizePhone(raw) {
  const d = String(raw || '').replace(/[\s\-().]/g, '')
  let n = d
  if (n.startsWith('+62')) n = '0' + n.slice(3)
  else if (n.startsWith('62')) n = '0' + n.slice(2)
  return /^08\d{8,11}$/.test(n) ? n : ''
}

export function maskEmail(email) {
  const [u, d] = String(email || '').split('@')
  return u && d ? `${u.slice(0, 2)}***@${d}` : email
}

export function firstName(name) {
  return (
    String(name || '')
      .trim()
      .split(/\s+/)[0] || ''
  )
}

export function cashStatus(ratio) {
  if (ratio == null || !Number.isFinite(ratio)) return 'belum'
  if (ratio <= THRESHOLDS.sehat) return 'sehat'
  if (ratio <= THRESHOLDS.kritis) return 'waspada'
  return 'kritis'
}
