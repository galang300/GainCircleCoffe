import Joi from 'joi'
import { MAX_GUESTS, PURPOSES, SLOTS } from '../../config/constants.js'
import { isValidDate } from '../../utils/time.js'

const SLOT_IDS = SLOTS.map((s) => s.id)

export const availabilityQuerySchema = Joi.object({
  date: Joi.string()
    .required()
    .custom((val, helpers) => (isValidDate(val) ? val : helpers.error('date.invalid')))
    .messages({
      'any.required': 'Tanggal tidak valid.',
      'string.empty': 'Tanggal tidak valid.',
      'date.invalid': 'Tanggal tidak valid.',
    }),
  slot: Joi.string()
    .valid(...SLOT_IDS)
    .optional()
    .messages({
      'any.only': 'Slot tidak valid.',
    }),
})

export const createReservationSchema = Joi.object({
  date: Joi.string().required().messages({
    'any.required': 'Tanggal wajib diisi',
    'string.empty': 'Tanggal wajib diisi',
  }),
  slot: Joi.string().required().messages({
    'any.required': 'Slot wajib dipilih',
    'string.empty': 'Slot wajib dipilih',
  }),
  table_id: Joi.string().trim().required().messages({
    'any.required': 'Meja wajib dipilih',
    'string.empty': 'Meja wajib dipilih',
  }),
  guests: Joi.number().integer().min(1).max(MAX_GUESTS).required().messages({
    'any.required': 'Jumlah tamu wajib diisi',
    'number.base': `Jumlah tamu 1–${MAX_GUESTS}`,
    'number.integer': `Jumlah tamu 1–${MAX_GUESTS}`,
    'number.min': `Jumlah tamu 1–${MAX_GUESTS}`,
    'number.max': `Jumlah tamu 1–${MAX_GUESTS}`,
  }),
  purpose: Joi.string()
    .valid(...PURPOSES)
    .required()
    .messages({
      'any.required': 'Keperluan wajib dipilih',
      'any.only': 'Keperluan tidak valid',
    }),
  note: Joi.string().trim().max(200).allow('', null).optional().messages({
    'string.max': 'Catatan maks. 200 karakter',
  }),
})

export const myReservationsQuerySchema = Joi.object({
  status: Joi.string().valid('upcoming', 'history').default('upcoming'),
  page: Joi.number().integer().min(1).max(100000).default(1),
})

export const lookupQuerySchema = Joi.object({
  code: Joi.string().trim().required().messages({
    'any.required': 'Kode tiket wajib diisi',
    'string.empty': 'Kode tiket wajib diisi',
  }),
  phone4: Joi.string()
    .trim()
    .pattern(/^\d{4}$/)
    .required()
    .messages({
      'any.required': 'Isi 4 angka terakhir nomor WhatsApp',
      'string.empty': 'Isi 4 angka terakhir nomor WhatsApp',
      'string.pattern.base': 'Isi 4 angka terakhir nomor WhatsApp',
    }),
})

// Format kode tiket: GC-YYMM-NNNN (lihat createReservation di reservations.service.js)
export const reservationCodeParamsSchema = Joi.object({
  code: Joi.string()
    .trim()
    .uppercase()
    .pattern(/^GC-\d{4}-\d{4,}$/)
    .required()
    .messages({
      'string.pattern.base': 'Kode tiket tidak valid.',
      'any.required': 'Kode tiket wajib diisi.',
      'string.empty': 'Kode tiket wajib diisi.',
    }),
})
