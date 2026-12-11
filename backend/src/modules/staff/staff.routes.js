import { Router } from 'express'
import { requireAuth, requireRole } from '../../middleware/auth.js'
import { validate } from '../../middleware/validate.js'
import { reservationCodeParamsSchema } from '../reservations/reservations.schema.js'
import { asyncHandler, ok } from '../../utils/errors.js'
import {
  patchReservationSchema,
  patchTableStatusSchema,
  staffReservationsQuerySchema,
  tableIdParamsSchema,
} from './staff.schema.js'
import * as staffService from './staff.service.js'

const router = Router()

router.use('/staff', requireAuth, requireRole('staff', 'owner'))

router.get(
  '/staff/reservations',
  validate(staffReservationsQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    const data = await staffService.listStaffReservations(req.query)
    return ok(res, data)
  }),
)

router.get(
  '/staff/reservations/:code',
  validate(reservationCodeParamsSchema, 'params'),
  asyncHandler(async (req, res) => {
    const data = await staffService.getStaffReservation(req.params.code)
    return ok(res, data)
  }),
)

router.patch(
  '/staff/reservations/:code',
  validate(reservationCodeParamsSchema, 'params'),
  validate(patchReservationSchema),
  asyncHandler(async (req, res) => {
    const data = await staffService.actOnReservation(req.params.code, req.body, req.user)
    return ok(res, data)
  }),
)

router.get(
  '/staff/tables/status',
  asyncHandler(async (_req, res) => {
    const data = await staffService.getTablesStatus()
    return ok(res, data)
  }),
)

router.patch(
  '/staff/tables/:id/status',
  validate(tableIdParamsSchema, 'params'),
  validate(patchTableStatusSchema),
  asyncHandler(async (req, res) => {
    const data = await staffService.updateTableStatus(req.params.id, req.body.status, req.user)
    return ok(res, data)
  }),
)

router.get(
  '/staff/tables/log',
  asyncHandler(async (_req, res) => {
    const data = await staffService.getTablesLog()
    return ok(res, data)
  }),
)

export default router
