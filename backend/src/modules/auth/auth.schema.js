import Joi from 'joi'
import { normalizePhone } from '../../utils/format.js'

const emailRule = Joi.string()
  .trim()
  .lowercase()
  .pattern(/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/)
  .required()
  .messages({
    'string.empty': 'Email wajib diisi',
    'any.required': 'Email wajib diisi',
    'string.pattern.base': 'Format email tidak valid',
  })

export const registerSchema = Joi.object({
  name: Joi.string().trim().min(2).max(120).required().messages({
    'string.empty': 'Nama wajib diisi',
    'string.min': 'Nama minimal 2 huruf',
    'any.required': 'Nama wajib diisi',
  }),
  email: emailRule,
  phone: Joi.string()
    .trim()
    .required()
    .custom((value, helpers) => {
      const normalized = normalizePhone(value)
      if (!normalized) return helpers.error('phone.invalid')
      return normalized
    })
    .messages({
      'string.empty': 'Nomor HP wajib diisi',
      'any.required': 'Nomor HP wajib diisi',
      'phone.invalid': 'Format nomor HP tidak valid. Contoh: 0812xxxxxxxx',
    }),
  password: Joi.string().min(8).max(128).required().messages({
    'string.empty': 'Kata sandi wajib diisi',
    'string.min': 'Minimal 8 karakter',
    'any.required': 'Kata sandi wajib diisi',
  }),
})

const phoneRule = Joi.string()
  .trim()
  .required()
  .custom((value, helpers) => {
    const normalized = normalizePhone(value)
    if (!normalized) return helpers.error('phone.invalid')
    return normalized
  })
  .messages({
    'string.empty': 'Nomor HP wajib diisi',
    'any.required': 'Nomor HP wajib diisi',
    'phone.invalid': 'Format nomor HP tidak valid. Contoh: 0812xxxxxxxx',
  })

export const updateProfileSchema = Joi.object({
  name: Joi.string().trim().min(2).max(120).required().messages({
    'string.empty': 'Nama wajib diisi',
    'string.min': 'Nama minimal 2 huruf',
    'any.required': 'Nama wajib diisi',
  }),
  phone: phoneRule,
})

export const changePasswordSchema = Joi.object({
  current_password: Joi.string().min(1).max(128).required().messages({
    'string.empty': 'Kata sandi saat ini wajib diisi',
    'any.required': 'Kata sandi saat ini wajib diisi',
  }),
  new_password: Joi.string().min(8).max(128).required().messages({
    'string.empty': 'Kata sandi baru wajib diisi',
    'string.min': 'Minimal 8 karakter',
    'any.required': 'Kata sandi baru wajib diisi',
  }),
})

export const loginSchema = Joi.object({
  email: emailRule,
  password: Joi.string().min(1).max(128).required().messages({
    'string.empty': 'Kata sandi wajib diisi',
    'any.required': 'Kata sandi wajib diisi',
  }),
})

export const verifyOtpSchema = Joi.object({
  email: emailRule,
  code: Joi.string()
    .trim()
    .pattern(/^\d{6}$/)
    .required()
    .messages({
      'string.empty': 'Kode OTP wajib diisi',
      'string.pattern.base': 'Kode terdiri dari 6 angka',
      'any.required': 'Kode OTP wajib diisi',
    }),
})

export const resendOtpSchema = Joi.object({
  email: emailRule,
  scope: Joi.string().valid('customer', 'staff').optional(),
})
