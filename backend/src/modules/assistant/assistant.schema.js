import Joi from 'joi'

export const assistantMessageSchema = Joi.object({
  text: Joi.string().trim().min(1).max(300).required().messages({
    'any.required': 'Pertanyaan tidak boleh kosong.',
    'string.empty': 'Pertanyaan tidak boleh kosong.',
    'string.min': 'Pertanyaan tidak boleh kosong.',
    'string.max': 'Pertanyaan maksimal 300 karakter.',
  }),
})
