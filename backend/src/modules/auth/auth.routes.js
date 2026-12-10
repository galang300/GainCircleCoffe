import { Router } from 'express'
import jwt from 'jsonwebtoken'
import { env } from '../../config/env.js'
import { requireAuth } from '../../middleware/auth.js'
import { validate } from '../../middleware/validate.js'
import { asyncHandler, ok } from '../../utils/errors.js'
import {
  loginSchema,
  registerSchema,
  resendOtpSchema,
  verifyOtpSchema,
} from './auth.schema.js'
import * as authService from './auth.service.js'

const router = Router()

router.post(
  '/auth/register',
  validate(registerSchema),
  asyncHandler(async (req, res) => {
    const data = await authService.registerCustomer(req.body)
    return ok(res, data, 201)
  }),
)

router.post(
  '/auth/login',
  validate(loginSchema),
  asyncHandler(async (req, res) => {
    const data = await authService.loginCustomer(req.body)
    return ok(res, data)
  }),
)

router.post(
  '/staff/auth/login',
  validate(loginSchema),
  asyncHandler(async (req, res) => {
    const data = await authService.loginStaff(req.body)
    return ok(res, data)
  }),
)

router.post(
  '/auth/otp/verify',
  validate(verifyOtpSchema),
  asyncHandler(async (req, res) => {
    const data = await authService.verifyOtp({ ...req.body, scope: 'customer' })
    return ok(res, data)
  }),
)

router.post(
  '/staff/auth/otp/verify',
  validate(verifyOtpSchema),
  asyncHandler(async (req, res) => {
    const data = await authService.verifyOtp({ ...req.body, scope: 'staff' })
    return ok(res, data)
  }),
)

router.post(
  '/auth/otp/resend',
  validate(resendOtpSchema),
  asyncHandler(async (req, res) => {
    const data = await authService.resendOtp(req.body)
    return ok(res, data)
  }),
)

router.post(
  '/auth/logout',
  asyncHandler(async (req, res) => {
    const authHeader = req.headers.authorization || ''
    if (authHeader.startsWith('Bearer ')) {
      try {
        const payload = jwt.verify(authHeader.slice(7).trim(), env.jwtSecret)
        await authService.revokeToken(payload)
      } catch {
        // Token sudah kedaluwarsa/tidak valid; tetap sukses logout
      }
    }
    return ok(res, {})
  }),
)

router.get('/auth/me', requireAuth, (req, res) => {
  return ok(res, authService.publicUser(req.user))
})

export default router
