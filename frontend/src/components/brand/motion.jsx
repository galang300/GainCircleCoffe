/* Lapisan gerak & hiasan Beranda. Hanya tampilan: tidak ada data atau alur yang diubah. */
import { useEffect, useRef, useState } from 'react'

const still = () => !window.matchMedia || window.matchMedia('(prefers-reduced-motion: reduce)').matches

/** Animasi muncul untuk isi tiap section Beranda tanpa pernah menyembunyikan konten. */
export function useHomeMotion() {
  useEffect(() => {
    const root = document.documentElement
    root.dataset.beranda = ''
    let io
    const items = [...document.querySelectorAll('#utama section > .container-page > *')]
    if (!still() && window.IntersectionObserver) {
      const h = window.innerHeight || 800
      io = new IntersectionObserver(
        (entries) =>
          entries
            .filter((e) => e.isIntersecting)
            .forEach((e, i) => {
              io.unobserve(e.target)
              e.target.animate?.(
                [
                  { opacity: 0.45, translate: '0 18px' },
                  { opacity: 1, translate: '0 0' },
                ],
                { duration: 420, delay: Math.min(i, 2) * 70, easing: 'cubic-bezier(.22, 1, .36, 1)' },
              )
            }),
        { threshold: 0, rootMargin: '80px 0px' },
      )
      items.forEach((el) => {
        if (el.getBoundingClientRect().top > h + 40) io.observe(el)
      })
    }
    return () => {
      io?.disconnect()
      delete root.dataset.beranda
    }
  }, [])
}

/** Stiker yang mengapung dan bergeser saat mouse mendekat. */
export function Magnet({ src, width, rotate = 0, className = '' }) {
  const ref = useRef(null)
  useEffect(() => {
    if (still()) return undefined
    const move = (e) => {
      const el = ref.current
      const r = el.getBoundingClientRect()
      const dx = e.clientX - r.x - r.width / 2
      const dy = e.clientY - r.y - r.height / 2
      const f = Math.max(0, 1 - Math.hypot(dx, dy) / 220)
      el.style.translate = `${dx * f * 0.22}px ${dy * f * 0.22}px`
      el.style.rotate = `${rotate + Math.sign(dx) * f * 12}deg`
    }
    window.addEventListener('pointermove', move, { passive: true })
    return () => window.removeEventListener('pointermove', move)
  }, [rotate])
  return (
    <div
      ref={ref}
      aria-hidden="true"
      className={`magnet ${className}`}
      style={{ width, rotate: `${rotate}deg` }}
    >
      <img src={src} alt="" className="floaty block w-full" />
    </div>
  )
}

export const Arrow = () => (
  <svg aria-hidden="true" viewBox="0 0 12 12" className="arrow">
    <path d="M2 10 10 2M3 2h7v7" />
  </svg>
)

const WIB = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Jakarta',
  hour: '2-digit',
  hourCycle: 'h23',
})

/** Status buka/tutup menurut jam operasional 07.00 – 00.00 WIB. */
export function LiveStatus() {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 30000)
    return () => clearInterval(t)
  }, [])
  const open = Number(WIB.format(now)) >= 7
  return (
    <div className="mb-5 flex w-fit items-center gap-3 border-2 border-ink px-4 py-2.5">
      <span aria-hidden="true" className={`live-dot ${open ? 'is-open' : ''}`} />
      <p className="font-extrabold leading-snug">
        {open ? 'Buka sekarang, sampai tengah malam' : 'Sedang tutup, buka lagi pukul 07.00'}
      </p>
    </div>
  )
}
