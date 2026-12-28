import { randomBytes } from 'node:crypto'
import { createPool } from '../db/pool.ts'
import { loadConfig } from '../src/config.ts'

const config = loadConfig(process.env)

async function onServer(sql: string): Promise<void> {
  const server = createPool(config.databaseUrl)
  await server.query(sql)
  await server.end()
}

export interface TestDatabase {
  databaseUrl: string
  drop(): Promise<void>
}

export async function createTestDatabase(): Promise<TestDatabase> {
  const name = `test_${randomBytes(8).toString('hex')}`
  await onServer(`CREATE DATABASE ${name}`)
  const url = new URL(config.databaseUrl)
  url.pathname = name
  return {
    databaseUrl: url.href,
    drop: () => onServer(`DROP DATABASE ${name} WITH (FORCE)`),
  }
}
