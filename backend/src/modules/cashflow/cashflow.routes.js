import { Router } from 'express'
import { requireAuth, requireRole } from '../../middleware/auth.js'
import { validate } from '../../middleware/validate.js'
import { asyncHandler, ok } from '../../utils/errors.js'
import { cashflowQuerySchema } from './cashflow.schema.js'
import * as cashflowService from './cashflow.service.js'

const router = Router()
const ownerOnly = [requireAuth, requireRole('owner')]

router.get(
  '/cashflow/summary',
  ...ownerOnly,
  validate(cashflowQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    const snap = await cashflowService.buildCashflowSnapshot({ ...req.query, persist: true })
    return ok(res, snap.summary)
  }),
)

router.get(
  '/cashflow/series',
  ...ownerOnly,
  validate(cashflowQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    const snap = await cashflowService.buildCashflowSnapshot({
      ...req.query,
      persist: false,
      includePrediction: false,
    })
    return ok(res, snap.series)
  }),
)

router.get(
  '/cashflow/categories',
  ...ownerOnly,
  validate(cashflowQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    const snap = await cashflowService.buildCashflowSnapshot({
      ...req.query,
      persist: false,
      includePrediction: false,
    })
    return ok(res, snap.categories)
  }),
)

router.get(
  '/cashflow/shap',
  ...ownerOnly,
  validate(cashflowQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    const snap = await cashflowService.buildCashflowSnapshot({ ...req.query, persist: false })
    return ok(res, snap.shap)
  }),
)

router.get(
  '/cashflow/history',
  ...ownerOnly,
  asyncHandler(async (_req, res) => {
    const data = await cashflowService.getCashflowHistory()
    return ok(res, data)
  }),
)

router.get(
  '/notifications',
  ...ownerOnly,
  asyncHandler(async (_req, res) => {
    const data = await cashflowService.getNotifications()
    return ok(res, data)
  }),
)

export default router
