import Joi from 'joi'
import { CATEGORIES } from '../../config/constants.js'

export const cashflowQuerySchema = Joi.object({
  period: Joi.string().valid('month', 'week').default('month'),
  category: Joi.string()
    .valid(...CATEGORIES)
    .allow('')
    .optional(),
})

export const assistantMessageSchema = Joi.object({
  text: Joi.string().trim().min(1).max(300).required().messages({
    'string.empty': 'Pertanyaan tidak boleh kosong.',
    'string.max': 'Pertanyaan maksimal 300 karakter.',
    'any.required': 'Pertanyaan tidak boleh kosong.',
  }),
})
