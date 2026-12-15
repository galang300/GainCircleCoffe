import { useEffect, useState } from 'react'
import { useAuth } from '../../app/AuthContext'
import { reservationApi } from '../../lib/api'

// Terbaru dipesan lebih dulu. Memakai created_at dari server; bila tidak ada (server lama), cadangannya nomor
// urut di ujung kode (GC-YYMM-NNNN) yang naik terus.
const seq = (r) => Number(r.code.split('-').pop()) || 0
const newer = (a, b) => {
  const ta = Date.parse(a.created_at)
  const tb = Date.parse(b.created_at)
  return Number.isNaN(ta) || Number.isNaN(tb) ? seq(b) - seq(a) : tb - ta
}

/** Tiket aktif milik pelanggan yang sedang masuk, terbaru dipesan lebih dulu. Tamu: daftar kosong. */
export function useMyTickets() {
  const { isCustomer } = useAuth()
  const [items, setItems] = useState([])
  useEffect(() => {
    if (!isCustomer) return setItems([])
    let live = true
    const load = async () => {
      const first = await reservationApi.mine({ status: 'upcoming', page: 1 })
      let all = first.items
      for (let page = 2; page <= Math.min(first.total_pages, 5); page++)
        all = all.concat((await reservationApi.mine({ status: 'upcoming', page })).items)
      if (live) setItems([...all].sort(newer))
    }
    load().catch(() => {}) // hiasan/pintasan: bila gagal, halaman tetap tampil seperti biasa
    return () => {
      live = false
    }
  }, [isCustomer])
  return items
}
