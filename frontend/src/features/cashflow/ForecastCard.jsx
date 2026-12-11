import { CashStatus } from '../../components/ui/Pill'
import { percent } from '../../lib/format'

const TREND = { naik: 'naik ↑', turun: 'turun ↓', stabil: 'stabil →' }

/** Ramalan rasio pengeluaran/omzet minggu depan dari model regresi (GET /cashflow/forecast). */
export default function ForecastCard({ forecast: f }) {
  if (!f || f.status === 'error') {
    return (
      <p className="text-sm text-muted">
        Ramalan sedang tidak tersedia. Status kas di atas tetap bisa dipakai.
      </p>
    )
  }
  if (f.status === 'belum') {
    return (
      <p className="text-sm text-muted">
        Belum cukup data 7 hari terakhir. Catat omzet dan pengeluaran beberapa hari agar ramalan bisa
        dihitung.
      </p>
    )
  }
  return (
    <div>
      <div className="grid gap-4 sm:grid-cols-3">
        <div className="border-2 border-ink bg-white p-4">
          <p className="label-caps text-[10px] text-muted">Rasio {f.period_label}</p>
          <p className="mt-2 font-display text-4xl">{percent(f.current_ratio)}</p>
          <div className="mt-2">
            <CashStatus status={f.current_status} />
          </div>
        </div>
        <div className="border-2 border-ink bg-white p-4" data-testid="forecast-next">
          <p className="label-caps text-[10px] text-muted">Ramalan 7 hari ke depan</p>
          <p className="mt-2 font-display text-4xl">{percent(f.predicted_ratio)}</p>
          <div className="mt-2 flex items-center gap-2">
            <CashStatus status={f.predicted_status} />
            <span className="text-xs font-bold">{TREND[f.trend] ?? f.trend}</span>
          </div>
        </div>
        <div className="border-2 border-ink bg-white p-4">
          <p className="label-caps text-[10px] text-muted">Rentang ramalan</p>
          <p className="mt-2 font-display text-4xl">
            {percent(f.range_low)}–{percent(f.range_high)}
          </p>
          <p className="mt-2 text-xs text-muted">
            ± {Math.round(f.mae_test * 100)} poin (galat rata-rata di data uji)
          </p>
        </div>
      </div>
      {f.warnings?.length > 0 && (
        <ul className="mt-4 list-disc space-y-1 pl-5 text-xs">
          {f.warnings.map((w) => (
            <li key={w}>{w}</li>
          ))}
        </ul>
      )}
      <p className="mt-4 text-xs text-muted">
        Model {f.model_name} ({f.model_version}), dilatih dengan data simulasi. Ini ramalan, bukan kepastian;
        status ramalan memakai ambang 70%/90% yang disetujui owner.
      </p>
    </div>
  )
}
