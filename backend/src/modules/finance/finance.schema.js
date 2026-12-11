import Joi from 'joi'
import { CATEGORIES } from '../../config/constants.js'
import { isValidDate, todayWIB } from '../../utils/time.js'

const pastOrTodayDate = Joi.string()
  .required()
  .custom((val, helpers) => {
    if (!isValidDate(val)) return helpers.error('date.invalid')
    if (val > todayWIB()) return helpers.error('date.future')
    return val
  })
  .messages({
    'any.required': 'Tanggal wajib diisi',
    'string.empty': 'Tanggal wajib diisi',
    'date.invalid': 'Format tanggal tidak valid',
    'date.future': 'Tanggal tidak boleh di masa depan',
  })

export const expensesQuerySchema = Joi.object({
  category: Joi.string()
    .valid(...CATEGORIES, '')
    .optional(),
  page: Joi.number().integer().min(1).default(1),
  page_size: Joi.number().integer().min(1).max(100).default(6),
})

export const expenseBodySchema = Joi.object({
  date: pastOrTodayDate,
  category: Joi.string()
    .valid(...CATEGORIES)
    .required()
    .messages({
      'any.required': 'Kategori wajib dipilih',
      'any.only': 'Kategori wajib dipilih',
    }),
  amount: Joi.number().positive().required().messages({
    'any.required': 'Nominal wajib diisi',
    'number.base': 'Nominal harus lebih dari 0',
    'number.positive': 'Nominal harus lebih dari 0',
  }),
  note: Joi.string().trim().max(120).allow('', null).optional().messages({
    'string.max': 'Catatan maks. 120 karakter',
  }),
})

export const salesQuerySchema = Joi.object({
  limit: Joi.number().integer().min(1).max(90).default(14),
})

export const salesBodySchema = Joi.object({
  date: pastOrTodayDate,
  revenue: Joi.number().positive().required().messages({
    'any.required': 'Nominal wajib diisi',
    'number.base': 'Nominal harus lebih dari 0',
    'number.positive': 'Nominal harus lebih dari 0',
  }),
})

export const expenseIdParamsSchema = Joi.object({
  id: Joi.number().integer().positive().required().messages({
    'number.base': 'ID catatan tidak valid.',
    'number.integer': 'ID catatan tidak valid.',
    'number.positive': 'ID catatan tidak valid.',
    'any.required': 'ID catatan wajib diisi.',
  }),
})
