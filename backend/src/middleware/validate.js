import { AppError } from '../utils/errors.js'

export const validate = (schema, source = 'body') => (req, _res, next) => {
  const { error, value } = schema.validate(req[source], {
    abortEarly: false,
    stripUnknown: true,
    convert: true,
  })

  if (error) {
    const fields = {}
    for (const detail of error.details) {
      const key = detail.path.join('.') || 'root'
      if (!fields[key]) {
        fields[key] = detail.message.replace(/^"[^"]+"\s*/, '')
      }
    }
    return next(new AppError(422, 'VALIDATION', 'Ada isian yang perlu diperbaiki.', { fields }))
  }

  req[source] = value
  return next()
}
