import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import type pg from 'pg'
import { migrate } from '../db/migrate.ts'
import { createPool, newId, withTransaction } from '../db/pool.ts'
import { seed } from '../db/seed.ts'
import { verifyPassword } from '../src/auth/password.ts'
import { createTestDatabase, type TestDatabase } from './helpers.ts'

let database: TestDatabase
let db: pg.Pool

before(async () => {
  database = await createTestDatabase()
  db = createPool(database.databaseUrl)
  await migrate(db)
  await seed(db)
})

after(async () => {
  await db.end()
  await database.drop()
})

async function insertEvent(values: { capacity?: number; priceCents?: number; status?: string } = {}) {
  const id = newId('evt')
  await db.query(
    `INSERT INTO events (id, organizer_id, name, venue, starts_at, capacity, price_cents, status)
     SELECT $1, min(id), 'E', 'L', now(), $2, $3, $4 FROM users WHERE role = 'organizer'`,
    [id, values.capacity ?? 5, values.priceCents ?? 100, values.status ?? 'draft'],
  )
  return id
}

function insertTicket(eventId: string, code: string, status: string) {
  return db.query(
    `INSERT INTO tickets (id, code, event_id, buyer_email, price_cents, status)
     VALUES ($1, $2, $3, 'x@example.com', 100, $4)`,
    [newId('tkt'), code, eventId, status],
  )
}

test('F01-AC3: migrar e semear de novo não duplica contas e restaura as credenciais', async () => {
  await db.query(
    "UPDATE users SET password_hash = 'x:y', role = 'participant', name = 'Z' WHERE email = 'org.a@catraca.test'",
  )
  await migrate(db)
  await seed(db)

  const { rows } = await db.query('SELECT name, email, role, password_hash FROM users ORDER BY email')
  assert.deepEqual(
    rows.map(({ name, email, role }) => [name, email, role]),
    [
      ['Organizador A', 'org.a@catraca.test', 'organizer'],
      ['Organizador B', 'org.b@catraca.test', 'organizer'],
      ['Participante', 'participante@catraca.test', 'participant'],
    ],
  )
  assert.equal(await verifyPassword('organizador-a', rows[0].password_hash), true)
  assert.equal(await verifyPassword('organizador-b', rows[0].password_hash), false)
})

test('contagem e soma chegam como número', async () => {
  const { rows } = await db.query('SELECT count(*) AS total, sum(id) AS soma FROM users')
  assert.equal(typeof rows[0].total, 'number')
  assert.equal(typeof rows[0].soma, 'number')
})

test('o ingresso aceita só os cinco status e um código único', async () => {
  const eventId = await insertEvent()
  const statuses = ['pending', 'confirmed', 'declined', 'cancelled', 'refunded']
  for (const [index, status] of statuses.entries()) {
    await insertTicket(eventId, `STATUS0${index}`, status)
  }
  await assert.rejects(insertTicket(eventId, 'STATUS99', 'outro'), { code: '23514' })
  await assert.rejects(insertTicket(eventId, 'minuscul', 'pending'), { code: '23514' })
  await assert.rejects(insertTicket(eventId, 'STATUS00', 'pending'), { code: '23505' })
})

test('o evento rejeita situação, lotação e preço fora da regra', async () => {
  await assert.rejects(insertEvent({ status: 'outro' }), { code: '23514' })
  await assert.rejects(insertEvent({ capacity: 0 }), { code: '23514' })
  await assert.rejects(insertEvent({ priceCents: 0 }), { code: '23514' })
})

test('uma transação que falha não deixa efeito', async () => {
  await assert.rejects(
    withTransaction(db, async (tx) => {
      await tx.query("UPDATE users SET name = 'desfeito'")
      throw new Error('falha')
    }),
    /falha/,
  )
  const { rows } = await db.query("SELECT count(*) AS total FROM users WHERE name = 'desfeito'")
  assert.equal(rows[0].total, 0)
})

test('uma conexão perdida no meio da transação só falha aquela transação', async () => {
  await assert.rejects(
    withTransaction(db, (tx) => tx.query('SELECT pg_terminate_backend(pg_backend_pid())')),
  )
  const { rows } = await db.query('SELECT 1 AS um')
  assert.equal(rows[0].um, 1)
})
