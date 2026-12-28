import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { newId } from '../db/pool.ts'
import { checkIn, parseCode } from '../src/checkin/checkin.ts'
import { createEvent } from '../src/events/events.ts'
import { generateCode } from '../src/purchases/purchase.ts'
import { startTestApp, type TestApp } from './helpers.ts'

const HOUR_MS = 3_600_000
const STATUSES = ['pending', 'confirmed', 'declined', 'cancelled', 'refunded']

let t: TestApp
let organizerId: number
let organizer: string
let otherOrganizer: string
let participant: string

before(async () => {
  t = await startTestApp({ gatewayFastMs: [HOUR_MS, HOUR_MS], gatewaySlowMs: [HOUR_MS, HOUR_MS] })
  const { rows } = await t.db.query("SELECT id FROM users WHERE email = 'org.a@catraca.test'")
  organizerId = rows[0].id
  organizer = await t.login('org.a@catraca.test', 'organizador-a')
  otherOrganizer = await t.login('org.b@catraca.test', 'organizador-b')
  participant = await t.login('participante@catraca.test', 'participante-1')
})

after(() => t.close())

async function newEvent(status = 'published') {
  const id = await createEvent(t.db, organizerId, {
    name: 'Jazz no Porão',
    startsAt: new Date('2035-06-11T00:00:00Z'),
    venue: 'Bar do Zé',
    capacity: 20,
    priceCents: 10000,
  })
  await t.db.query('UPDATE events SET status = $2 WHERE id = $1', [id, status])
  return id
}

async function addTicket(eventId: string, status = 'confirmed', checkedInAt: Date | null = null) {
  const code = generateCode()
  await t.db.query(
    `INSERT INTO tickets (id, code, event_id, buyer_email, price_cents, status, checked_in_at)
     VALUES ($1, $2, $3, 'x@example.com', 10000, $4, $5)`,
    [newId('tkt'), code, eventId, status, checkedInAt],
  )
  return code
}

async function snapshot(eventId: string) {
  const events = await t.db.query('SELECT * FROM events WHERE id = $1', [eventId])
  const tickets = await t.db.query(
    'SELECT * FROM tickets WHERE event_id = $1 ORDER BY created_at, id',
    [eventId],
  )
  return { event: events.rows[0], tickets: tickets.rows }
}

const manage = (eventId: string) => `/organizador/eventos/${eventId}`

function open(url: string, cookie = organizer) {
  return t.app.inject({ url, headers: { cookie } })
}

function post(url: string, payload = '', cookie = organizer, headers: Record<string, string> = {}) {
  return t.app.inject({
    method: 'POST',
    url,
    headers: { cookie, 'content-type': 'application/x-www-form-urlencoded', ...headers },
    payload,
  })
}

function submit(eventId: string, code: string) {
  return post(`${manage(eventId)}/check-in`, new URLSearchParams({ code }).toString())
}

// o que aparece entre o título e o resumo do evento
function noticeOf(body: string) {
  return /<\/h1>\n([^]*?)\n<dl>/.exec(body)?.[1]
}

test('parseCode: ignora espaços e maiúsculas, e só aceita a forma de um código', () => {
  for (const typed of [
    'K7Q2M9XA',
    'k7q2m9xa',
    '  k7Q2 m9Xa ',
    '\tK7Q2M9XA\r\n',
    'K 7 Q 2 M 9 X A',
    'K7Q2\u00a0M9XA',
  ]) {
    assert.equal(parseCode(typed), 'K7Q2M9XA', JSON.stringify(typed))
  }
  for (const typed of [
    '',
    '   ',
    'K7Q2M9X',
    'K7Q2M9XAB',
    'A'.repeat(50_000),
    'ſ7Q2M9XA',
    'K7Q2M9X\0',
    'K7Q2-M9X',
    "K7Q2M9X'",
  ]) {
    assert.equal(parseCode(typed), null, JSON.stringify(typed.slice(0, 20)))
  }
})

test('F06-AC1: ingresso confirmado entra, e só a hora da entrada dele muda', async () => {
  const eventId = await newEvent()
  const code = await addTicket(eventId)
  await addTicket(eventId)
  const before = await snapshot(eventId)

  assert.equal(await checkIn(t.db, eventId, code), 'entrada-liberada')
  const { event, tickets } = await snapshot(eventId)
  const checkedInAt = tickets.find((ticket) => ticket.code === code).checked_in_at
  assert.ok(checkedInAt instanceof Date)
  assert.deepEqual(event, before.event)
  assert.deepEqual(
    tickets,
    before.tickets.map((ticket) =>
      ticket.code === code ? { ...ticket, checked_in_at: checkedInAt } : ticket,
    ),
  )
})

test('F06-AC2: o mesmo código de novo dá Ingresso já utilizado', async () => {
  const eventId = await newEvent()
  const code = await addTicket(eventId)
  assert.equal(await checkIn(t.db, eventId, code), 'entrada-liberada')
  const before = await snapshot(eventId)
  assert.equal(await checkIn(t.db, eventId, code), 'ja-utilizado')
  assert.deepEqual(await snapshot(eventId), before)
})

test('F06-AC3: ingresso que não está confirmado não entra, nem se já tinha entrado', async () => {
  const eventId = await newEvent()
  const codes = []
  for (const status of STATUSES.filter((status) => status !== 'confirmed')) {
    codes.push(await addTicket(eventId, status), await addTicket(eventId, status, new Date()))
  }
  const before = await snapshot(eventId)
  for (const code of codes) assert.equal(await checkIn(t.db, eventId, code), 'nao-confirmado')
  assert.deepEqual(await snapshot(eventId), before)
})

test('F06-AC4 e X07: código inexistente ou de outro evento não vale', async () => {
  const neighbour = await newEvent()
  const foreign = [await addTicket(neighbour), await addTicket(neighbour, 'pending')]
  const before = await snapshot(neighbour)
  for (const status of ['draft', 'published', 'cancelled']) {
    const eventId = await newEvent(status)
    for (const code of ['ZZZZZZZZ', ...foreign]) {
      assert.equal(await checkIn(t.db, eventId, code), 'invalido', `${status} ${code}`)
    }
  }
  assert.deepEqual(await snapshot(neighbour), before)
})

test('F06-AC5: em evento cancelado, todo ingresso do evento dá Evento cancelado', async () => {
  const eventId = await newEvent('cancelled')
  const codes = []
  for (const status of STATUSES) {
    codes.push(await addTicket(eventId, status), await addTicket(eventId, status, new Date()))
  }
  const before = await snapshot(eventId)
  for (const code of codes) assert.equal(await checkIn(t.db, eventId, code), 'evento-cancelado')
  assert.deepEqual(await snapshot(eventId), before)
})

test('F06-AC1 a AC5: a rota redireciona, e a gestão mostra a resposta e o código', async () => {
  const eventId = await newEvent()
  const cancelled = await newEvent('cancelled')
  const entering = await addTicket(eventId)
  for (const [id, code, outcome, message] of [
    [eventId, entering, 'entrada-liberada', '<p role="status"><strong>Entrada liberada</strong></p>'],
    [eventId, entering, 'ja-utilizado', '<p role="alert">Ingresso já utilizado</p>'],
    [eventId, await addTicket(eventId, 'pending'), 'nao-confirmado', '<p role="alert">Ingresso não confirmado</p>'],
    [eventId, 'ZZZZZZZZ', 'invalido', '<p role="alert">Ingresso inválido para este evento</p>'],
    [cancelled, await addTicket(cancelled, 'refunded'), 'evento-cancelado', '<p role="alert">Evento cancelado</p>'],
  ] as const) {
    const typed = ` ${code.slice(0, 4).toLowerCase()} ${code.slice(4)} `
    const { statusCode, headers: { location } } = await submit(id, typed)
    assert.equal(statusCode, 303)
    assert.equal(location, `${manage(id)}?checkin=${outcome}&codigo=${code}`)
    const page = await open(String(location))
    assert.equal(page.statusCode, 200)
    assert.equal(noticeOf(page.body), `${message}\n<p>Código informado: ${code}</p>`)
  }
})

test('F06-AC1: a gestão tem o formulário de check-in em toda situação', async () => {
  for (const status of ['draft', 'published', 'cancelled']) {
    const eventId = await newEvent(status)
    const { body } = await open(manage(eventId))
    assert.equal(noticeOf(body), '')
    assert.ok(
      body.includes(`<h2>Check-in</h2>
<form method="post" action="${manage(eventId)}/check-in" novalidate>
<label>Código do ingresso <input name="code" autocomplete="off"></label>
<button>Fazer check-in</button>
</form>`),
      status,
    )
    assert.doesNotMatch(body, /Evento cancelado|<script|\son\w+=/i)
  }
})

test('F06-AC4: envio que não traz um código é inválido, sem erro nem efeito', async () => {
  const eventId = await newEvent()
  const code = await addTicket(eventId)
  const before = await snapshot(eventId)
  for (const payload of [
    '',
    'code=',
    'code=+++',
    `codigo=${code}`,
    `code=${code}&code=${code}`,
    `code=${code}%00`,
    'code=%00',
    'code=%FF%FE',
    `code=${code}A`,
    `code=${'A'.repeat(50_000)}`,
  ]) {
    const response = await post(`${manage(eventId)}/check-in`, payload)
    const label = payload.slice(0, 40)
    assert.equal(response.statusCode, 303, label)
    assert.equal(response.headers.location, `${manage(eventId)}?checkin=invalido`, label)
  }
  const page = await open(`${manage(eventId)}?checkin=invalido`)
  assert.equal(noticeOf(page.body), '<p role="alert">Ingresso inválido para este evento</p>')
  assert.deepEqual(await snapshot(eventId), before)
})

test('recarregar a resposta não repete o check-in nem troca a mensagem', async () => {
  const eventId = await newEvent()
  const { headers: { location } } = await submit(eventId, await addTicket(eventId))
  const before = await snapshot(eventId)
  const pages = []
  for (let time = 0; time < 3; time++) pages.push((await open(String(location))).body)
  assert.match(noticeOf(pages[0] ?? '') ?? '', /Entrada liberada/)
  assert.deepEqual(new Set(pages).size, 1)
  assert.deepEqual(await snapshot(eventId), before)
})

test('endereço alterado não põe texto na página, e o aviso de outra ação prevalece', async () => {
  const eventId = await newEvent()
  for (const query of [
    'checkin=__proto__',
    'checkin=toString',
    'checkin=qualquer',
    'checkin=',
    'checkin=%00',
    'checkin=entrada-liberada&checkin=invalido',
    'codigo=K7Q2M9XA',
  ]) {
    const { statusCode, body } = await open(`${manage(eventId)}?${query}`)
    assert.deepEqual([statusCode, noticeOf(body)], [200, ''], query)
  }
  const { body } = await open(`${manage(eventId)}?checkin=invalido&codigo=%3Cb%3Eoi%3C%2Fb%3E`)
  assert.equal(noticeOf(body), '<p role="alert">Ingresso inválido para este evento</p>')

  const edition = await post(`${manage(eventId)}?checkin=entrada-liberada`, 'name=')
  assert.equal(edition.statusCode, 422)
  assert.equal(
    noticeOf(edition.body),
    '<p role="alert">Preencha nome, início, local, lotação e preço.</p>',
  )
})

test('F06-AC11 e X07: quem não é dono não vê o painel nem faz check-in', async () => {
  const eventId = await newEvent()
  const code = await addTicket(eventId)
  const before = await snapshot(eventId)
  const action = `${manage(eventId)}/check-in`
  const leak = new RegExp(`Jazz no Porão|Painel|Confirmados|Receita|R\\$|Entrada liberada|Ingresso |${code}`)

  for (const [cookie, status, title, location] of [
    [otherOrganizer, 404, 'Página não encontrada', undefined],
    [participant, 403, 'Acesso negado', undefined],
    ['', 303, undefined, '/entrar'],
  ] as const) {
    for (const response of [
      await open(manage(eventId), cookie),
      await open(`${manage(eventId)}?checkin=entrada-liberada&codigo=${code}`, cookie),
      await post(action, `code=${code}`, cookie),
    ]) {
      assert.equal(response.statusCode, status)
      assert.equal(/<h1>(.*)<\/h1>/.exec(response.body)?.[1], title)
      assert.equal(response.headers.location, location)
      assert.doesNotMatch(response.body, leak)
    }
  }
  const foreignOrigin = { origin: 'http://malicioso.example' }
  assert.equal((await post(action, `code=${code}`, organizer, foreignOrigin)).statusCode, 403)
  assert.equal((await open(action)).statusCode, 404)
  const missing = `${manage('evt_0000000000000000')}/check-in`
  assert.equal((await post(missing, `code=${code}`)).statusCode, 404)
  assert.deepEqual(await snapshot(eventId), before)
})
