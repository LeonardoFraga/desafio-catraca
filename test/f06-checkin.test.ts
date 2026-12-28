import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { newId } from '../db/pool.ts'
import { checkIn, parseCode } from '../src/checkin/checkin.ts'
import { createEvent } from '../src/events/events.ts'
import { generateCode } from '../src/purchases/purchase.ts'
import { startTestApp, type TestApp } from './helpers.ts'

const HOUR_MS = 3_600_000
const STATUSES = ['pending', 'confirmed', 'declined', 'cancelled', 'refunded']

let t: TestApp
let organizerId: number

before(async () => {
  t = await startTestApp({ gatewayFastMs: [HOUR_MS, HOUR_MS], gatewaySlowMs: [HOUR_MS, HOUR_MS] })
  const { rows } = await t.db.query("SELECT id FROM users WHERE email = 'org.a@catraca.test'")
  organizerId = rows[0].id
})

after(() => t.close())

async function newEvent(status = 'published') {
  const id = await createEvent(t.db, organizerId, {
    name: 'Jazz no Porão',
    startsAt: new Date('2035-06-11T00:00:00Z'),
    venue: 'Bar do Zé',
    capacity: 20,
    priceCents: 10000,
  })
  await t.db.query('UPDATE events SET status = $2 WHERE id = $1', [id, status])
  return id
}

async function addTicket(eventId: string, status = 'confirmed', checkedInAt: Date | null = null) {
  const code = generateCode()
  await t.db.query(
    `INSERT INTO tickets (id, code, event_id, buyer_email, price_cents, status, checked_in_at)
     VALUES ($1, $2, $3, 'x@example.com', 10000, $4, $5)`,
    [newId('tkt'), code, eventId, status, checkedInAt],
  )
  return code
}

async function snapshot(eventId: string) {
  const events = await t.db.query('SELECT * FROM events WHERE id = $1', [eventId])
  const tickets = await t.db.query(
    'SELECT * FROM tickets WHERE event_id = $1 ORDER BY created_at, id',
    [eventId],
  )
  return { event: events.rows[0], tickets: tickets.rows }
}

test('parseCode: ignora espaços e maiúsculas, e só aceita a forma de um código', () => {
  for (const typed of [
    'K7Q2M9XA',
    'k7q2m9xa',
    '  k7Q2 m9Xa ',
    '\tK7Q2M9XA\r\n',
    'K 7 Q 2 M 9 X A',
    'K7Q2\u00a0M9XA',
  ]) {
    assert.equal(parseCode(typed), 'K7Q2M9XA', JSON.stringify(typed))
  }
  for (const typed of [
    '',
    '   ',
    'K7Q2M9X',
    'K7Q2M9XAB',
    'A'.repeat(50_000),
    'ſ7Q2M9XA',
    'K7Q2M9X\0',
    'K7Q2-M9X',
    "K7Q2M9X'",
  ]) {
    assert.equal(parseCode(typed), null, JSON.stringify(typed.slice(0, 20)))
  }
})

test('F06-AC1: ingresso confirmado entra, e só a hora da entrada dele muda', async () => {
  const eventId = await newEvent()
  const code = await addTicket(eventId)
  await addTicket(eventId)
  const before = await snapshot(eventId)

  assert.equal(await checkIn(t.db, eventId, code), 'entrada-liberada')
  const { event, tickets } = await snapshot(eventId)
  const checkedInAt = tickets.find((ticket) => ticket.code === code).checked_in_at
  assert.ok(checkedInAt instanceof Date)
  assert.deepEqual(event, before.event)
  assert.deepEqual(
    tickets,
    before.tickets.map((ticket) =>
      ticket.code === code ? { ...ticket, checked_in_at: checkedInAt } : ticket,
    ),
  )
})

test('F06-AC2: o mesmo código de novo dá Ingresso já utilizado', async () => {
  const eventId = await newEvent()
  const code = await addTicket(eventId)
  assert.equal(await checkIn(t.db, eventId, code), 'entrada-liberada')
  const before = await snapshot(eventId)
  assert.equal(await checkIn(t.db, eventId, code), 'ja-utilizado')
  assert.deepEqual(await snapshot(eventId), before)
})

test('F06-AC3: ingresso que não está confirmado não entra, nem se já tinha entrado', async () => {
  const eventId = await newEvent()
  const codes = []
  for (const status of STATUSES.filter((status) => status !== 'confirmed')) {
    codes.push(await addTicket(eventId, status), await addTicket(eventId, status, new Date()))
  }
  const before = await snapshot(eventId)
  for (const code of codes) assert.equal(await checkIn(t.db, eventId, code), 'nao-confirmado')
  assert.deepEqual(await snapshot(eventId), before)
})

test('F06-AC4 e X07: código inexistente ou de outro evento não vale', async () => {
  const neighbour = await newEvent()
  const foreign = [await addTicket(neighbour), await addTicket(neighbour, 'pending')]
  const before = await snapshot(neighbour)
  for (const status of ['draft', 'published', 'cancelled']) {
    const eventId = await newEvent(status)
    for (const code of ['ZZZZZZZZ', ...foreign]) {
      assert.equal(await checkIn(t.db, eventId, code), 'invalido', `${status} ${code}`)
    }
  }
  assert.deepEqual(await snapshot(neighbour), before)
})

test('F06-AC5: em evento cancelado, todo ingresso do evento dá Evento cancelado', async () => {
  const eventId = await newEvent('cancelled')
  const codes = []
  for (const status of STATUSES) {
    codes.push(await addTicket(eventId, status), await addTicket(eventId, status, new Date()))
  }
  const before = await snapshot(eventId)
  for (const code of codes) assert.equal(await checkIn(t.db, eventId, code), 'evento-cancelado')
  assert.deepEqual(await snapshot(eventId), before)
})
