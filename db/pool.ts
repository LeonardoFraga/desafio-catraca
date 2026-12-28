import { randomBytes } from 'node:crypto'
import pg from 'pg'

export type Db = pg.Pool | pg.PoolClient

pg.types.setTypeParser(pg.types.builtins.INT8, Number)

export function createPool(databaseUrl: string): pg.Pool {
  const pool = new pg.Pool({ connectionString: databaseUrl })
  // Sem ouvinte, a queda de uma conexão em uso derruba o processo; a consulta em andamento já recebe o erro.
  pool.on('connect', (client) => client.on('error', () => {}))
  return pool
}

export function newId(prefix: 'evt' | 'tkt'): string {
  return `${prefix}_${randomBytes(8).toString('hex')}`
}

export async function withTransaction<T>(
  pool: pg.Pool,
  fn: (tx: pg.PoolClient) => Promise<T>,
): Promise<T> {
  const tx = await pool.connect()
  let broken = false
  try {
    await tx.query('BEGIN')
    const result = await fn(tx)
    await tx.query('COMMIT')
    return result
  } catch (error) {
    await tx.query('ROLLBACK').catch(() => {
      broken = true
    })
    throw error
  } finally {
    tx.release(broken)
  }
}
