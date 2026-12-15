import jwt from 'jsonwebtoken'
import { env } from '../config/env.js'
import { query } from '../db/pool.js'
import { AppError, asyncHandler } from '../utils/errors.js'

export const requireAuth = asyncHandler(async (req, _res, next) => {
  const authHeader = req.headers.authorization || ''
  if (!authHeader.startsWith('Bearer ')) {
    throw new AppError(401, 'UNAUTHORIZED', 'Sesi berakhir. Masuk lagi untuk melanjutkan.')
  }

  const token = authHeader.slice(7).trim()
  let payload
  try {
    payload = jwt.verify(token, env.jwtSecret, { algorithms: ['HS256'] })
  } catch {
    throw new AppError(401, 'UNAUTHORIZED', 'Sesi berakhir. Masuk lagi untuk melanjutkan.')
  }

  if (payload.jti) {
    const revoked = await query('SELECT 1 FROM revoked_tokens WHERE jti = $1', [payload.jti])
    if (revoked.rowCount > 0) {
      throw new AppError(401, 'UNAUTHORIZED', 'Sesi berakhir. Masuk lagi untuk melanjutkan.')
    }
  }

  const userRes = await query(
    'SELECT id, name, email, phone, role, is_verified FROM users WHERE id = $1',
    [payload.sub],
  )
  if (userRes.rowCount === 0) {
    throw new AppError(401, 'UNAUTHORIZED', 'Sesi berakhir. Masuk lagi untuk melanjutkan.')
  }

  req.user = userRes.rows[0]
  req.auth = payload
  next()
})

export const requireRole = (...roles) => (req, _res, next) => {
  if (!req.user) {
    return next(new AppError(401, 'UNAUTHORIZED', 'Sesi berakhir. Masuk lagi untuk melanjutkan.'))
  }
  if (!roles.includes(req.user.role)) {
    return next(new AppError(403, 'FORBIDDEN', 'Akunmu tidak punya akses ke halaman ini.'))
  }
  return next()
}
