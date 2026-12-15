// Ganti kata sandi satu akun langsung di database (mis. akun seed publik di Neon/Railway).
// Pakai:  npm run user:set-password -- owner@gaincircle.id
// Kata sandi dibaca dari variabel NEW_PASSWORD atau ditanyakan di terminal (tidak ikut tersimpan di riwayat shell).
import bcrypt from 'bcrypt'
import readline from 'node:readline'
import { fileURLToPath } from 'node:url'
import { pool } from './pool.js'

function ask(question) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout })
  return new Promise((resolve) => rl.question(question, (a) => { rl.close(); resolve(a) }))
}

export async function setPassword(email, password, db = pool) {
  if (!email || !/^[^\s@]+@[^\s@]+$/.test(email)) throw new Error('Email tidak valid')
  if (!password || password.length < 12) throw new Error('Kata sandi minimal 12 karakter')
  const hash = await bcrypt.hash(password, 10)
  const res = await db.query(
    'UPDATE users SET password_hash = $2, updated_at = NOW() WHERE email = $1',
    [email.trim().toLowerCase(), hash],
  )
  if (res.rowCount === 0) throw new Error('Akun tidak ditemukan')
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const email = process.argv[2]
  try {
    const password = process.env.NEW_PASSWORD || (await ask('Kata sandi baru (min. 12 karakter): '))
    await setPassword(email, password)
    console.log(`[set-password] kata sandi ${email} diperbarui.`)
    await pool.end()
  } catch (err) {
    console.error('[set-password] gagal:', err.message)
    process.exit(1)
  }
}
