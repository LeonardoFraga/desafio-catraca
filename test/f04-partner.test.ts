import assert from 'node:assert/strict'
import { request as httpRequest } from 'node:http'
import { after, before, test } from 'node:test'
import { escapeMalformedPath } from '../src/partner/url.ts'
import { startTestApp, type TestApp } from './helpers.ts'

const KEY = 'chave-dos-testes'
const APPROVED = '4000000000000001'
const HOUR_MS = 3_600_000

let t: TestApp

before(async () => {
  t = await startTestApp({
    partnerApiKey: KEY,
    gatewayFastMs: [HOUR_MS, HOUR_MS],
    gatewaySlowMs: [HOUR_MS, HOUR_MS],
  })
})

after(() => t.close())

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
