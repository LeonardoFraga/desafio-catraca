import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { newId } from '../db/pool.ts'
import { cancelEvent } from '../src/cancellation/cancel.ts'
import { createEvent, updateEvent } from '../src/events/events.ts'
import { deliverCharge } from '../src/gateway/charges.ts'
import { readPanel } from '../src/panel/panel.ts'
import { generateCode, purchaseTicket } from '../src/purchases/purchase.ts'
import { startTestApp, type TestApp } from './helpers.ts'

const HOUR_MS = 3_600_000
const MAX_PRICE_CENTS = 2_147_483_647

let t: TestApp
let organizerId: number
let organizer: string

before(async () => {
  t = await startTestApp({ gatewayFastMs: [HOUR_MS, HOUR_MS], gatewaySlowMs: [HOUR_MS, HOUR_MS] })
  const { rows } = await t.db.query("SELECT id FROM users WHERE email = 'org.a@catraca.test'")
  organizerId = rows[0].id
  organizer = await t.login('org.a@catraca.test', 'organizador-a')
})

after(() => t.close())

const details = {
  name: 'Jazz no Porão',
  startsAt: new Date('2035-06-11T00:00:00Z'),
  venue: 'Bar do Zé',
  capacity: 20,
  priceCents: 10000,
}

async function newEvent(status = 'published') {
  const id = await createEvent(t.db, organizerId, details)
  await t.db.query('UPDATE events SET status = $2 WHERE id = $1', [id, status])
  return id
}

async function addTickets(
  eventId: string,
  amount: number,
  ticket: { status: string; checkedIn?: boolean; priceCents?: number },
) {
  for (let added = 0; added < amount; added++) {
    await t.db.query(
      `INSERT INTO tickets (id, code, event_id, buyer_email, price_cents, status, checked_in_at)
       VALUES ($1, $2, $3, 'x@example.com', $4, $5, $6)`,
      [
        newId('tkt'),
        generateCode(),
        eventId,
        ticket.priceCents ?? 10000,
        ticket.status,
        ticket.checkedIn ? new Date() : null,
      ],
    )
  }
}

async function buy(eventId: string, outcome: 'approved' | 'declined') {
  const result = await purchaseTicket(t.app, {
    eventId,
    buyerId: null,
    buyerEmail: 'ana@example.com',
    charge: { outcome, speed: 'fast' },
  })
  assert.ok(result.outcome === 'created')
  return { ticketId: result.ticketId, eventId, outcome }
}

const empty = {
  confirmed: 0,
  pending: 0,
  checkedIn: 0,
  availableSeats: 20,
  revenueCents: 0,
  refunded: 0,
}

test('F06-AC7: cada número conta só os ingressos certos do próprio evento', async () => {
  const eventId = await newEvent()
  const neighbour = await newEvent()
  await addTickets(eventId, 3, { status: 'confirmed' })
  await addTickets(eventId, 2, { status: 'confirmed', checkedIn: true })
  await addTickets(eventId, 4, { status: 'pending' })
  await addTickets(eventId, 1, { status: 'pending', checkedIn: true })
  for (const status of ['declined', 'cancelled', 'refunded']) {
    await addTickets(eventId, 1, { status })
    await addTickets(eventId, 2, { status, checkedIn: true })
  }
  await addTickets(neighbour, 1, { status: 'confirmed', checkedIn: true })

  assert.deepEqual(await readPanel(t.db, eventId), {
    confirmed: 5,
    pending: 5,
    checkedIn: 2,
    availableSeats: 10,
    revenueCents: 50000,
    refunded: 3,
  })
  assert.deepEqual(await readPanel(t.db, neighbour), {
    ...empty,
    confirmed: 1,
    checkedIn: 1,
    availableSeats: 19,
    revenueCents: 10000,
  })
})

test('F06-AC7: evento sem ingressos mostra zeros, e evento inexistente não tem painel', async () => {
  assert.deepEqual(await readPanel(t.db, await newEvent('draft')), empty)
  assert.deepEqual(await readPanel(t.db, await newEvent()), empty)
  assert.equal(await readPanel(t.db, 'evt_0000000000000000'), null)
})

test('F06-AC9: a receita soma o valor pago em cada compra', async () => {
  const eventId = await newEvent()
  const revenue = async () => (await readPanel(t.db, eventId))?.revenueCents
  await deliverCharge(t.db, await buy(eventId, 'approved'))
  await deliverCharge(t.db, await buy(eventId, 'approved'))
  await deliverCharge(t.db, await buy(eventId, 'declined'))
  assert.equal(await revenue(), 20000)

  assert.equal(await updateEvent(t.db, eventId, { ...details, priceCents: 15000 }), null)
  assert.equal(await revenue(), 20000)
  const last = await buy(eventId, 'approved')
  assert.equal(await revenue(), 20000)
  await deliverCharge(t.db, last)
  assert.equal(await revenue(), 35000)
})

test('F06-AC9: a receita passa do limite de um inteiro sem perder centavo', async () => {
  const eventId = await newEvent()
  await addTickets(eventId, 3, { status: 'confirmed', priceCents: MAX_PRICE_CENTS })
  assert.equal((await readPanel(t.db, eventId))?.revenueCents, 6_442_450_941)
})

test('F06-AC10: cancelado, o evento só mostra os estornados', async () => {
  const eventId = await newEvent()
  await addTickets(eventId, 2, { status: 'confirmed' })
  await addTickets(eventId, 1, { status: 'confirmed', checkedIn: true })
  await addTickets(eventId, 1, { status: 'pending' })
  await addTickets(eventId, 1, { status: 'declined' })
  assert.equal(await cancelEvent(t.db, eventId), null)
  assert.deepEqual(await readPanel(t.db, eventId), { ...empty, availableSeats: 0, refunded: 3 })
})

test('F06-AC7, AC9 e AC10: a gestão mostra os seis rótulos, uma vez cada, em toda situação', async () => {
  const labels = [
    'Confirmados',
    'Pendentes',
    'Check-ins',
    'Vagas disponíveis',
    'Receita',
    'Estornados',
  ]
  const panelOf = async (eventId: string) => {
    const url = `/organizador/eventos/${eventId}`
    const { body } = await t.app.inject({ url, headers: { cookie: organizer } })
    for (const label of labels) {
      assert.equal(body.split(`<dt>${label}</dt>`).length - 1, 1, label)
    }
    const block = /<h2>Painel<\/h2>\n<dl>([^]*?)<\/dl>/.exec(body)?.[1] ?? ''
    const rows = [...block.matchAll(/<dt>(.*)<\/dt><dd>(.*)<\/dd>/g)]
    assert.deepEqual(rows.map(([, label]) => label), labels)
    return rows.map(([, , value]) => value)
  }

  assert.deepEqual(await panelOf(await newEvent('draft')), ['0', '0', '0', '20', 'R$ 0,00', '0'])

  const eventId = await newEvent()
  await addTickets(eventId, 1, { status: 'confirmed' })
  await addTickets(eventId, 1, { status: 'confirmed', checkedIn: true })
  await addTickets(eventId, 1, { status: 'confirmed', priceCents: 15000 })
  await addTickets(eventId, 2, { status: 'pending' })
  assert.deepEqual(await panelOf(eventId), ['3', '2', '1', '15', 'R$ 350,00', '0'])

  await cancelEvent(t.db, eventId)
  assert.deepEqual(await panelOf(eventId), ['0', '0', '0', '0', 'R$ 0,00', '3'])
})
