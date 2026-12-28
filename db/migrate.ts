import { readdir, readFile } from 'node:fs/promises'
import type pg from 'pg'
import { withTransaction } from './pool.ts'

const directory = new URL('./migrations/', import.meta.url)

export async function migrate(db: pg.Pool): Promise<void> {
  await db.query(
    'CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())',
  )
  const { rows } = await db.query<{ name: string }>('SELECT name FROM schema_migrations')
  const applied = new Set(rows.map((row) => row.name))
  const files = (await readdir(directory)).filter((name) => name.endsWith('.sql')).sort()

  for (const name of files) {
    if (applied.has(name)) continue
    const sql = await readFile(new URL(name, directory), 'utf8')
    await withTransaction(db, async (tx) => {
      await tx.query(sql)
      await tx.query('INSERT INTO schema_migrations (name) VALUES ($1)', [name])
    })
  }
}
