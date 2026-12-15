// Semua stiker memakai aset resmi dari tim (assets/brand/*.svg). Dekoratif: aria-hidden.
import calendar from '../../assets/brand/element1.svg'
import cassette from '../../assets/brand/element2.svg'
import cup from '../../assets/brand/element3.svg'
import ticket from '../../assets/brand/element5.svg'
import dripper from '../../assets/brand/element6.svg'
import bell from '../../assets/brand/element7.svg'
import star from '../../assets/brand/element9.svg'
import { Magnet } from './motion'

const make = (src) =>
  function Sticker({ size = 120, rotate = 0, className = '' }) {
    return <Magnet src={src} width={size} rotate={rotate} className={className} />
  }

export const StickerCalendar = make(calendar)
export const StickerCassette = make(cassette)
export const StickerCup = make(cup)
export const StickerBooked = make(ticket)
export const StickerBell = make(bell)
export const StickerCloud = make(dripper)
export const StickerBadge = make(star)

/** Bintang kecil untuk menu dashboard. Warna redup = tidak aktif. */
export const StarIcon = ({ size = 22, color = '#75F237', className = '' }) => (
  <img
    src={star}
    alt=""
    aria-hidden="true"
    width={size}
    height={size}
    className={`star-ico ${color === '#A59B8E' ? 'is-off' : ''} ${className}`}
  />
)
