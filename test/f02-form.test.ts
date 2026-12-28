import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import { eventForm, parseEvent, readEventForm, toTypedEvent } from '../src/events/form.ts'
import {
  formatDateTime,
  formatReais,
  parseLocalInput,
  parseReais,
  toLocalInput,
} from '../src/events/format.ts'

const typed = {
  name: 'Jazz no Porão',
  startsAt: '2035-06-10T21:00',
  venue: 'Bar do Zé',
  capacity: '5',
  price: '100,00',
}
const errorOf = (changes: Partial<typeof typed>) => parseEvent({ ...typed, ...changes }).error

const originalTimeZone = process.env.TZ
afterEach(() => {
  if (originalTimeZone === undefined) delete process.env.TZ
  else process.env.TZ = originalTimeZone
})

test('F02-AC1: cada forma aceita de preço vira o valor certo em centavos', () => {
  for (const [text, cents] of [
    ['100', 10000],
    ['100,00', 10000],
    ['100,5', 10050],
    ['1.234,56', 123456],
    ['1.234', 123400],
    ['1.234.567,8', 123456780],
    ['1234,56', 123456],
    ['100.00', 10000],
    ['100.5', 10050],
    ['R$ 100,00', 10000],
    ['R$100', 10000],
    ['0,01', 1],
    ['0,29', 29],
    ['1,15', 115],
    ['21.474.836,47', 2147483647],
  ] as const) {
    assert.equal(parseReais(text), cents, text)
    assert.equal(errorOf({ price: text }), undefined, text)
  }
})

test('F02-AC2: preço inválido, zero, negativo ou acima do máximo é recusado', () => {
  const invalid = 'O preço precisa ser maior que zero, como 100,00 ou 1.234,56.'
  for (const price of [
    '0', '0,00', '-5', 'abc', '100,999', '1,234.56', '1.23,45', '0.500', '1234.567', '1e3',
    '100,', ',50', 'R$', '1 000', 'Infinity',
  ]) {
    assert.equal(errorOf({ price }), invalid, price)
  }
  for (const price of ['21.474.836,48', '9'.repeat(23), '9'.repeat(400)]) {
    assert.equal(errorOf({ price }), 'O preço máximo é R$ 21.474.836,47.', price)
  }
})

test('F02-AC2: lotação só aceita inteiro de 1 a 2.147.483.647', () => {
  for (const capacity of ['0', '-1', '+1', '1.5', '2,5', '1.000', '1e3', '0x10', 'abc']) {
    assert.equal(errorOf({ capacity }), 'A lotação precisa ser um número inteiro, no mínimo 1.', capacity)
  }
  for (const capacity of ['2147483648', '9'.repeat(400)]) {
    assert.equal(errorOf({ capacity }), 'A lotação máxima é 2.147.483.647.', capacity)
  }
  assert.equal(parseEvent({ ...typed, capacity: '1' }).input?.capacity, 1)
  assert.equal(parseEvent({ ...typed, capacity: '2147483647' }).input?.capacity, 2147483647)
})

test('F02-AC2: campo faltando, em branco ou repetido conta como vazio', () => {
  const message = 'Preencha nome, início, local, lotação e preço.'
  for (const field of Object.keys(typed)) {
    for (const value of [undefined, '  ', ['a', 'b'], 'a\0']) {
      assert.equal(parseEvent(readEventForm({ ...typed, [field]: value })).error, message, field)
    }
  }
  assert.equal(parseEvent(readEventForm(undefined)).error, message)
  assert.equal(parseEvent(readEventForm({ ...typed, name: '  Jazz  ' })).input?.name, 'Jazz')
})

test('a primeira regra que falha, na ordem do formulário, define a mensagem', () => {
  const allWrong = { startsAt: 'x', capacity: '0', price: '0' }
  assert.match(errorOf({ ...allWrong, venue: '' }) ?? '', /^Preencha/)
  assert.match(errorOf(allWrong) ?? '', /^Data e hora/)
  assert.match(errorOf({ ...allWrong, startsAt: '2020-01-01T10:00' }) ?? '', /^O início/)
  assert.match(errorOf({ ...allWrong, startsAt: typed.startsAt }) ?? '', /^A lotação/)
})

test('F02-AC3: início no passado ou no minuto atual é recusado', () => {
  const now = Date.now()
  for (const startsAt of [
    toLocalInput(new Date(now)),
    toLocalInput(new Date(now - 60_000)),
    '2020-01-01T10:00',
    '2018-12-01T10:00',
    '1900-01-01T10:00',
  ]) {
    assert.equal(errorOf({ startsAt }), 'O início precisa estar no futuro.', startsAt)
  }
  assert.equal(errorOf({ startsAt: toLocalInput(new Date(now + 120_000)) }), undefined)
})

test('data que não existe ou fora do formato é recusada', () => {
  for (const startsAt of [
    '2035-02-30T10:00', '2035-02-29T10:00', '2035-13-01T10:00', '2035-06-10T24:00',
    '2035-06-10T21:60', '2035-06-10', '2035-06-10 21:00', '2035-06-10T21:00:30',
    '2035-06-10T21:00Z', '12035-06-10T21:00', 'amanha',
  ]) {
    assert.equal(errorOf({ startsAt }), 'Data e hora de início inválidas.', startsAt)
  }
  assert.equal(errorOf({ startsAt: '2036-02-29T10:00' }), undefined)
  assert.equal(errorOf({ startsAt: '2035-06-10T21:00:00' }), undefined)
})

test('a data vai e volta igual em qualquer fuso do processo', () => {
  for (const zone of ['UTC', 'America/Sao_Paulo', 'America/New_York', 'Asia/Tokyo']) {
    process.env.TZ = zone
    const date = parseLocalInput('2026-12-05T21:00')
    assert.ok(date)
    assert.equal(date.toISOString(), '2026-12-06T00:00:00.000Z', zone)
    assert.equal(toLocalInput(date), '2026-12-05T21:00', zone)
    assert.equal(formatDateTime(date), '05/12/2026, 21:00', zone)
    assert.equal(toLocalInput(new Date('2035-07-01T03:00:00Z')), '2035-07-01T00:00', zone)
  }
})

test('reais saem com espaço comum e duas casas', () => {
  assert.equal(formatReais(35000), 'R$\u0020350,00')
  assert.equal(formatReais(123456), 'R$ 1.234,56')
  assert.equal(formatReais(1), 'R$ 0,01')
  assert.equal(formatReais(0), 'R$ 0,00')
  assert.equal(formatReais(2147483647), 'R$ 21.474.836,47')
})

test('os valores de um evento voltam ao formulário e são lidos iguais', () => {
  const input = {
    name: 'Jazz & "Blues"',
    startsAt: new Date('2035-06-11T00:00:00Z'),
    venue: 'Bar do Zé',
    capacity: 2147483647,
    priceCents: 123456,
  }
  assert.deepEqual(parseEvent(toTypedEvent(input)).input, input)
  const form = eventForm('/x', 'Salvar', toTypedEvent(input)).toString()
  assert.ok(form.includes('name="price" inputmode="decimal" value="1.234,56"'))
  assert.ok(form.includes('value="Jazz &amp; &quot;Blues&quot;"'))
})
