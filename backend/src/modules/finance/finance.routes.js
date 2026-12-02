import { Router } from 'express'
import multer from 'multer'
import { SALES_MAX_BYTES } from '../../config/constants.js'
import { requireAuth, requireRole } from '../../middleware/auth.js'
import { validate } from '../../middleware/validate.js'
import { AppError, asyncHandler, ok } from '../../utils/errors.js'
import {
  expenseBodySchema,
  expensesQuerySchema,
  salesBodySchema,
  salesQuerySchema,
} from './finance.schema.js'
import * as financeService from './finance.service.js'

const router = Router()
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: SALES_MAX_BYTES },
})

const staffOrOwner = [requireAuth, requireRole('staff', 'owner')]

router.get(
  '/expenses',
  ...staffOrOwner,
  validate(expensesQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    const data = await financeService.listExpenses(req.query)
    return ok(res, data)
  }),
)

router.get(
  '/expenses/summary',
  ...staffOrOwner,
  asyncHandler(async (_req, res) => {
    const data = await financeService.getExpenseSummary()
    return ok(res, data)
  }),
)

router.post(
  '/expenses',
  ...staffOrOwner,
  validate(expenseBodySchema),
  asyncHandler(async (req, res) => {
    const data = await financeService.createExpense(req.body, req.user.id)
    return ok(res, data, 201)
  }),
)

router.patch(
  '/expenses/:id',
  ...staffOrOwner,
  validate(expenseBodySchema),
  asyncHandler(async (req, res) => {
    const id = Number.parseInt(req.params.id, 10)
    if (!Number.isFinite(id)) throw new AppError(404, 'NOT_FOUND', 'Catatan tidak ditemukan.')
    const data = await financeService.updateExpense(id, req.body)
    return ok(res, data)
  }),
)

router.get(
  '/sales/daily',
  ...staffOrOwner,
  validate(salesQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    const data = await financeService.listDailySales(req.query.limit)
    return ok(res, data)
  }),
)

router.post(
  '/sales/daily',
  ...staffOrOwner,
  validate(salesBodySchema),
  asyncHandler(async (req, res) => {
    const data = await financeService.upsertDailySale(req.body, req.user.id, 'Manual')
    return ok(res, data, 201)
  }),
)

router.post(
  '/sales/import/preview',
  ...staffOrOwner,
  upload.single('file'),
  asyncHandler(async (req, res) => {
    const data = await financeService.previewSalesImport(req.file)
    return ok(res, data)
  }),
)

router.post(
  '/sales/import/commit',
  ...staffOrOwner,
  upload.single('file'),
  asyncHandler(async (req, res) => {
    const data = await financeService.commitSalesImport(req.file, req.user.id)
    return ok(res, data)
  }),
)

export default router
