import { useEffect, useMemo, useRef } from 'react'
import { ENV } from '../../lib/constants'
import { reservationApi } from '../../lib/api'
import { usePolling, useAsync } from '../../lib/hooks'

const listeners = new Set()
let sharedSource = null

function attachTableListener(fn) {
  listeners.add(fn)
  if (
    !sharedSource &&
    !ENV.useMocks &&
    typeof window !== 'undefined' &&
    typeof EventSource !== 'undefined'
  ) {
    sharedSource = new EventSource(`${ENV.apiBase}/events/tables`)
    sharedSource.addEventListener('tables_updated', () => {
      listeners.forEach((cb) => cb())
    })
  }
  return () => {
    listeners.delete(fn)
    if (listeners.size === 0 && sharedSource) {
      sharedSource.close()
      sharedSource = null
    }
  }
}

/** Dengarkan event SSE real-time dari server saat status meja atau reservasi berubah. */
export function useTableEvents(onUpdate, enabled = true) {
  const ref = useRef(onUpdate)
  ref.current = onUpdate
  useEffect(() => {
    if (!enabled) return undefined
    return attachTableListener(() => ref.current?.())
  }, [enabled])
}

/** Daftar meja dari API (posisi, bentuk, kursi). */
export const useTables = () => useAsync(() => reservationApi.tables(), [])

/** Ketersediaan per tanggal+slot, real-time lewat SSE dengan fallback polling 15 detik. */
export function useAvailability(date, slot, enabled = true) {
  const q = useAsync(
    () => (enabled && date && slot ? reservationApi.availability(date, slot) : Promise.resolve(null)),
    [date, slot, enabled],
  )
  usePolling(() => q.refresh(), 15000, enabled && !!date && !!slot)
  useTableEvents(() => q.refresh(), enabled && !!date && !!slot)
  const map = useMemo(() => Object.fromEntries((q.data?.tables || []).map((t) => [t.id, t])), [q.data])
  return { ...q, map, full: q.data?.full ?? false }
}

/** Ringkasan semua slot pada satu tanggal: { slots:[{slot, free, total}] }. Dipakai untuk menandai slot penuh. */
export function useDaySlots(date) {
  const q = useAsync(() => reservationApi.availability(date), [date])
  usePolling(() => q.refresh(), 15000, !!date)
  useTableEvents(() => q.refresh(), !!date)
  const full = useMemo(() => (q.data?.slots || []).filter((s) => s.free === 0).map((s) => s.slot), [q.data])
  return { ...q, full, byId: Object.fromEntries((q.data?.slots || []).map((s) => [s.slot, s])) }
}
