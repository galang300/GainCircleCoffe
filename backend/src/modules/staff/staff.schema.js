import Joi from 'joi'
import { RES_STATUSES, TABLE_PHYSICAL_STATUSES } from '../../config/constants.js'
import { isValidDate } from '../../utils/time.js'

export const staffReservationsQuerySchema = Joi.object({
  date: Joi.string()
    .optional()
    .custom((val, helpers) => (isValidDate(val) ? val : helpers.error('date.invalid')))
    .messages({ 'date.invalid': 'Tanggal tidak valid.' }),
  status: Joi.string()
    .valid(...RES_STATUSES, '')
    .optional(),
  q: Joi.string().trim().max(100).allow('').optional(),
  page: Joi.number().integer().min(1).max(100000).default(1),
  page_size: Joi.number().integer().min(1).max(100).default(9),
})

export const patchReservationSchema = Joi.object({
  action: Joi.string().valid('check_in', 'no_show', 'cancel').required().messages({
    'any.only': 'Aksi tidak dikenal.',
    'any.required': 'Aksi wajib diisi.',
  }),
  reason: Joi.string().trim().max(180).allow('', null).optional(),
})

export const patchTableStatusSchema = Joi.object({
  status: Joi.string()
    .valid(...TABLE_PHYSICAL_STATUSES)
    .required()
    .messages({
      'any.only': 'Status tidak valid.',
      'any.required': 'Status wajib diisi.',
    }),
})

export const tableIdParamsSchema = Joi.object({
  id: Joi.string()
    .trim()
    .uppercase()
    .pattern(/^T\d{2}$/)
    .required()
    .messages({
      'string.pattern.base': 'ID meja tidak valid.',
      'any.required': 'ID meja wajib diisi.',
    }),
})
