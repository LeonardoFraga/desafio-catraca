import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import type { FastifyInstance, LightMyRequestResponse } from 'fastify'
import type pg from 'pg'
import { createPool } from '../db/pool.ts'
import { buildApp } from '../src/app.ts'
import { type Config, loadConfig } from '../src/config.ts'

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

export interface TestApp {
  app: FastifyInstance
  db: pg.Pool
  url: string
  login(email: string, password: string): Promise<string>
  restart(): Promise<void>
  close(): Promise<void>
}

export async function startTestApp(overrides: Partial<Config> = {}): Promise<TestApp> {
  const database = await createTestDatabase()

  async function start() {
    const app = await buildApp({ ...config, ...overrides, databaseUrl: database.databaseUrl })
    const url = await app.listen({ host: '127.0.0.1', port: 0 })
    return { app, db: app.db, url }
  }

  const testApp: TestApp = {
    ...(await start()),
    async login(email, password) {
      const response = await testApp.app.inject({
        method: 'POST',
        url: '/entrar',
        payload: { email, password },
      })
      assert.equal(response.statusCode, 303, `login de ${email}`)
      return sessionCookie(response)
    },
    async restart() {
      await testApp.app.close()
      Object.assign(testApp, await start())
    },
    async close() {
      await testApp.app.close()
      await database.drop()
    },
  }
  return testApp
}

export function sessionCookie(response: LightMyRequestResponse): string {
  const cookie = response.cookies.find(({ name }) => name === 'catraca_session')
  assert.ok(cookie?.value, 'a resposta não abriu sessão')
  return `${cookie.name}=${cookie.value}`
}
