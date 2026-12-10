import { HOLD_MINUTES, SLOTS, TZ, slotById } from '../config/constants.js'

const getWibParts = (d = new Date()) => {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(d)
  const o = Object.fromEntries(parts.map((p) => [p.type, p.value]))
  return { date: `${o.year}-${o.month}-${o.day}`, hour: Number(o.hour), minute: Number(o.minute) }
}

export function nowWIB(d = new Date()) {
  const p = getWibParts(d)
  return { ...p, minutes: p.hour * 60 + p.minute }
}

export const todayWIB = () => nowWIB().date

const toUTC = (s) => {
  const [y, m, d] = s.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d))
}

export const isValidDate = (s) =>
  /^\d{4}-\d{2}-\d{2}$/.test(s || '') && toUTC(s).toISOString().slice(0, 10) === s

export const addDays = (s, n) => {
  const d = toUTC(s)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

export const weekdayIndex = (s) => (toUTC(s).getUTCDay() + 6) % 7
export const startOfWeek = (s) => addDays(s, -weekdayIndex(s))
export const monthKey = (s) => s.slice(0, 7)

export const addMonths = (key, n) => {
  const [y, m] = key.split('-').map(Number)
  const d = new Date(Date.UTC(y, m - 1 + n, 1))
  return d.toISOString().slice(0, 7)
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des']
export const monthLabel = (key) => MONTHS[Number(key.slice(5, 7)) - 1]
export const formatDayMonth = (s) => {
  const d = toUTC(s)
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`
}
export const dayNumber = (s) => Number(s.slice(8, 10))

export const futureLimit = (days = 30) => addDays(todayWIB(), days)

export function currentSlotId(now = nowWIB()) {
  return SLOTS.find((s) => now.minutes >= s.start * 60 && now.minutes < s.end * 60)?.id || null
}

export function isSlotPast(date, slot, now = nowWIB()) {
  if (date < now.date) return true
  if (date > now.date) return false
  return now.minutes >= slot.start * 60
}

export function canMarkNoShow(reservation, now = nowWIB()) {
  if (reservation.status !== 'dikonfirmasi') return false
  const date = reservation.reservation_date || reservation.date
  const slotId = reservation.slot_id || reservation.slot
  if (date < now.date) return true
  if (date > now.date) return false
  const slot = slotById(slotId)
  if (!slot) return false
  return now.minutes >= slot.start * 60 + HOLD_MINUTES
}
