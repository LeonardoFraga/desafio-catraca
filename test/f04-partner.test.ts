import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { request as httpRequest } from 'node:http'
import { after, before, test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { createPool } from '../db/pool.ts'
import { createEvent } from '../src/events/events.ts'
import { escapeMalformedPath } from '../src/partner/url.ts'
import { createTestDatabase, startTestApp, type TestApp } from './helpers.ts'

const KEY = 'chave-dos-testes'
const APPROVED = '4000000000000001'
const HOUR_MS = 3_600_000

let t: TestApp
let organizerId: number
let organizer: string
let participant: string

before(async () => {
  t = await startTestApp({
    partnerApiKey: KEY,
    gatewayFastMs: [HOUR_MS, HOUR_MS],
    gatewaySlowMs: [HOUR_MS, HOUR_MS],
  })
  const { rows } = await t.db.query("SELECT id FROM users WHERE email = 'org.a@catraca.test'")
  organizerId = rows[0].id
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

async function insertTicket(eventId: string, status: string) {
  const id = `tkt_${randomBytes(8).toString('hex')}`
  const code = randomBytes(4).toString('hex').toUpperCase()
  await t.db.query(
    `INSERT INTO tickets (id, code, event_id, buyer_email, price_cents, status)
     VALUES ($1, $2, $3, 'x@example.com', 10000, $4)`,
    [id, code, eventId, status],
  )
  return { ticketId: id, code }
}

interface Call {
  headers?: Record<string, string>
  payload?: string
}

async function call(method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', path: string, { headers, payload }: Call = {}) {
  const response = await t.app.inject({
    method,
    url: `/api/partner${path}`,
    headers: { 'x-api-key': KEY, ...headers },
    payload,
  })
  assert.match(String(response.headers['content-type']), /^application\/json/, `${method} ${path}`)
  return { status: response.statusCode, body: response.json() }
}

const json = { 'content-type': 'application/json' }
const purchaseBody = JSON.stringify({ buyerEmail: 'ana@example.com', cardNumber: APPROVED })

async function listed(eventId: string) {
  const { status, body } = await call('GET', '/events')
  assert.equal(status, 200)
  return body.find((event: { id: string }) => event.id === eventId)
}

function submit(url: string, cookie: string, fields: Record<string, string> = {}) {
  return fetch(`${t.url}${url}`, {
    method: 'POST',
    redirect: 'manual',
    headers: { cookie },
    body: new URLSearchParams(fields),
  })
}

function buy(eventId: string, fields: { buyerEmail?: unknown; cardNumber?: unknown } = {}) {
  const payload = JSON.stringify({ buyerEmail: 'ana@example.com', cardNumber: APPROVED, ...fields })
  return call('POST', `/events/${eventId}/purchases`, { headers: json, payload })
}

async function countTickets() {
  const { rows } = await t.db.query('SELECT count(*) AS total FROM tickets')
  return rows[0].total
}

const invalid = { status: 422, body: { error: 'invalid_request' } }
const unavailable = { status: 404, body: { error: 'event_not_available' } }
const soldOut = { status: 409, body: { error: 'sold_out' } }
async function until(condition: () => Promise<boolean> | boolean, what: string) {
  const deadline = performance.now() + 20_000
  while (!(await condition())) {
    if (performance.now() > deadline) assert.fail(`não aconteceu a tempo: ${what}`)
    await sleep(25)
  }
}

async function answerFromGateway(ticketId: string) {
  await t.db.query(
    'UPDATE gateway_charges SET respond_at = clock_timestamp() WHERE ticket_id = $1',
    [ticketId],
  )
  const status = async () => (await call('GET', `/tickets/${ticketId}`)).body.status
  await until(async () => (await status()) !== 'pending', `resposta de ${ticketId}`)
  return status()
}

const notFound = { status: 404, body: { error: 'not_found' } }

function overHttp(method: string, path: string, headers: Record<string, string | string[]>, payload = '') {
  return new Promise<string>((resolve, reject) => {
    const request = httpRequest(`${t.url}/api/partner${path}`, { method, headers }, (response) => {
      let body = ''
      response.setEncoding('utf8')
      response.on('data', (chunk) => (body += chunk))
      response.on('end', () => resolve(`${response.statusCode} ${body}`))
    })
    request.on('error', reject)
    request.end(payload)
  })
}

test('F04-AC4 e X03: sem a chave certa no cabeçalho, tudo dá 401', async () => {
  const requests = [
    ['GET', '/events'],
    ['GET', '/tickets/tkt_nada'],
    ['GET', '/tickets/%00'],
    ['GET', '/tickets/%ZZ'],
    ['GET', '/%ZZ'],
    ['POST', '/events/evt_nada/purchases', purchaseBody],
    ['POST', '/events/evt_nada/purchases', '{'],
    ['POST', '/events/%ZZ/purchases', purchaseBody],
    ['POST', '/events/evt_nada/purchases'],
    ['GET', ''],
    ['GET', '/nada'],
    ['DELETE', '/events'],
    ['GET', `/events?X-Api-Key=${KEY}`],
  ] as const
  const keys: Record<string, string | string[]>[] = [
    {},
    { 'x-api-key': '' },
    { 'x-api-key': 'outra' },
    { 'x-api-key': KEY.slice(0, -1) },
    { 'x-api-key': `${KEY}x` },
    { 'x-api-key': KEY.toUpperCase() },
    { 'x-api-key': [KEY, KEY] },
    { 'x-api-key': [KEY, 'outra'] },
    { authorization: `Bearer ${KEY}` },
  ]
  for (const key of keys) {
    for (const [method, path, payload] of requests) {
      assert.equal(
        await overHttp(method, path, { ...json, ...key }, payload),
        '401 {"error":"unauthorized"}',
        `${JSON.stringify(key)} ${method} ${path}`,
      )
    }
  }
})

test('com a chave, rota desconhecida e método errado dão not_found em JSON', async () => {
  for (const path of ['', '/', '/nada', '/%ZZ', '/events/x', '/tickets/a/b']) {
    assert.deepEqual(await call('GET', path), notFound, path)
  }
  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE'] as const) {
    assert.deepEqual(await call(method, '/events'), notFound, method)
  }
  assert.deepEqual(await call('DELETE', '/tickets/x', { headers: json, payload: '{' }), notFound)
})

test('endereço malformado da API vira um id comum, e os demais não mudam', () => {
  for (const [url, expected] of [
    ['/api/partner/tickets/%ZZ', '/api/partner/tickets/%25ZZ'],
    ['/api/partner/tickets/%FF', '/api/partner/tickets/%25FF'],
    ['/api/partner/tickets/a%', '/api/partner/tickets/a%25'],
    ['/api/partner/tickets/%41%ZZ?x=%ZZ', '/api/partner/tickets/%2541%25ZZ?x=%ZZ'],
  ] as const) {
    assert.equal(escapeMalformedPath(url), expected)
  }
  for (const url of [
    '/api/partner',
    '/api/partner/tickets/a%2Fb',
    '/api/partner/events?x=%ZZ',
    '/api/partners/%ZZ',
    '/%ZZ',
    '/?next=/api/partner/%ZZ',
  ]) {
    assert.equal(escapeMalformedPath(url), url)
  }
})

test('F04-AC1: a listagem traz só o que está à venda, com os campos do contrato', async () => {
  assert.deepEqual(await call('GET', '/events'), { status: 200, body: [] })

  const open = await newEvent({ capacity: 6 })
  const full = await newEvent({ name: 'Lotado', capacity: 1 })
  await newEvent({ status: 'draft' })
  await newEvent({ status: 'cancelled' })
  for (const status of ['pending', 'confirmed', 'declined', 'cancelled', 'refunded']) {
    await insertTicket(open, status)
  }
  await insertTicket(full, 'confirmed')

  const common = { startsAt: '2035-06-10T21:00:00-03:00', priceCents: 10000 }
  const { status, body } = await call('GET', '/events?x=%ZZ')
  assert.equal(status, 200)
  assert.equal(body.length, 2)
  assert.deepEqual(await listed(open), { id: open, name: 'Jazz no Porão', ...common, availableSeats: 4 })
  assert.deepEqual(await listed(full), { id: full, name: 'Lotado', ...common, availableSeats: 0 })
})

test('F04-AC2: a compra responde 202 sem esperar o gateway e não pertence a conta', async () => {
  const eventId = await newEvent()
  const payload = JSON.stringify({ cardNumber: APPROVED, buyerEmail: ' Ana@Example.com ', extra: true })
  const { status, body } = await call('POST', `/events/${eventId}/purchases`, {
    headers: { 'content-type': 'application/json; charset=utf-8' },
    payload,
  })
  const { rows } = await t.db.query('SELECT * FROM tickets WHERE event_id = $1', [eventId])
  assert.equal(rows.length, 1)
  assert.equal(status, 202)
  assert.deepEqual(body, { ticketId: rows[0].id, code: rows[0].code, status: 'pending' })
  assert.equal(rows[0].buyer_email, 'ana@example.com')
  assert.equal(rows[0].buyer_id, null)
  assert.equal(rows[0].price_cents, 10000)
  assert.equal((await listed(eventId)).availableSeats, 4)
})

test('F04-AC5: corpo inválido dá 422 e não cria ingresso', async () => {
  const eventId = await newEvent()
  const before = await countTickets()
  const path = `/events/${eventId}/purchases`

  for (const payload of [
    '{',
    `${purchaseBody}}`,
    '',
    'null',
    '[]',
    `[${purchaseBody}]`,
    '1',
    '"texto"',
    '{}',
    JSON.stringify({ buyeremail: 'ana@example.com', cardnumber: APPROVED }),
    JSON.stringify({ buyerEmail: 'ana@example.com', cardNumber: APPROVED, x: 'y'.repeat(2 ** 20) }),
  ]) {
    const response = await call('POST', path, { headers: json, payload })
    assert.deepEqual(response, invalid, payload.slice(0, 80))
  }
  for (const type of [undefined, 'text/plain', 'lixo', 'application/x-www-form-urlencoded']) {
    const headers: Record<string, string> = type ? { 'content-type': type } : {}
    assert.deepEqual(await call('POST', path, { headers, payload: purchaseBody }), invalid, type)
  }
  assert.deepEqual(await call('POST', path), invalid)

  for (const buyerEmail of [
    undefined,
    null,
    1,
    ['ana@example.com'],
    '',
    'ana',
    'ana@',
    '@example.com',
    'ana@example',
    'ana @example.com',
    'ana@example.com\0',
    `${'a'.repeat(250)}@example.com`,
  ]) {
    assert.deepEqual(await buy(eventId, { buyerEmail }), invalid, JSON.stringify(buyerEmail))
  }
  for (const cardNumber of [
    undefined,
    null,
    4000000000000001,
    [APPROVED],
    '',
    '400000000000001',
    '40000000000000001',
    '4000 0000 0000 0001',
    ` ${APPROVED}`,
    `${APPROVED}\n`,
    '400000000000000a',
  ]) {
    assert.deepEqual(await buy(eventId, { cardNumber }), invalid, JSON.stringify(cardNumber))
  }
  assert.equal(await countTickets(), before)
})

test('F04-AC6, AC7 e AC8: os erros da compra seguem a ordem 401, 422, 404, 409', async () => {
  const draft = await newEvent({ status: 'draft' })
  const cancelled = await newEvent({ status: 'cancelled' })
  const full = await newEvent({ capacity: 1 })
  assert.equal((await buy(full)).status, 202)
  const before = await countTickets()

  const missing = ['evt_0000000000000000', 'x'.repeat(6000), '%00', '%ZZ', '%FF', 'a%2Fb']
  for (const [eventId, expected] of [
    ...[draft, cancelled, ...missing].map((id) => [id, unavailable] as const),
    [full, soldOut] as const,
  ]) {
    assert.deepEqual(await buy(eventId), expected, eventId)
    assert.deepEqual(await buy(eventId, { cardNumber: '123' }), invalid, eventId)
    assert.deepEqual(await buy(eventId, { buyerEmail: 'sem-arroba' }), invalid, eventId)
    const broken = { headers: { ...json, 'x-api-key': 'outra' }, payload: '{' }
    assert.deepEqual(await call('POST', `/events/${eventId}/purchases`, broken), {
      status: 401,
      body: { error: 'unauthorized' },
    })
  }
  assert.equal(await countTickets(), before)
  assert.equal((await listed(full)).availableSeats, 0)
})

test('X05: publicação e edição pela interface valem na consulta e na compra seguintes', async () => {
  const eventId = await newEvent({ capacity: 3, status: 'draft' })
  assert.equal(await listed(eventId), undefined)
  assert.deepEqual(await buy(eventId), unavailable)

  const page = `/organizador/eventos/${eventId}`
  assert.equal((await submit(`${page}/publicar`, organizer)).status, 303)
  assert.equal((await listed(eventId)).availableSeats, 3)
  assert.equal((await buy(eventId)).status, 202)

  const edition = {
    name: 'Feira',
    startsAt: '2035-07-01T20:30',
    venue: 'Praça',
    capacity: '5',
    price: '60,50',
  }
  assert.equal((await submit(page, organizer, edition)).status, 303)
  assert.deepEqual(await listed(eventId), {
    id: eventId,
    name: 'Feira',
    startsAt: '2035-07-01T20:30:00-03:00',
    priceCents: 6050,
    availableSeats: 4,
  })
  assert.equal((await buy(eventId)).status, 202)
  const { rows } = await t.db.query(
    'SELECT price_cents FROM tickets WHERE event_id = $1 ORDER BY created_at',
    [eventId],
  )
  assert.deepEqual(rows.map((ticket) => ticket.price_cents), [10000, 6050])
})

test('F04-AC12: compra com o e-mail de um participante não aparece para ele', async () => {
  const eventId = await newEvent({ name: 'Só pela API' })
  assert.equal((await buy(eventId, { buyerEmail: 'participante@catraca.test' })).status, 202)
  const own = await newEvent({ name: 'Pela vitrine' })
  await submit(`/eventos/${own}/comprar`, participant, { cardNumber: APPROVED })

  const { body } = await t.app.inject({ url: '/meus-ingressos', headers: { cookie: participant } })
  assert.match(body, /Pela vitrine/)
  assert.doesNotMatch(body, /Só pela API/)
})

test('F04-AC3: a consulta vale para a API e a vitrine e acompanha o gateway', async () => {
  const eventId = await newEvent()
  const { body: sold } = await buy(eventId)
  await submit(`/eventos/${eventId}/comprar`, participant, { cardNumber: APPROVED })
  const { rows } = await t.db.query(
    'SELECT id AS "ticketId", code FROM tickets WHERE event_id = $1 AND buyer_id IS NOT NULL',
    [eventId],
  )
  for (const { ticketId, code } of [sold, rows[0]]) {
    const ticket = { ticketId, code, eventId, status: 'pending', checkedIn: false }
    const path = `/tickets/${ticketId}`
    assert.deepEqual(await call('GET', path), { status: 200, body: ticket })
    assert.equal(await answerFromGateway(ticketId), 'confirmed')
    assert.deepEqual(await call('GET', path), { status: 200, body: { ...ticket, status: 'confirmed' } })
  }
})

test('a consulta mostra os cinco status, com checkedIn à parte', async () => {
  const eventId = await newEvent({ status: 'cancelled' })
  for (const status of ['pending', 'confirmed', 'declined', 'cancelled', 'refunded']) {
    const ticket = { ...(await insertTicket(eventId, status)), eventId, status }
    const path = `/tickets/${ticket.ticketId}`
    assert.deepEqual((await call('GET', path)).body, { ...ticket, checkedIn: false })
    await t.db.query('UPDATE tickets SET checked_in_at = now() WHERE id = $1', [ticket.ticketId])
    assert.deepEqual((await call('GET', path)).body, { ...ticket, checkedIn: true })
  }
})

test('F04-AC9: ingresso inexistente dá ticket_not_found', async () => {
  const eventId = await newEvent()
  const { ticketId } = await insertTicket(eventId, 'pending')
  for (const id of ['tkt_nada', eventId, 'x'.repeat(12000), '%00', `${ticketId}%00`, '%ZZ', '%FF', 'a%2Fb']) {
    const expected = { status: 404, body: { error: 'ticket_not_found' } }
    assert.deepEqual(await call('GET', `/tickets/${id}`), expected, id.slice(0, 40))
  }
})

test('F04-AC11 e X08: a vaga pendente na API fecha os dois canais, e a recusa a libera', async () => {
  const eventId = await newEvent({ capacity: 1 })
  const buyOnSite = () =>
    submit(`/eventos/${eventId}/comprar`, participant, { cardNumber: '4000000000000002' })

  const { body: sold } = await buy(eventId, { cardNumber: '4000000000000004' })
  assert.equal((await listed(eventId)).availableSeats, 0)
  assert.deepEqual(await buy(eventId), soldOut)
  const refused = await buyOnSite()
  assert.equal(refused.status, 409)
  assert.match(await refused.text(), /<h1>Ingressos esgotados<\/h1>/)

  assert.equal(await answerFromGateway(sold.ticketId), 'declined')
  assert.equal((await listed(eventId)).availableSeats, 1)
  assert.equal((await buyOnSite()).status, 303)
  assert.deepEqual(await buy(eventId), soldOut)

  const { rows } = await t.db.query(
    "SELECT id FROM tickets WHERE event_id = $1 AND status = 'pending'",
    [eventId],
  )
  assert.equal(await answerFromGateway(rows[0].id), 'declined')
  assert.equal((await buy(eventId)).status, 202)
})

test('erro inesperado dá 500 sem detalhe nas três rotas', async () => {
  const eventId = await newEvent()
  await t.db.query('ALTER TABLE tickets RENAME TO tickets_fora')
  try {
    const failure = { status: 500, body: { error: 'internal_error' } }
    assert.deepEqual(await call('GET', '/events'), failure)
    assert.deepEqual(await call('GET', '/tickets/tkt_nada'), failure)
    assert.deepEqual(await buy(eventId), failure)
  } finally {
    await t.db.query('ALTER TABLE tickets_fora RENAME TO tickets')
  }
})

test('o log traz o erro inesperado, mas nenhum trecho do cartão', async () => {
  const database = await createTestDatabase()
  const server = spawn(process.execPath, [fileURLToPath(new URL('../src/server.ts', import.meta.url))], {
    env: { ...process.env, DATABASE_URL: database.databaseUrl, PARTNER_API_KEY: KEY },
  })
  const exited = once(server, 'exit')
  let output = ''
  for (const stream of [server.stdout, server.stderr]) {
    stream.setEncoding('utf8').on('data', (chunk) => (output += chunk))
  }
  const api = 'http://127.0.0.1:3000/api/partner'
  const headers = { ...json, 'x-api-key': KEY }
  try {
    await until(() => {
      assert.equal(server.exitCode, null, output)
      return output.includes('Server listening')
    }, 'subida do servidor')

    const bodies = ['x4929777788886666', '{"cardNumber":x4929777788886666}', '{"cardNumber":"4929777788886666"']
    for (const [method, path] of [
      ['POST', '/events/evt_nada/purchases'],
      ['DELETE', '/tickets/tkt_nada'],
    ] as const) {
      for (const body of bodies) {
        const response = await fetch(`${api}${path}`, { method, headers, body })
        assert.equal(response.status, method === 'POST' ? 422 : 404)
        assert.doesNotMatch(await response.text(), /\d/)
      }
    }

    const db = createPool(database.databaseUrl)
    await db.query('ALTER TABLE tickets RENAME TO tickets_fora')
    await db.end()
    assert.equal((await fetch(`${api}/tickets/tkt_nada`, { headers })).status, 500)
  } finally {
    server.kill()
    await exited
    await database.drop()
  }

  const lines = output.trim().split('\n').map((line) => JSON.parse(line))
  assert.equal(lines.filter(({ res }) => res?.statusCode === 422).length, 3)
  assert.ok(lines.some(({ reqId, err }) => reqId && /tickets.* does not exist/.test(err?.message)))
  const texts = lines.map(({ time: _, responseTime: __, ...line }) => JSON.stringify(line))
  assert.doesNotMatch(texts.join('\n'), /49297777|77778888|88886666|not valid JSON/)
})

function buyOverHttp(eventId: string) {
  return fetch(`${t.url}/api/partner/events/${eventId}/purchases`, {
    method: 'POST',
    headers: { ...json, 'x-api-key': KEY },
    body: purchaseBody,
  })
}

async function assertRace(attempt: (eventId: string, index: number) => Promise<Response>) {
  for (let round = 1; round <= 10; round++) {
    const eventId = await newEvent({ capacity: 5 })
    const responses = await Promise.all(Array.from({ length: 30 }, (_, index) => attempt(eventId, index)))
    const count = (...statuses: number[]) =>
      responses.filter(({ status }) => statuses.includes(status)).length
    const { rows } = await t.db.query('SELECT id FROM tickets WHERE event_id = $1', [eventId])
    assert.deepEqual(
      { accepted: count(202, 303), soldOut: count(409), tickets: rows.length },
      { accepted: 5, soldOut: 25, tickets: 5 },
      `evento ${round}`,
    )
  }
}

test('corrida: 30 compras simultâneas pela API em lotação 5', () => assertRace(buyOverHttp))

test('corrida: 30 compras divididas entre vitrine e API em lotação 5', () =>
  assertRace((eventId, index) =>
    index % 2 === 0
      ? buyOverHttp(eventId)
      : submit(`/eventos/${eventId}/comprar`, participant, { cardNumber: APPROVED }),
  ))
