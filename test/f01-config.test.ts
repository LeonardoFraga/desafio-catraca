import assert from 'node:assert/strict'
import { test } from 'node:test'
import { loadConfig } from '../src/config.ts'

const DATABASE_URL = 'postgres://localhost/x'

test('sem configuração valem os padrões do produto', () => {
  assert.deepEqual(loadConfig({ DATABASE_URL, PARTNER_API_KEY: '' }), {
    databaseUrl: DATABASE_URL,
    partnerApiKey: 'catraca-parceiro-dev',
    gatewayFastMs: [2000, 4000],
    gatewaySlowMs: [31000, 38000],
  })
})

test('a chave de parceiro pode ser trocada pelo ambiente', () => {
  assert.equal(loadConfig({ DATABASE_URL, PARTNER_API_KEY: 'outra' }).partnerApiKey, 'outra')
})

test('os tempos do gateway só mudam em ambiente de teste', () => {
  const env = { DATABASE_URL, GATEWAY_FAST_MS: '1-2', GATEWAY_SLOW_MS: '3-4' }
  assert.deepEqual(loadConfig(env).gatewayFastMs, [2000, 4000])
  assert.deepEqual(loadConfig({ ...env, NODE_ENV: 'production' }).gatewaySlowMs, [31000, 38000])
  assert.deepEqual(loadConfig({ ...env, NODE_ENV: 'test' }).gatewayFastMs, [1, 2])
  assert.deepEqual(loadConfig({ ...env, NODE_ENV: 'test' }).gatewaySlowMs, [3, 4])
})

test('configuração inválida impede o início', () => {
  assert.throws(() => loadConfig({}), /DATABASE_URL/)
  for (const value of ['', 'abc', '100', '200-100', '-1-5', '1.5-2']) {
    assert.throws(
      () => loadConfig({ DATABASE_URL, NODE_ENV: 'test', GATEWAY_FAST_MS: value }),
      /GATEWAY_FAST_MS/,
      value,
    )
  }
})
