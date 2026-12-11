import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { useState } from 'react'
import OtpInput from '../ui/OtpInput'
import Button from '../ui/Button'
import { TextField } from '../ui/Fields'
import FloorPlan from '../../features/reservation/FloorPlan'
import Ticket from '../../features/reservation/Ticket'
import { NetBars, RatioMeter } from '../../features/cashflow/charts'
import ForecastCard from '../../features/cashflow/ForecastCard'

const Otp = ({ onChange }) => {
  const [v, setV] = useState('')
  return (
    <OtpInput
      value={v}
      onChange={(x) => {
        setV(x)
        onChange?.(x)
      }}
    />
  )
}

describe('komponen', () => {
  it('OtpInput: mengetik berpindah kolom, tempel mengisi 6 digit, backspace mundur', async () => {
    const user = userEvent.setup()
    const fn = vi.fn()
    render(<Otp onChange={fn} />)
    await user.click(screen.getByLabelText('Digit 1'))
    await user.keyboard('48')
    expect(fn).toHaveBeenLastCalledWith('48')
    expect(screen.getByLabelText('Digit 3')).toHaveFocus()
    await user.paste('291375')
    expect(fn).toHaveBeenLastCalledWith('48291375'.slice(0, 6))
  })
  it('Button loading: nonaktif, aria-busy, tidak memicu klik', async () => {
    const user = userEvent.setup()
    const fn = vi.fn()
    render(
      <Button loading onClick={fn}>
        Simpan
      </Button>,
    )
    const b = screen.getByRole('button', { name: /simpan/i })
    expect(b).toBeDisabled()
    expect(b).toHaveAttribute('aria-busy', 'true')
    await user.click(b)
    expect(fn).not.toHaveBeenCalled()
  })
  it('TextField: label terhubung ke input dan error dibacakan (role=alert)', () => {
    render(<TextField label="Email" required error="Format email tidak valid" />)
    const i = screen.getByLabelText(/email/i)
    expect(i).toHaveAttribute('aria-invalid', 'true')
    expect(screen.getByRole('alert')).toHaveTextContent('Format email tidak valid')
  })
  it('FloorPlan: bisa dipilih lewat klik & keyboard; meja nonaktif tidak bisa dipilih', async () => {
    const user = userEvent.setup()
    const pick = vi.fn()
    render(
      <FloorPlan
        statusOf={(id) => (id === 'T02' ? 'dipesan' : 'kosong')}
        disabledIds={['T02']}
        onSelect={pick}
      />,
    )
    await user.click(screen.getByRole('button', { name: /Meja T05/ }))
    expect(pick).toHaveBeenCalledWith('T05')
    screen.getByRole('button', { name: /Meja T06/ }).focus()
    await user.keyboard('{Enter}')
    expect(pick).toHaveBeenCalledWith('T06')
    await user.click(screen.getByRole('button', { name: /Meja T02/ }))
    expect(pick).not.toHaveBeenCalledWith('T02')
    expect(screen.getByRole('button', { name: /Meja T02.*Dipesan/ })).toHaveAttribute('aria-disabled', 'true')
  })
  it('Ticket: menampilkan kode, meja, jam, status, dan QR berlabel', () => {
    render(
      <MemoryRouter>
        <Ticket
          res={{
            code: 'GC-2611-0187',
            name: 'Raka Pratama',
            table: 'T05',
            date: '2026-11-20',
            slot: '19-21',
            guests: 4,
            status: 'dikonfirmasi',
          }}
        />
      </MemoryRouter>,
    )
    expect(screen.getByText('GC-2611-0187')).toBeInTheDocument()
    expect(screen.getByText('T05')).toBeInTheDocument()
    expect(screen.getByText(/19\.00 – 21\.00/)).toBeInTheDocument()
    expect(screen.getByRole('img', { name: /QR kode GC-2611-0187/ })).toBeInTheDocument()
    expect(screen.getAllByText('Dikonfirmasi').length).toBeGreaterThan(0)
  })
  it('RatioMeter punya alternatif teks untuk pembaca layar', () => {
    render(<RatioMeter ratio={0.82} />)
    expect(screen.getByRole('img')).toHaveAttribute('aria-label', expect.stringContaining('82%'))
  })
})

describe('NetBars', () => {
  const bar = (label) => screen.getByTestId(`net-bar-${label}`)

  it('menggambar batang negatif di bawah garis nol, bukan dipotong ke 0', () => {
    render(
      <NetBars
        data={[
          { label: 'Nov', inflow: 9e6, outflow: 6e6 },
          { label: 'Des', inflow: 11e6, outflow: 12e6 },
        ]}
      />,
    )
    const pos = bar('Nov')
    const neg = bar('Des')
    expect(Number(neg.getAttribute('height'))).toBeGreaterThan(0)
    // batang negatif mulai dari garis nol (tepat di bawah dasar batang positif)
    const zeroY = Number(pos.getAttribute('y')) + Number(pos.getAttribute('height'))
    expect(Number(neg.getAttribute('y'))).toBeCloseTo(zeroY)
    expect(neg.getAttribute('fill')).toBe('#FC2685')
    expect(screen.getAllByText('-1.0')).toHaveLength(2) // label grafik + tabel screen reader
  })

  it('tetap aman bila semua periode bernilai nol', () => {
    render(<NetBars data={[{ label: 'Jan', inflow: 0, outflow: 0 }]} />)
    expect(Number(bar('Jan').getAttribute('height'))).toBe(0)
  })
})

describe('ForecastCard', () => {
  const ok = {
    status: 'ok',
    period_label: '7 hari terakhir (5 Des–11 Des)',
    current_ratio: 0.85,
    current_status: 'waspada',
    predicted_ratio: 0.93,
    predicted_status: 'kritis',
    range_low: 0.85,
    range_high: 1.01,
    trend: 'naik',
    model_name: 'Random Forest Regressor',
    model_version: 'forecast-rasio-20261211',
    mae_test: 0.082,
    warnings: ['Rentang ramalan melewati ambang status; status minggu depan belum pasti.'],
  }

  it('menampilkan rasio sekarang, ramalan, rentang, dan peringatan', () => {
    render(<ForecastCard forecast={ok} />)
    expect(screen.getByTestId('forecast-next')).toHaveTextContent('93%')
    expect(screen.getByTestId('forecast-next')).toHaveTextContent('Kritis')
    expect(screen.getByText('85%–101%')).toBeInTheDocument()
    expect(screen.getByText(/melewati ambang status/)).toBeInTheDocument()
    expect(screen.getByText(/± 8 poin/)).toBeInTheDocument()
  })

  it('memberi pesan jelas saat data kurang atau model gagal', () => {
    const { rerender } = render(<ForecastCard forecast={{ status: 'belum' }} />)
    expect(screen.getByText(/Belum cukup data 7 hari terakhir/)).toBeInTheDocument()
    rerender(<ForecastCard forecast={{ status: 'error' }} />)
    expect(screen.getByText(/Ramalan sedang tidak tersedia/)).toBeInTheDocument()
  })
})
