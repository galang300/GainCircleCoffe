import pg from 'pg'
import { env } from '../config/env.js'

const { Pool, types } = pg

// Kembalikan DATE (OID 1082) dan BIGINT (OID 20) dengan tipe yang aman di JavaScript
types.setTypeParser(1082, (val) => val)
types.setTypeParser(20, (val) => Number(val))

const limits = {
  max: Number(process.env.PG_POOL_MAX) || 10,
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 10_000,
  statement_timeout: 15_000, // query yang menggantung tidak boleh menahan koneksi selamanya
}

const poolConfig = env.databaseUrl
  ? { connectionString: env.databaseUrl, ...limits }
  : {
      ...limits,
      host: env.pg.host,
      port: env.pg.port,
      database: env.pg.database,
      user: env.pg.user,
      password: env.pg.password,
    }

export const pool = new Pool(poolConfig)

export const query = (text, params) => pool.query(text, params)

export async function withTransaction(fn) {
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const result = await fn(client)
    await client.query('COMMIT')
    return result
  } catch (err) {
    await client.query('ROLLBACK')
    throw err
  } finally {
    client.release()
  }
}
