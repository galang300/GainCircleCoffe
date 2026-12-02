export class AppError extends Error {
  constructor(status, code, message, extra = {}) {
    super(message)
    this.name = 'AppError'
    this.status = status
    this.code = code
    this.fields = extra.fields || null
    this.retryAfter = extra.retry_after ?? null
    this.meta = extra.meta || null
  }
}

export const ok = (res, data = {}, status = 200) => {
  return res.status(status).json({ success: true, data })
}

export const asyncHandler = (fn) => (req, res, next) => {
  Promise.resolve(fn(req, res, next)).catch(next)
}
