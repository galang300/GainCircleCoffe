import { Router } from 'express'
import { requireAuth, requireRole } from '../../middleware/auth.js'
import { validate } from '../../middleware/validate.js'
import { AppError, asyncHandler, ok } from '../../utils/errors.js'
import { subscribeTableEvents } from '../../utils/realtime.js'
import {
  availabilityQuerySchema,
  createReservationSchema,
  lookupQuerySchema,
  myReservationsQuerySchema,
  reservationCodeParamsSchema,
} from './reservations.schema.js'
import * as resService from './reservations.service.js'

const IDEMPOTENCY_KEY_RE = /^[A-Za-z0-9_\-:.]{1,128}$/

const router = Router()

router.get('/events/tables', subscribeTableEvents)

router.get(
  '/tables',
  asyncHandler(async (_req, res) => {
    const data = await resService.listTables()
    return ok(res, data)
  }),
)

router.get(
  '/availability',
  validate(availabilityQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    const data = await resService.getAvailability(req.query.date, req.query.slot)
    return ok(res, data)
  }),
)

router.post(
  '/reservations',
  requireAuth,
  requireRole('customer'),
  validate(createReservationSchema),
  asyncHandler(async (req, res) => {
    const idemKey = req.get('Idempotency-Key') || null
    if (idemKey !== null && !IDEMPOTENCY_KEY_RE.test(idemKey)) {
      throw new AppError(422, 'VALIDATION', 'Idempotency-Key tidak valid (1–128 karakter: huruf, angka, - _ : .).', {
        fields: { 'Idempotency-Key': 'Format tidak valid' },
      })
    }
    const data = await resService.createReservation(req.user, req.body, idemKey)
    return ok(res, data, 201)
  }),
)

router.get(
  '/reservations/mine',
  requireAuth,
  requireRole('customer'),
  validate(myReservationsQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    const data = await resService.listMyReservations(req.user.id, req.query)
    return ok(res, data)
  }),
)

router.get(
  '/reservations/lookup',
  validate(lookupQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    const clientIp = req.ip || req.socket?.remoteAddress || 'unknown'
    const data = await resService.lookupReservation(clientIp, req.query)
    return ok(res, data)
  }),
)

router.get(
  '/reservations/:code',
  requireAuth,
  requireRole('customer'),
  validate(reservationCodeParamsSchema, 'params'),
  asyncHandler(async (req, res) => {
    const data = await resService.getMyReservationByCode(req.user.id, req.params.code)
    return ok(res, data)
  }),
)

export default router
