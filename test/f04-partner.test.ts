import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { request as httpRequest } from 'node:http'
import { after, before, test } from 'node:test'
import { createEvent } from '../src/events/events.ts'
import { escapeMalformedPath } from '../src/partner/url.ts'
import { startTestApp, type TestApp } from './helpers.ts'

const KEY = 'chave-dos-testes'
const APPROVED = '4000000000000001'
const HOUR_MS = 3_600_000

let t: TestApp
let organizerId: number
let organizer: string

before(async () => {
  t = await startTestApp({
    partnerApiKey: KEY,
    gatewayFastMs: [HOUR_MS, HOUR_MS],
    gatewaySlowMs: [HOUR_MS, HOUR_MS],
  })
  const { rows } = await t.db.query("SELECT id FROM users WHERE email = 'org.a@catraca.test'")
  organizerId = rows[0].id
  organizer = await t.login('org.a@catraca.test', 'organizador-a')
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
  const soldOut = await newEvent({ name: 'Lotado', capacity: 1 })
  await newEvent({ status: 'draft' })
  await newEvent({ status: 'cancelled' })
  for (const status of ['pending', 'confirmed', 'declined', 'cancelled', 'refunded']) {
    await insertTicket(open, status)
  }
  await insertTicket(soldOut, 'confirmed')

  const common = { startsAt: '2035-06-10T21:00:00-03:00', priceCents: 10000 }
  const { status, body } = await call('GET', '/events?x=%ZZ')
  assert.equal(status, 200)
  assert.equal(body.length, 2)
  assert.deepEqual(await listed(open), { id: open, name: 'Jazz no Porão', ...common, availableSeats: 4 })
  assert.deepEqual(await listed(soldOut), { id: soldOut, name: 'Lotado', ...common, availableSeats: 0 })
})
