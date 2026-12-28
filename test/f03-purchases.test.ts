import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseCard } from '../src/gateway/card.ts'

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
