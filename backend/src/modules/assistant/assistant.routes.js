import { Router } from 'express'
import { requireAuth, requireRole } from '../../middleware/auth.js'
import { validate } from '../../middleware/validate.js'
import { asyncHandler, ok } from '../../utils/errors.js'
import { assistantMessageSchema } from './assistant.schema.js'
import * as assistantService from './assistant.service.js'

const router = Router()
const ownerOnly = [requireAuth, requireRole('owner')]

router.get(
  '/assistant/history',
  ...ownerOnly,
  asyncHandler(async (req, res) => {
    const data = await assistantService.getAssistantHistory(req.user.id)
    return ok(res, data)
  }),
)

router.post(
  '/assistant/messages',
  ...ownerOnly,
  validate(assistantMessageSchema),
  asyncHandler(async (req, res) => {
    const data = await assistantService.sendAssistantMessage(req.user.id, req.body.text)
    return ok(res, data)
  }),
)

export default router
