import { fileURLToPath } from 'node:url'
import { addDays, todayWIB } from '../utils/time.js'
import { pool } from './pool.js'
import { runMigrations } from './migrate.js'

export async function runSeedFinance(db = pool) {
  await runMigrations(db)
  const today = todayWIB()

  // Isi data contoh pemasukan & pengeluaran 30 hari terakhir agar Arus Kas & Asisten AI langsung bisa diuji
  for (let i = 29; i >= 0; i--) {
    const d = addDays(today, -i)
    const revenue = i === 0 ? 2600000 : 2200000 + ((i * 7919) % 9) * 100000
    const source = i % 5 === 0 ? 'Impor' : 'Manual'

    await db.query(
      `INSERT INTO daily_sales (sale_date, revenue, source)
       VALUES ($1, $2, $3)
       ON CONFLICT (sale_date) DO NOTHING`,
      [d, revenue, source],
    )
  }

  const countExp = await db.query('SELECT COUNT(*)::int AS total FROM expenses')
  if (countExp.rows[0].total === 0) {
    for (let i = 29; i >= 0; i--) {
      const d = addDays(today, -i)
      const add = (category, amount, note) =>
        db.query(
          `INSERT INTO expenses (expense_date, category, amount, note)
           VALUES ($1, $2, $3, $4)`,
          [d, category, amount, note],
        )

      if (i === 0) {
        await add('Bahan baku', 1200000, 'Biji kopi 5 kg + susu')
        await add('Peralatan & perawatan', 400000, 'Servis grinder')
      } else {
        await add('Bahan baku', 900000 + ((i * 3571) % 7) * 100000, 'Belanja harian')
        if (i % 7 === 0) await add('Gaji & upah', 1400000, 'Upah mingguan kru')
        if (i % 3 === 0) await add('Marketing & event', 250000 + (i % 4) * 50000, 'Promosi sosmed')
        if (i % 4 === 1) await add('Sewa & utilitas', 300000, 'Listrik & air')
      }
    }
  }

  console.log('[seed:finance] Data contoh pemasukan & pengeluaran 30 hari siap.')
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  runSeedFinance()
    .then(() => pool.end())
    .catch((err) => {
      console.error('[seed:finance] gagal:', err)
      process.exit(1)
    })
}
