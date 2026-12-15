import { Router } from 'express'
import { requireAuth, requireRole } from '../../middleware/auth.js'
import { validate } from '../../middleware/validate.js'
import { asyncHandler, ok } from '../../utils/errors.js'
import { assistantLimiter } from '../../middleware/rateLimit.js'
import * as assistantService from './assistant.service.js'
import { assistantMessageSchema, cashflowQuerySchema } from './cashflow.schema.js'
import * as cashflowService from './cashflow.service.js'

const router = Router()
const ownerOnly = [requireAuth, requireRole('owner')]
const withPeriod = [...ownerOnly, validate(cashflowQuerySchema, 'query')]

router.get(
  '/cashflow/summary',
  ...withPeriod,
  asyncHandler(async (req, res) => ok(res, await cashflowService.getSummary(req.query))),
)

router.get(
  '/cashflow/series',
  ...withPeriod,
  asyncHandler(async (req, res) => ok(res, await cashflowService.getSeries(req.query))),
)

router.get(
  '/cashflow/categories',
  ...withPeriod,
  asyncHandler(async (req, res) => ok(res, await cashflowService.getCategories(req.query))),
)

router.get(
  '/cashflow/shap',
  ...withPeriod,
  asyncHandler(async (req, res) => ok(res, await cashflowService.getShap(req.query))),
)

router.get(
  '/cashflow/forecast',
  ...ownerOnly,
  asyncHandler(async (_req, res) => ok(res, await cashflowService.getForecast())),
)

router.get(
  '/cashflow/history',
  ...ownerOnly,
  asyncHandler(async (_req, res) => ok(res, await cashflowService.getHistory())),
)

router.get(
  '/notifications',
  ...ownerOnly,
  asyncHandler(async (_req, res) => ok(res, await cashflowService.getNotifications())),
)

router.get(
  '/assistant/history',
  ...ownerOnly,
  asyncHandler(async (req, res) => ok(res, await assistantService.getMessages(req.user.id))),
)

router.post(
  '/assistant/messages',
  ...ownerOnly,
  assistantLimiter,
  validate(assistantMessageSchema),
  asyncHandler(async (req, res) =>
    ok(res, await assistantService.sendMessage(req.user.id, req.body.text)),
  ),
)

export default router
