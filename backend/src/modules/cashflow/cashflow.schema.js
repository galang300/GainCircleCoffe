import Joi from 'joi'
import { CATEGORIES } from '../../config/constants.js'

export const cashflowQuerySchema = Joi.object({
  period: Joi.string().valid('month', 'week').default('month'),
  category: Joi.string()
    .valid(...CATEGORIES, '')
    .default(''),
})
