import assert from 'node:assert/strict'
import { after, before, mock, test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import type pg from 'pg'
import { createPool, withTransaction } from '../db/pool.ts'
import { countOccupiedSeats, createEvent } from '../src/events/events.ts'
import { parseCard } from '../src/gateway/card.ts'
import { purchaseTicket } from '../src/purchases/purchase.ts'
import { startTestApp, type TestApp } from './helpers.ts'

const HOUR_MS = 3_600_000

let t: TestApp
let observer: pg.Pool
let organizerId: number

before(async () => {
  t = await startTestApp()
  observer = createPool(t.app.config.databaseUrl)
  const { rows } = await t.db.query("SELECT id FROM users WHERE email = 'org.a@catraca.test'")
  organizerId = rows[0].id
})

after(async () => {
  await observer.end()
  await t.close()
})

async function newEvent(capacity = 1) {
  const id = await createEvent(t.db, organizerId, {
    name: 'Jazz no Porão',
    startsAt: new Date('2035-06-11T00:00:00Z'),
    venue: 'Bar do Zé',
    capacity,
    priceCents: 10000,
  })
  await t.db.query("UPDATE events SET status = 'published' WHERE id = $1", [id])
  return id
}

async function buy(
  ending: string,
  { eventId, delayMs, slowMs }: { eventId?: string; delayMs?: number; slowMs?: number } = {},
) {
  const charge = parseCard(`400000000000${ending}`)
  assert.ok(charge)
  const config = { ...t.app.config }
  if (delayMs) config.gatewayFastMs = config.gatewaySlowMs = [delayMs, delayMs]
  if (slowMs) config.gatewaySlowMs = [slowMs, slowMs]
  const result = await purchaseTicket(
    { db: t.db, config },
    {
      eventId: eventId ?? (await newEvent()),
      buyerId: null,
      buyerEmail: 'x@example.com',
      charge,
    },
  )
  assert.ok(result.outcome === 'created')
  return result.ticketId
}

async function read(ticketId: string) {
  const { rows } = await observer.query(
    `SELECT status, event_id AS "eventId", respond_at AS "respondAt", delivered_at AS "deliveredAt",
       delivered_at >= respond_at AS "onTime", respond_at <= clock_timestamp() AS due
     FROM tickets JOIN gateway_charges ON ticket_id = id WHERE id = $1`,
    [ticketId],
  )
  return rows[0]
}

async function makeDue(...ticketIds: string[]) {
  await observer.query(
    'UPDATE gateway_charges SET respond_at = clock_timestamp() WHERE ticket_id = ANY($1)',
    [ticketIds],
  )
}

async function until(condition: () => Promise<boolean> | boolean, what: string) {
  const deadline = performance.now() + 30_000
  while (!(await condition())) {
    if (performance.now() > deadline) assert.fail(`não aconteceu a tempo: ${what}`)
    await sleep(20)
  }
}

async function delivered(ticketId: string) {
  await until(async () => (await read(ticketId)).deliveredAt !== null, `entrega de ${ticketId}`)
  return read(ticketId)
}

test('F03-AC2, AC3, AC4 e AC11: cada final chega ao seu status, e o lento não atrasa o rápido', async () => {
  const slow = [await buy('0003', { slowMs: HOUR_MS }), await buy('0004', { slowMs: HOUR_MS })]
  const fast = [await buy('0001'), await buy('0002'), await buy('1234')] as const

  const results = await Promise.all(fast.map(delivered))
  assert.deepEqual(results.map(({ status }) => status), ['confirmed', 'declined', 'declined'])
  assert.deepEqual(
    await Promise.all(results.map(({ eventId }) => countOccupiedSeats(t.db, eventId))),
    [1, 0, 0],
  )

  for (const { status, deliveredAt } of await Promise.all(slow.map(read))) {
    assert.deepEqual([status, deliveredAt], ['pending', null])
  }
  await makeDue(...slow)
  const late = await Promise.all(slow.map(delivered))
  assert.deepEqual(late.map(({ status }) => status), ['confirmed', 'declined'])
  assert.deepEqual(
    await Promise.all(late.map(({ eventId }) => countOccupiedSeats(t.db, eventId))),
    [1, 0],
  )
  for (const { onTime } of [...results, ...late]) assert.equal(onTime, true)
})

test('F03-AC4: o ingresso lento segue pendente e ocupando a vaga até a resposta', async () => {
  const ticketId = await buy('0004', { delayMs: HOUR_MS })
  await delivered(await buy('0001'))
  const { status, eventId } = await read(ticketId)
  assert.equal(status, 'pending')
  assert.equal(await countOccupiedSeats(t.db, eventId), 1)
  await makeDue(ticketId)
  assert.equal((await delivered(ticketId)).status, 'declined')
  assert.equal(await countOccupiedSeats(t.db, eventId), 0)
})

test('F03-AC12: o prazo sobrevive ao reinício, vencido ou não com o produto parado', async () => {
  const declined = await buy('0004', { delayMs: HOUR_MS })
  const approved = await buy('0003', { delayMs: HOUR_MS })

  await t.app.close()
  await makeDue(declined)
  const [overdue, waiting] = [await read(declined), await read(approved)]
  assert.deepEqual([overdue.status, overdue.due], ['pending', true])
  assert.deepEqual([waiting.status, waiting.due], ['pending', false])
  await t.restart()

  const late = await delivered(declined)
  assert.equal(late.status, 'declined')
  assert.deepEqual(late.respondAt, overdue.respondAt)
  await delivered(await buy('0001'))
  assert.deepEqual(await read(approved), waiting)
  await makeDue(approved)
  assert.equal((await delivered(approved)).status, 'confirmed')
})

test('a resposta para ingresso que já não está pendente não o altera, mas fica entregue', async () => {
  const expected: [ticketId: string, status: string][] = []
  for (const status of ['cancelled', 'refunded']) {
    for (const ending of ['0001', '0002']) {
      const ticketId = await buy(ending, { delayMs: HOUR_MS })
      await observer.query('UPDATE tickets SET status = $2 WHERE id = $1', [ticketId, status])
      expected.push([ticketId, status])
    }
  }
  await makeDue(...expected.map(([ticketId]) => ticketId))
  for (const [ticketId, status] of expected) {
    assert.equal((await delivered(ticketId)).status, status)
  }
})

test('uma cobrança com erro vai para o log e não impede as outras', async () => {
  const errors = mock.method(t.app.log, 'error', () => {})
  const broken = await buy('0001', { delayMs: HOUR_MS })
  await observer.query(`
    CREATE FUNCTION defeito() RETURNS trigger LANGUAGE plpgsql
      AS $$ BEGIN RAISE EXCEPTION 'defeito proposital'; END $$;
    CREATE TRIGGER defeito BEFORE UPDATE ON tickets FOR EACH ROW
      WHEN (OLD.id = '${broken}') EXECUTE FUNCTION defeito()`)
  try {
    await makeDue(broken)
    const failures = () =>
      errors.mock.calls.filter(({ arguments: [details] }) => {
        const { ticketId } = details as unknown as { ticketId?: string }
        return ticketId === broken
      }).length
    await until(() => failures() > 0, 'primeira falha')
    const healthy = await buy('0001')
    assert.equal((await delivered(healthy)).status, 'confirmed')
    assert.equal((await read(broken)).status, 'pending')
    const failed = failures()
    await until(() => failures() > failed, 'nova tentativa')
  } finally {
    await observer.query('DROP TRIGGER defeito ON tickets; DROP FUNCTION defeito')
    errors.mock.restore()
  }
  assert.equal((await delivered(broken)).status, 'confirmed')
})

test('erro na busca não derruba o laço', async () => {
  const ticketId = await buy('0001')
  const errors = mock.method(t.app.log, 'error', () => {})
  await observer.query('ALTER TABLE gateway_charges RENAME TO gateway_charges_fora')
  try {
    await until(() => errors.mock.callCount() >= 2, 'duas rodadas com erro')
  } finally {
    await observer.query('ALTER TABLE gateway_charges_fora RENAME TO gateway_charges')
    errors.mock.restore()
  }
  assert.equal((await delivered(ticketId)).status, 'confirmed')
})

test('encerrar espera a entrega em andamento, e o reinício entrega o que faltou', async () => {
  const eventId = await newEvent(20)
  const tickets: string[] = []
  for (let index = 0; index < 20; index++) {
    tickets.push(await buy('0001', { eventId, delayMs: HOUR_MS }))
  }
  const errors = mock.method(t.app.log, 'error', () => {})
  const { closing } = await withTransaction(observer, async (tx) => {
    await tx.query('SELECT 1 FROM events WHERE id = $1 FOR UPDATE', [eventId])
    await makeDue(...tickets)
    await until(async () => {
      const { rows } = await observer.query(
        `SELECT 1 FROM pg_stat_activity
         WHERE datname = current_database() AND wait_event_type = 'Lock'`,
      )
      return rows.length > 0
    }, 'entrega esperando a trava')

    let closed = false
    const closing = t.app.close().then(() => {
      closed = true
    })
    await sleep(100)
    assert.equal(closed, false)
    return { closing }
  })
  await closing
  assert.equal(errors.mock.callCount(), 0)
  errors.mock.restore()

  const { rows } = await observer.query(
    `SELECT count(*) AS total FROM tickets JOIN gateway_charges ON ticket_id = id
     WHERE event_id = $1 AND (status = 'pending') <> (delivered_at IS NULL)`,
    [eventId],
  )
  assert.equal(rows[0].total, 0)
  await t.restart()
  for (const ticketId of tickets) assert.equal((await delivered(ticketId)).status, 'confirmed')
})
