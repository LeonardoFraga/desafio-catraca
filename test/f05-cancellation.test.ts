import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { cancelEvent } from '../src/cancellation/cancel.ts'
import { createEvent } from '../src/events/events.ts'
import { generateCode } from '../src/purchases/purchase.ts'
import { startTestApp, type TestApp } from './helpers.ts'

let t: TestApp
let organizerId: number

before(async () => {
  t = await startTestApp({ gatewayFastMs: [600000, 600000], gatewaySlowMs: [600000, 600000] })
  const { rows } = await t.db.query("SELECT id FROM users WHERE email = 'org.a@catraca.test'")
  organizerId = rows[0].id
})

after(() => t.close())

async function newEvent(status = 'published', name = 'Jazz no Porão') {
  const id = await createEvent(t.db, organizerId, {
    name,
    startsAt: new Date('2035-06-11T00:00:00Z'),
    venue: 'Bar do Zé',
    capacity: 100,
    priceCents: 10000,
  })
  await t.db.query('UPDATE events SET status = $2 WHERE id = $1', [id, status])
  return id
}

async function addTicket(eventId: string, status: string, checkedInAt: Date | null = null) {
  const code = generateCode()
  await t.db.query(
    `WITH ticket AS (
       INSERT INTO tickets (id, code, event_id, buyer_email, price_cents, status, checked_in_at)
       VALUES ($1, $2, $3, 'x@example.com', 10000, $4, $5) RETURNING id
     )
     INSERT INTO gateway_charges (ticket_id, outcome, respond_at)
     SELECT id, 'approved', now() + interval '1 hour' FROM ticket`,
    [`tkt_${code}`, code, eventId, status, checkedInAt],
  )
}

async function storedEvent(eventId: string) {
  const { rows } = await t.db.query('SELECT * FROM events WHERE id = $1', [eventId])
  return rows[0]
}

async function ticketsOf(eventId: string) {
  const { rows } = await t.db.query(
    `SELECT * FROM tickets JOIN gateway_charges ON ticket_id = id
     WHERE event_id = $1 ORDER BY created_at, id`,
    [eventId],
  )
  return rows
}

async function snapshot(eventId: string) {
  return { event: await storedEvent(eventId), tickets: await ticketsOf(eventId) }
}

const finalStatus: Record<string, string> = {
  pending: 'cancelled',
  confirmed: 'refunded',
  declined: 'declined',
  cancelled: 'cancelled',
  refunded: 'refunded',
}

test('F05-AC3: cancelar acerta cada ingresso do evento e só muda o status', async () => {
  const eventId = await newEvent()
  const neighbour = await newEvent()
  for (const id of [eventId, neighbour]) {
    for (const status of Object.keys(finalStatus)) await addTicket(id, status)
    await addTicket(id, 'confirmed', new Date('2035-06-11T00:30:00Z'))
  }
  const before = await snapshot(eventId)
  const untouched = await snapshot(neighbour)

  assert.equal(await cancelEvent(t.db, eventId), null)
  assert.deepEqual(await snapshot(eventId), {
    event: { ...before.event, status: 'cancelled' },
    tickets: before.tickets.map((ticket) => ({ ...ticket, status: finalStatus[ticket.status] })),
  })
  assert.deepEqual(await snapshot(neighbour), untouched)
})

test('F05-AC1 e AC4: rascunho e evento já cancelado são recusados sem gravar nada', async () => {
  for (const [status, message] of [
    ['draft', 'Só um evento publicado pode ser cancelado.'],
    ['cancelled', 'Este evento já foi cancelado.'],
  ] as const) {
    const eventId = await newEvent(status)
    await addTicket(eventId, 'pending')
    await addTicket(eventId, 'confirmed')
    const before = await snapshot(eventId)
    assert.equal(await cancelEvent(t.db, eventId), message)
    assert.deepEqual(await snapshot(eventId), before)
  }
})
