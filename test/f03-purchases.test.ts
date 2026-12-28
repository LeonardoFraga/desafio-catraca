import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { withTransaction } from '../db/pool.ts'
import { createEvent } from '../src/events/events.ts'
import { parseCard } from '../src/gateway/card.ts'
import { generateCode, insertTicket, purchaseTicket } from '../src/purchases/purchase.ts'
import { startTestApp, type TestApp } from './helpers.ts'

const approvedFast = { outcome: 'approved', speed: 'fast' } as const
const approvedSlow = { outcome: 'approved', speed: 'slow' } as const
const walkIn = { buyerId: null, buyerEmail: 'sem.conta@example.com' }

let t: TestApp
let organizerId: number
let participantId: number

before(async () => {
  t = await startTestApp({ gatewayFastMs: [60000, 60010], gatewaySlowMs: [90000, 90010] })
  const { rows } = await t.db.query('SELECT id, email FROM users')
  const idOf = (email: string) => rows.find((user) => user.email === email).id
  organizerId = idOf('org.a@catraca.test')
  participantId = idOf('participante@catraca.test')
})

after(() => t.close())

async function newEvent(changes: { name?: string; capacity?: number; status?: string } = {}) {
  const id = await createEvent(t.db, organizerId, {
    name: changes.name ?? 'Jazz no Porão',
    startsAt: new Date('2035-06-11T00:00:00Z'),
    venue: 'Bar do Zé',
    capacity: changes.capacity ?? 5,
    priceCents: 10000,
  })
  await t.db.query('UPDATE events SET status = $2 WHERE id = $1', [id, changes.status ?? 'published'])
  return id
}

async function ticketsOf(eventId: string) {
  const { rows } = await t.db.query(
    'SELECT * FROM tickets WHERE event_id = $1 ORDER BY created_at',
    [eventId],
  )
  return rows
}

async function totals() {
  const { rows } = await t.db.query(
    `SELECT (SELECT count(*) FROM tickets) AS tickets,
            (SELECT count(*) FROM gateway_charges) AS charges`,
  )
  return rows[0]
}

test('F03-AC13: o final do cartão define resultado e velocidade', () => {
  for (const [card, outcome, speed] of [
    ['4000000000000001', 'approved', 'fast'],
    ['4000000000000002', 'declined', 'fast'],
    ['4000000000000003', 'approved', 'slow'],
    ['4000000000000004', 'declined', 'slow'],
    ['4000000000001234', 'declined', 'fast'],
    ['0000000000000000', 'declined', 'fast'],
    ['0001000100010005', 'declined', 'fast'],
  ] as const) {
    assert.deepEqual(parseCard(card), { outcome, speed }, card)
  }
})

test('F03-AC5: só 16 dígitos em texto formam um cartão', () => {
  for (const value of [
    '',
    '400000000000001',
    '40000000000000001',
    '4000 0000 0000 0001',
    ' 4000000000000001',
    '4000000000000001 ',
    '4000000000000001\n',
    '4000000000000001\n.',
    '4000-0000-0000-0001',
    '400000000000000a',
    '-400000000000001',
    '٤٠٠٠٠٠٠٠٠٠٠٠٠٠٠١',
    4000000000000001,
    ['4000000000000001'],
    null,
    undefined,
  ]) {
    assert.equal(parseCard(value), null, JSON.stringify(value))
  }
})

test('a compra cria ingresso pendente e cobrança, com ou sem conta', async () => {
  const eventId = await newEvent()
  const before = await totals()
  const own = { buyerId: participantId, buyerEmail: 'participante@catraca.test' }
  const first = await purchaseTicket(t.app, { eventId, ...own, charge: approvedFast })
  const second = await purchaseTicket(t.app, { eventId, ...walkIn, charge: approvedSlow })
  assert.ok(first.outcome === 'created' && second.outcome === 'created')

  const { rows } = await t.db.query(
    `SELECT id, code, buyer_id, buyer_email, price_cents, status, checked_in_at, outcome, delivered_at,
       extract(epoch FROM respond_at - created_at)::float8 AS seconds
     FROM tickets JOIN gateway_charges ON ticket_id = id WHERE event_id = $1 ORDER BY created_at`,
    [eventId],
  )
  const common = { price_cents: 10000, status: 'pending', checked_in_at: null, delivered_at: null }
  assert.deepEqual(
    rows.map(({ seconds: _, ...row }) => row),
    [
      { id: first.ticketId, code: first.code, buyer_id: participantId, buyer_email: own.buyerEmail, outcome: 'approved', ...common },
      { id: second.ticketId, code: second.code, buyer_id: null, buyer_email: walkIn.buyerEmail, outcome: 'approved', ...common },
    ],
  )
  assert.match(first.ticketId, /^tkt_[0-9a-f]{16}$/)
  assert.ok(rows[0].seconds >= 60 && rows[0].seconds < 70, `rápido em ${rows[0].seconds} s`)
  assert.ok(rows[1].seconds >= 90 && rows[1].seconds < 100, `lento em ${rows[1].seconds} s`)
  assert.deepEqual(await totals(), { tickets: before.tickets + 2, charges: before.charges + 2 })
})

test('F03-AC10: evento fora de venda ou esgotado recusa sem gravar nada', async () => {
  const soldOut = await newEvent({ capacity: 1 })
  await purchaseTicket(t.app, { eventId: soldOut, ...walkIn, charge: approvedFast })
  const before = await totals()
  for (const [eventId, outcome] of [
    ['evt_0000000000000000', 'unavailable'],
    [await newEvent({ status: 'draft' }), 'unavailable'],
    [await newEvent({ status: 'cancelled' }), 'unavailable'],
    [soldOut, 'sold_out'],
  ] as const) {
    const result = await purchaseTicket(t.app, { eventId, ...walkIn, charge: approvedFast })
    assert.deepEqual(result, { outcome })
  }
  assert.deepEqual(await totals(), before)
})

test('F03-AC8: o código tem 8 caracteres, sem os que se confundem nem Z', () => {
  const codes = Array.from({ length: 2000 }, generateCode)
  for (const code of codes) assert.match(code, /^[A-HJKMNP-Y2-9]{8}$/)
  assert.equal(new Set(codes).size, codes.length)
})

test('F03-AC8: código repetido, mesmo de outro evento, é trocado sem desfazer a compra', async () => {
  const event = { id: await newEvent(), priceCents: 10000 }
  const other = { id: await newEvent(), priceCents: 10000 }
  const draws = ['REPET222', 'REPET222', 'REPET222', 'NQVQ3333']
  const draw = () => draws.shift() as string
  await withTransaction(t.db, async (tx) => {
    assert.equal((await insertTicket(tx, other, walkIn, draw)).code, 'REPET222')
    assert.equal((await insertTicket(tx, event, walkIn, draw)).code, 'NQVQ3333')
  })
  assert.deepEqual((await ticketsOf(event.id)).map(({ code }) => code), ['NQVQ3333'])

  await assert.rejects(
    withTransaction(t.db, (tx) => insertTicket(tx, event, walkIn, () => 'REPET222')),
    /Nenhum código livre/,
  )
  assert.equal((await ticketsOf(event.id)).length, 1)
})
