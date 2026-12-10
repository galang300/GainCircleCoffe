export const TZ = 'Asia/Jakarta'
export const HOLD_MINUTES = 15
export const MAX_GUESTS = 8
export const MAX_BOOKING_DAYS_AHEAD = 30
export const SALES_MAX_BYTES = 2 * 1024 * 1024

export const SLOTS = [
  [7, 9],
  [9, 11],
  [11, 13],
  [13, 15],
  [15, 17],
  [17, 19],
  [19, 21],
  [21, 23],
  [23, 24],
].map(([start, end]) => {
  const pad = (n) => String(n % 24).padStart(2, '0')
  return {
    id: `${pad(start)}-${pad(end)}`,
    start,
    end,
    label: `${pad(start)}.00–${pad(end)}.00`,
    range: `${pad(start)}.00 – ${pad(end)}.00`,
    short: `${pad(start)}.00`,
  }
})

export const slotById = (id) => SLOTS.find((s) => s.id === id)
export const slotIndex = (id) => SLOTS.findIndex((s) => s.id === id)

export const TABLE_LAYOUT = [
  ['T01', 80, 150, 'c', 44, 44, 2, 'Sisi kiri'],
  ['T02', 80, 250, 'c', 44, 44, 2, 'Sisi kiri'],
  ['T03', 80, 350, 'c', 44, 44, 2, 'Sisi kiri'],
  ['T04', 230, 160, 'r', 96, 64, 4, 'Area tengah'],
  ['T05', 230, 290, 'r', 96, 64, 4, 'Area tengah'],
  ['T06', 390, 160, 'r', 96, 64, 4, 'Area tengah'],
  ['T07', 390, 290, 'r', 96, 64, 4, 'Area tengah'],
  ['T08', 545, 150, 'c', 44, 44, 2, 'Sisi kanan'],
  ['T09', 545, 250, 'c', 44, 44, 2, 'Sisi kanan'],
  ['T10', 500, 360, 'r', 190, 48, 8, 'Meja komunal'],
].map(([id, x, y, shape, w, h, seats, area]) => ({ id, x, y, shape, w, h, seats, area }))

export const PURPOSES = ['Nongkrong', 'Komunitas', 'Ulang tahun', 'Meeting / kerja']

export const CATEGORIES = [
  'Bahan baku',
  'Gaji & upah',
  'Sewa & utilitas',
  'Marketing & event',
  'Peralatan & perawatan',
  'Lainnya',
]

export const THRESHOLDS = { sehat: 0.7, kritis: 0.9 }

export const ROLES = { customer: 'customer', staff: 'staff', owner: 'owner' }

export const RES_STATUSES = ['dikonfirmasi', 'check_in', 'selesai', 'no_show', 'dibatalkan']
export const BLOCKING_STATUSES = ['dikonfirmasi', 'check_in', 'selesai']
export const TABLE_PHYSICAL_STATUSES = ['kosong', 'dipesan', 'terisi', 'perlu_disiapkan']
