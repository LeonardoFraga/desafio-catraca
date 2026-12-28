import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import { withTransaction } from '../db/pool.ts'
import { createEvent, findEventWithSeats } from '../src/events/events.ts'
import { parseCard } from '../src/gateway/card.ts'
import { generateCode, insertTicket, purchaseTicket } from '../src/purchases/purchase.ts'
import { sessionCookie, startTestApp, type TestApp } from './helpers.ts'

const APPROVED = '4000000000000001'
const MY_TICKETS = '/meus-ingressos'
const approvedFast = { outcome: 'approved', speed: 'fast' } as const
const approvedSlow = { outcome: 'approved', speed: 'slow' } as const
const walkIn = { buyerId: null, buyerEmail: 'sem.conta@example.com' }

let t: TestApp
let organizerId: number
let participantId: number
let organizer: string
let participant: string

before(async () => {
  t = await startTestApp({ gatewayFastMs: [60000, 60010], gatewaySlowMs: [90000, 90010] })
  const { rows } = await t.db.query('SELECT id, email FROM users')
  const idOf = (email: string) => rows.find((user) => user.email === email).id
  organizerId = idOf('org.a@catraca.test')
  participantId = idOf('participante@catraca.test')
  organizer = await t.login('org.a@catraca.test', 'organizador-a')
  participant = await t.login('participante@catraca.test', 'participante-1')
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

function open(url: string, cookie = '') {
  return t.app.inject({ url, headers: { cookie } })
}

function send(url: string, cookie: string, fields: Record<string, string>) {
  return t.app.inject({
    method: 'POST',
    url,
    headers: { cookie, 'content-type': 'application/x-www-form-urlencoded' },
    payload: new URLSearchParams(fields).toString(),
  })
}

function buy(eventId: string, cookie = participant, cardNumber = APPROVED) {
  return send(`/eventos/${eventId}/comprar`, cookie, { cardNumber })
}

async function signUp(email: string) {
  return sessionCookie(await send('/cadastro', '', { name: 'Nova', email, password: 'senha' }))
}

async function purchaseBlock(eventId: string, cookie = '') {
  const { body } = await open('/', cookie)
  return new RegExp(`<li id="${eventId}">[^]*?</dl>\\s*([^]*?)\\s*</li>`).exec(body)?.[1]
}

async function myTickets(cookie: string) {
  const { body } = await open(MY_TICKETS, cookie)
  const rows = body.matchAll(/^<tr id="tkt_\w+"><td>(.*)<\/td><td>(.*)<\/td><td>(.*)<\/td><\/tr>$/gm)
  return [...rows].map(([, event, status, code]) => [event, status, code])
}

async function availableSeatsOf(eventId: string) {
  return (await findEventWithSeats(t.db, eventId))?.availableSeats
}

const titleOf = (body: string) => /<h1>(.*)<\/h1>/.exec(body)?.[1]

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

test('F03-AC1, AC2 e X02: conta recém-criada compra na vitrine e só ela vê o ingresso', async () => {
  const eventId = await newEvent({ name: 'Rock & Cia', capacity: 3 })
  const buyer = await signUp('ana@example.com')
  const other = await signUp('bia@example.com')
  assert.match((await open(MY_TICKETS, buyer)).body, /Você ainda não comprou ingressos\./)

  const response = await buy(eventId, buyer)
  assert.equal(response.statusCode, 303)
  assert.equal(response.headers.location, MY_TICKETS)

  const [ticket] = await ticketsOf(eventId)
  assert.equal(ticket.buyer_email, 'ana@example.com')
  assert.deepEqual(await myTickets(buyer), [['Rock &amp; Cia', 'pendente', ticket.code]])
  assert.equal(await availableSeatsOf(eventId), 2)
  assert.deepEqual(await myTickets(other), [])

  await send('/sair', buyer, {})
  const loggedOut = await open(MY_TICKETS, buyer)
  assert.equal(loggedOut.statusCode, 303)
  assert.equal(loggedOut.headers.location, '/entrar')
})

test('F03-AC9: Meus ingressos traz todos os da conta, do mais novo ao mais antigo', async () => {
  const buyer = await signUp('carla@example.com')
  const cancelled = await newEvent({ name: 'Cancelado' })
  await buy(cancelled, buyer)
  await buy(await newEvent({ name: 'Segundo' }), buyer)
  await buy(await newEvent({ name: 'Terceiro' }), buyer)
  await t.db.query("UPDATE events SET status = 'cancelled' WHERE id = $1", [cancelled])
  const eventId = await newEvent({ name: 'Pela API' })
  await purchaseTicket(t.app, {
    eventId,
    buyerId: null,
    buyerEmail: 'carla@example.com',
    charge: approvedFast,
  })

  const names = async () => (await myTickets(buyer)).map(([name]) => name)
  assert.deepEqual(await names(), ['Terceiro', 'Segundo', 'Cancelado'])
  for (const [status, label] of [
    ['confirmed', 'confirmado'],
    ['declined', 'recusado'],
    ['cancelled', 'cancelado'],
    ['refunded', 'estornado'],
  ]) {
    await t.db.query('UPDATE tickets SET status = $2 WHERE event_id = $1', [cancelled, status])
    assert.equal((await myTickets(buyer)).at(-1)?.[1], label)
  }
})

test('F03-AC9: só participante logado compra ou abre Meus ingressos', async () => {
  const eventId = await newEvent()
  const before = await totals()
  for (const [cookie, status] of [['', 303], [organizer, 403]] as const) {
    for (const response of [
      await buy(eventId, cookie),
      await buy(eventId, cookie, '123'),
      await open(MY_TICKETS, cookie),
    ]) {
      assert.equal(response.statusCode, status)
      if (status === 303) assert.equal(response.headers.location, '/entrar')
    }
  }
  assert.deepEqual(await totals(), before)
})

test('a vitrine oferece a compra conforme o perfil', async () => {
  const eventId = await newEvent()
  assert.equal(await purchaseBlock(eventId), '<p><a href="/entrar">Entre para comprar</a></p>')
  assert.equal(await purchaseBlock(eventId, organizer), '')
  const form = (await purchaseBlock(eventId, participant)) ?? ''
  assert.ok(form.includes(`action="/eventos/${eventId}/comprar" novalidate>`))
  assert.match(form, /Número do cartão/)
  assert.match(form, /<button>Comprar ingresso<\/button>/)
  assert.doesNotMatch(form, /maxlength|pattern|type="number"/)
})

test('F03-AC6: sem vaga, a vitrine e o envio direto dizem Ingressos esgotados', async () => {
  const eventId = await newEvent({ capacity: 1 })
  assert.equal((await buy(eventId)).statusCode, 303)
  for (const cookie of ['', organizer, participant]) {
    assert.equal(await purchaseBlock(eventId, cookie), '<p>Ingressos esgotados</p>')
  }
  const before = await totals()
  const response = await buy(eventId)
  assert.equal(response.statusCode, 409)
  assert.equal(titleOf(response.body), 'Ingressos esgotados')
  assert.equal((await buy(eventId, participant, '123')).statusCode, 422)
  assert.deepEqual(await totals(), before)
})

test('F03-AC5: cartão fora do formato é recusado por envio direto, sem repetir o número', async () => {
  const eventId = await newEvent()
  const before = await totals()
  for (const card of ['', '400000000000001', '40000000000000001', ' 4000000000000001', '4000 0000 0000 0001']) {
    const response = await buy(eventId, participant, card)
    assert.equal(response.statusCode, 422)
    assert.equal(titleOf(response.body), 'Cartão inválido')
    assert.doesNotMatch(response.body, /4000/)
  }
  const url = `/eventos/${eventId}/comprar`
  const headers = { cookie: participant }
  for (const payload of [undefined, { cardNumber: 4000000000000001 }]) {
    const response = await t.app.inject({ method: 'POST', url, headers, payload })
    assert.equal(response.statusCode, 422)
  }
  assert.deepEqual(await totals(), before)
  assert.equal(await availableSeatsOf(eventId), 5)
})

test('F03-AC10: envio direto para evento fora de venda é recusado sem revelar o evento', async () => {
  const draft = await newEvent({ name: 'Segredo', status: 'draft' })
  const before = await totals()
  for (const eventId of [draft, await newEvent({ status: 'cancelled' }), 'evt_0', 'x'.repeat(300)]) {
    const response = await buy(eventId)
    assert.equal(response.statusCode, 404)
    assert.equal(titleOf(response.body), 'Evento indisponível')
    assert.doesNotMatch(response.body, /Segredo/)
  }
  assert.equal((await buy('%00')).statusCode, 400)
  assert.equal((await buy(draft, participant, '123')).statusCode, 422)
  assert.deepEqual(await totals(), before)
})

function buyOverHttp(eventId: string) {
  return fetch(`${t.url}/eventos/${eventId}/comprar`, {
    method: 'POST',
    redirect: 'manual',
    headers: { cookie: participant },
    body: new URLSearchParams({ cardNumber: APPROVED }),
  })
}

function edit(eventId: string, capacity: number, price: string) {
  return fetch(`${t.url}/organizador/eventos/${eventId}`, {
    method: 'POST',
    redirect: 'manual',
    headers: { cookie: organizer },
    body: new URLSearchParams({
      name: 'Editado',
      startsAt: '2035-06-10T21:00',
      venue: 'Bar do Zé',
      capacity: String(capacity),
      price,
    }),
  })
}

test('X04: preço e lotação editados valem para a compra seguinte', async () => {
  const eventId = await newEvent({ capacity: 2 })
  await buy(eventId)
  await buy(eventId)

  const refused = await edit(eventId, 1, '999,00')
  assert.equal(refused.status, 409)
  assert.match(await refused.text(), /abaixo das vagas ocupadas \(2\)\./)
  assert.equal((await edit(eventId, 3, '150,00')).status, 303)
  assert.equal(await availableSeatsOf(eventId), 1)
  assert.equal((await buy(eventId)).statusCode, 303)
  assert.equal(await availableSeatsOf(eventId), 0)
  const prices = (await ticketsOf(eventId)).map((ticket) => ticket.price_cents)
  assert.deepEqual(prices, [10000, 10000, 15000])
})

test('corrida: 30 compras simultâneas em lotação 5', async () => {
  for (let round = 1; round <= 10; round++) {
    const eventId = await newEvent({ capacity: 5 })
    const responses = await Promise.all(Array.from({ length: 30 }, () => buyOverHttp(eventId)))
    const count = (status: number) => responses.filter((response) => response.status === status).length
    assert.deepEqual(
      { accepted: count(303), soldOut: count(409), tickets: (await ticketsOf(eventId)).length },
      { accepted: 5, soldOut: 25, tickets: 5 },
      `evento ${round}`,
    )
  }
})

test('corrida: entre compra e redução de lotação simultâneas, só uma vence', async () => {
  for (let round = 1; round <= 10; round++) {
    const eventId = await newEvent({ capacity: 2 })
    await buy(eventId)
    const [purchase, reduction] = await Promise.all([
      buyOverHttp(eventId),
      edit(eventId, 1, '100,00'),
    ])
    const outcome = [purchase.status, reduction.status, (await ticketsOf(eventId)).length]
    assert.ok(['303,409,2', '409,303,1'].includes(String(outcome)), String(outcome))
  }
})

async function waitForLock() {
  for (let attempt = 0; attempt < 400; attempt++) {
    const { rows } = await t.db.query(
      `SELECT 1 FROM pg_stat_activity
       WHERE datname = current_database() AND wait_event_type = 'Lock'`,
    )
    if (rows.length > 0) return
    await sleep(25)
  }
  assert.fail('a compra não esperou pela trava')
}

async function buyWhileLocked(eventId: string, change: string) {
  const { pending, releasedAt } = await withTransaction(t.db, async (tx) => {
    await tx.query('SELECT 1 FROM events WHERE id = $1 FOR UPDATE', [eventId])
    await tx.query(change, [eventId])
    const pending = buyOverHttp(eventId)
    await waitForLock()
    const { rows } = await tx.query('SELECT clock_timestamp() AS now')
    return { pending, releasedAt: rows[0].now as Date }
  })
  const response = await pending
  return { status: response.status, title: titleOf(await response.text()), releasedAt }
}

test('corrida: a última vaga ocupada durante a espera dá esgotado', async () => {
  const eventId = await newEvent({ capacity: 1 })
  const { status, title } = await buyWhileLocked(
    eventId,
    `INSERT INTO tickets (id, code, event_id, buyer_email, price_cents)
     VALUES ('tkt_corrida', 'CORRIDA2', $1, 'x@example.com', 10000)`,
  )
  assert.deepEqual([status, title], [409, 'Ingressos esgotados'])
  assert.equal((await ticketsOf(eventId)).length, 1)
})

test('corrida: evento cancelado durante a espera dá indisponível', async () => {
  const eventId = await newEvent()
  const { status, title } = await buyWhileLocked(
    eventId,
    "UPDATE events SET status = 'cancelled' WHERE id = $1",
  )
  assert.deepEqual([status, title], [404, 'Evento indisponível'])
  assert.deepEqual(await ticketsOf(eventId), [])
})

test('corrida: preço mudado durante a espera é o preço pago, e o prazo conta da compra', async () => {
  const eventId = await newEvent()
  const { status, releasedAt } = await buyWhileLocked(
    eventId,
    'UPDATE events SET price_cents = 15000 WHERE id = $1',
  )
  assert.equal(status, 303)
  const [ticket] = await ticketsOf(eventId)
  assert.equal(ticket.price_cents, 15000)
  assert.ok(ticket.created_at >= releasedAt)
})
