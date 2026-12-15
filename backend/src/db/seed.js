import bcrypt from 'bcrypt'
import { fileURLToPath } from 'node:url'
import { TABLE_LAYOUT } from '../config/constants.js'
import { pool } from './pool.js'
import { runMigrations } from './migrate.js'

const SEED_USERS = [
  {
    name: 'Raka Pratama',
    email: 'raka@email.com',
    phone: '081200001234',
    password: 'password123',
    role: 'customer',
    isVerified: true,
  },
  {
    name: 'Sari Wulandari',
    email: 'staf@gaincircle.id',
    phone: '081200005678',
    password: 'staf12345',
    role: 'staff',
    isVerified: true,
  },
  {
    name: 'Bayu Anggoro',
    email: 'owner@gaincircle.id',
    phone: '081200009012',
    password: 'owner12345',
    role: 'owner',
    isVerified: true,
  },
]

export async function runSeed(db = pool) {
  await runMigrations(db)

  for (const t of TABLE_LAYOUT) {
    await db.query(
      `INSERT INTO tables (id, shape, x, y, w, h, seats, area, physical_status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'kosong')
       ON CONFLICT (id) DO UPDATE SET
         shape = EXCLUDED.shape,
         x = EXCLUDED.x,
         y = EXCLUDED.y,
         w = EXCLUDED.w,
         h = EXCLUDED.h,
         seats = EXCLUDED.seats,
         area = EXCLUDED.area`,
      [t.id, t.shape, t.x, t.y, t.w, t.h, t.seats, t.area],
    )
  }

  // Akun demo memakai kata sandi yang TERTULIS DI REPO PUBLIK. Di production, akun ini hanya dibuat bila
  // diminta eksplisit (SEED_DEMO_USERS=true), dan setelahnya wajib diganti: npm run user:set-password
  const isProd = (process.env.NODE_ENV || '') === 'production'
  const withUsers = !isProd || process.env.SEED_DEMO_USERS === 'true'
  if (!withUsers) {
    console.log('[seed] production: 10 meja siap. Akun demo dilewati (set SEED_DEMO_USERS=true bila memang diperlukan).')
    return
  }
  if (isProd) {
    console.warn('[seed] PERINGATAN: akun demo dibuat di production. Ganti kata sandinya sekarang: npm run user:set-password')
  }

  for (const u of SEED_USERS) {
    const hash = await bcrypt.hash(u.password, 10)
    await db.query(
      `INSERT INTO users (name, email, phone, password_hash, role, is_verified)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (email) DO NOTHING`,
      [u.name, u.email.toLowerCase(), u.phone, hash, u.role, u.isVerified],
    )
  }

  console.log('[seed] 10 meja dan akun awal (customer, staff, owner) siap.')
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  runSeed()
    .then(() => pool.end())
    .catch((err) => {
      console.error('[seed] gagal:', err)
      process.exit(1)
    })
}
