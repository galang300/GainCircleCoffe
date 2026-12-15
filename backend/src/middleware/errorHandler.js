import { AppError } from '../utils/errors.js'

export function notFoundHandler(_req, res) {
  res.status(404).json({
    success: false,
    error: { code: 'NOT_FOUND', message: 'Endpoint tidak ditemukan.' },
  })
}

export function errorHandler(err, _req, res, _next) {
  if (err instanceof AppError) {
    const errorBody = {
      code: err.code,
      message: err.message,
    }
    if (err.fields) errorBody.fields = err.fields
    if (err.retryAfter != null) {
      errorBody.retry_after = err.retryAfter
      res.set('Retry-After', String(err.retryAfter))
    }
    if (err.meta) errorBody.meta = err.meta

    return res.status(err.status).json({ success: false, error: errorBody })
  }

  if (err?.type === 'entity.parse.failed') {
    return res.status(400).json({
      success: false,
      error: { code: 'BAD_JSON', message: 'Format data tidak valid.' },
    })
  }
  if (err?.type === 'entity.too.large') {
    return res.status(413).json({
      success: false,
      error: { code: 'PAYLOAD_TOO_LARGE', message: 'Data yang dikirim terlalu besar.' },
    })
  }

  if (err?.name === 'MulterError') {
    const msg =
      err.code === 'LIMIT_FILE_SIZE'
        ? 'Ukuran file melebihi 2 MB. Pecah menjadi beberapa file.'
        : 'File tidak valid.'
    return res.status(422).json({
      success: false,
      error: { code: 'FILE_INVALID', message: msg },
    })
  }

  console.error('[backend] unhandled error:', err)
  return res.status(500).json({
    success: false,
    error: { code: 'SERVER_ERROR', message: 'Server sedang bermasalah. Coba lagi beberapa saat.' },
  })
}
