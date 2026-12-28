import assert from 'node:assert/strict'
import { randomInt } from 'node:crypto'
import { after, before, test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import { withTransaction } from '../db/pool.ts'
import { cancelEvent } from '../src/cancellation/cancel.ts'
import { createEvent, findEventWithSeats } from '../src/events/events.ts'
import { deliverCharge } from '../src/gateway/charges.ts'
import { generateCode } from '../src/purchases/purchase.ts'
import { startTestApp, type TestApp } from './helpers.ts'

let t: TestApp
let organizerId: number
let organizer: string
let otherOrganizer: string
let participant: string

before(async () => {
  t = await startTestApp({ gatewayFastMs: [600000, 600000], gatewaySlowMs: [600000, 600000] })
  const { rows } = await t.db.query("SELECT id FROM users WHERE email = 'org.a@catraca.test'")
  organizerId = rows[0].id
  organizer = await t.login('org.a@catraca.test', 'organizador-a')
  otherOrganizer = await t.login('org.b@catraca.test', 'organizador-b')
  participant = await t.login('participante@catraca.test', 'participante-1')
})

after(() => t.close())

const manage = (eventId: string) => `/organizador/eventos/${eventId}`

function open(url: string, cookie = '') {
  return t.app.inject({ url, headers: { cookie } })
}

async function send(
  url: string,
  cookie: string,
  fields: Record<string, string> = {},
  headers: Record<string, string> = {},
) {
  const response = await t.app.inject({
    method: 'POST',
    url,
    headers: { cookie, 'content-type': 'application/x-www-form-urlencoded', ...headers },
    payload: new URLSearchParams(fields).toString(),
  })
  const { statusCode, headers: { location }, body } = response
  return { ...outcomeOf(statusCode, body), location, body }
}

function outcomeOf(status: number, body: string) {
  return {
    status,
    title: /<h1>(.*)<\/h1>/.exec(body)?.[1],
    alert: /<p role="alert">(.*)<\/p>/.exec(body)?.[1],
  }
}

async function newEvent(status = 'published', name = 'Jazz no Porão') {
  const id = await createEvent(t.db, organizerId, {
    name,
    startsAt: new Date('2035-06-11T00:00:00Z'),
    venue: 'Bar do Zé',
    capacity: 100,
    priceCents: 10000,
  })
  await t.db.query('UPDATE events SET status = $2 WHERE id = $1', [id, status])
  return id
}

async function addTicket(eventId: string, status: string, checkedInAt: Date | null = null) {
  const code = generateCode()
  await t.db.query(
    `WITH ticket AS (
       INSERT INTO tickets (id, code, event_id, buyer_email, price_cents, status, checked_in_at)
       VALUES ($1, $2, $3, 'x@example.com', 10000, $4, $5) RETURNING id
     )
     INSERT INTO gateway_charges (ticket_id, outcome, respond_at)
     SELECT id, 'approved', now() + interval '1 hour' FROM ticket`,
    [`tkt_${code}`, code, eventId, status, checkedInAt],
  )
}

const edition = {
  name: 'Editado',
  startsAt: '2036-01-02T20:00',
  venue: 'Outro bar',
  capacity: '50',
  price: '150,00',
}

function buy(eventId: string, cardNumber: string) {
  return send(`/eventos/${eventId}/comprar`, participant, { cardNumber })
}

async function respond(eventId: string) {
  for (const { id, outcome } of await ticketsOf(eventId)) {
    await deliverCharge(t.db, { ticketId: id, eventId, outcome })
  }
}

async function until(condition: () => Promise<boolean>, what: string) {
  const deadline = performance.now() + 15_000
  while (!(await condition())) {
    if (performance.now() > deadline) assert.fail(`não aconteceu a tempo: ${what}`)
    await sleep(20)
  }
}

async function storedEvent(eventId: string) {
  const { rows } = await t.db.query('SELECT * FROM events WHERE id = $1', [eventId])
  return rows[0]
}

async function ticketsOf(eventId: string) {
  const { rows } = await t.db.query(
    `SELECT * FROM tickets JOIN gateway_charges ON ticket_id = id
     WHERE event_id = $1 ORDER BY created_at, id`,
    [eventId],
  )
  return rows
}

async function snapshot(eventId: string) {
  return { event: await storedEvent(eventId), tickets: await ticketsOf(eventId) }
}

const finalStatus: Record<string, string> = {
  pending: 'cancelled',
  confirmed: 'refunded',
  declined: 'declined',
  cancelled: 'cancelled',
  refunded: 'refunded',
}

test('F05-AC3: cancelar acerta cada ingresso do evento e só muda o status', async () => {
  const eventId = await newEvent()
  const neighbour = await newEvent()
  for (const id of [eventId, neighbour]) {
    for (const status of Object.keys(finalStatus)) await addTicket(id, status)
    await addTicket(id, 'confirmed', new Date('2035-06-11T00:30:00Z'))
  }
  const before = await snapshot(eventId)
  const untouched = await snapshot(neighbour)

  assert.equal(await cancelEvent(t.db, eventId), null)
  assert.deepEqual(await snapshot(eventId), {
    event: { ...before.event, status: 'cancelled' },
    tickets: before.tickets.map((ticket) => ({ ...ticket, status: finalStatus[ticket.status] })),
  })
  assert.deepEqual(await snapshot(neighbour), untouched)
})

test('F05-AC1 e AC4: rascunho e evento já cancelado são recusados sem gravar nada', async () => {
  for (const [status, message] of [
    ['draft', 'Só um evento publicado pode ser cancelado.'],
    ['cancelled', 'Este evento já foi cancelado.'],
  ] as const) {
    const eventId = await newEvent(status)
    await addTicket(eventId, 'pending')
    await addTicket(eventId, 'confirmed')
    const before = await snapshot(eventId)
    assert.equal(await cancelEvent(t.db, eventId), message)
    assert.deepEqual(await snapshot(eventId), before)
  }
})

test('F05-AC1 e AC4: o dono cancela uma vez; rascunho e segundo envio recebem 409', async () => {
  const eventId = await newEvent()
  const accepted = await send(`${manage(eventId)}/cancelar`, organizer)
  assert.deepEqual([accepted.status, accepted.location], [303, manage(eventId)])
  assert.equal((await storedEvent(eventId)).status, 'cancelled')

  for (const [id, message] of [
    [await newEvent('draft'), 'Só um evento publicado pode ser cancelado.'],
    [eventId, 'Este evento já foi cancelado.'],
  ] as const) {
    const before = await snapshot(id)
    const { status, title, alert } = await send(`${manage(id)}/cancelar`, organizer)
    assert.deepEqual({ status, title, alert }, { status: 409, title: 'Jazz no Porão', alert: message })
    assert.deepEqual(await snapshot(id), before)
  }
})

test('F05-AC8 e X06: só o dono cancela, e quem não é não recebe dado do evento', async () => {
  const eventId = await newEvent()
  await addTicket(eventId, 'confirmed')
  const before = await snapshot(eventId)
  const url = `${manage(eventId)}/cancelar`
  const missing = await send(`${manage('evt_0000000000000000')}/cancelar`, otherOrganizer)

  for (const [cookie, status, title, location] of [
    [otherOrganizer, 404, 'Página não encontrada', undefined],
    [participant, 403, 'Acesso negado', undefined],
    ['', 303, undefined, '/entrar'],
  ] as const) {
    const refused = await send(url, cookie)
    assert.deepEqual([refused.status, refused.title, refused.location], [status, title, location])
    assert.doesNotMatch(refused.body, /Jazz no Porão/)
  }
  assert.deepEqual(await send(url, otherOrganizer), missing)
  assert.equal((await send(url, organizer, {}, { origin: 'http://malicioso.example' })).status, 403)
  assert.equal((await open(url, organizer)).statusCode, 404)
  assert.deepEqual(await snapshot(eventId), before)
})

test('F05-AC1 e AC4: a gestão só oferece o cancelamento em evento publicado', async () => {
  const page = async (eventId: string) => (await open(manage(eventId), organizer)).body
  const buttonsOf = (body: string) =>
    [...body.matchAll(/<button>(.*?)<\/button>/g)].map(([, label]) => label)

  const draft = await page(await newEvent('draft'))
  assert.deepEqual(buttonsOf(draft), ['Sair', 'Publicar evento', 'Salvar alterações'])

  const eventId = await newEvent()
  const published = await page(eventId)
  assert.deepEqual(buttonsOf(published), ['Sair', 'Cancelar evento', 'Salvar alterações'])
  const form = new RegExp(`<form method="post" action="${manage(eventId)}/cancelar">([^]*?)</form>`)
  assert.match(
    form.exec(published)?.[1] ?? '',
    /^\s*<p>Esta ação não pode ser desfeita\. .*estornados.*cancelados\.<\/p>\s*<button>Cancelar evento<\/button>\s*$/,
  )
  assert.doesNotMatch(published, /<script|\son\w+=/i)

  await send(`${manage(eventId)}/cancelar`, organizer)
  const again = await send(`${manage(eventId)}/cancelar`, organizer)
  for (const cancelled of [await page(eventId), again.body]) {
    assert.match(cancelled, /<dt>Situação<\/dt><dd>Cancelado<\/dd>/)
    assert.match(cancelled, /<dt>Vagas disponíveis<\/dt><dd>0<\/dd>/)
    assert.deepEqual(buttonsOf(cancelled), ['Sair'])
    assert.doesNotMatch(cancelled, /Evento cancelado/)
  }
})

test('F05-AC2, AC6, AC7 e X06: fora da vitrine, sem compra, e os ingressos seguem na conta', async () => {
  const name = 'Festival da Lapa'
  const eventId = await newEvent('published', name)
  const onSale = async () => (await open('/')).body.includes(`id="${eventId}"`)
  const myStatuses = async () => {
    const { body } = await open('/meus-ingressos', participant)
    return [...body.matchAll(new RegExp(`<td>${name}</td><td>(.*?)</td>`, 'g'))].map(([, status]) => status)
  }
  await buy(eventId, '4000000000000001')
  await buy(eventId, '4000000000000002')
  await respond(eventId)
  await buy(eventId, '4000000000000003')
  assert.deepEqual(await myStatuses(), ['pendente', 'recusado', 'confirmado'])
  assert.equal(await onSale(), true)

  assert.equal((await send(`${manage(eventId)}/cancelar`, organizer)).status, 303)
  assert.equal(await onSale(), false)
  assert.deepEqual(await myStatuses(), ['cancelado', 'recusado', 'estornado'])
  assert.equal((await findEventWithSeats(t.db, eventId))?.availableSeats, 0)

  const before = await snapshot(eventId)
  const refused = await buy(eventId, '4000000000000001')
  assert.deepEqual([refused.status, refused.title], [404, 'Evento indisponível'])
  assert.deepEqual(await snapshot(eventId), before)
})

test('F05-AC4 e X06: editar e publicar evento cancelado são recusados sem efeito', async () => {
  const eventId = await newEvent()
  await addTicket(eventId, 'confirmed')
  await send(`${manage(eventId)}/cancelar`, organizer)
  const before = await snapshot(eventId)
  for (const [url, message] of [
    [manage(eventId), 'Este evento foi cancelado e não pode mais ser editado.'],
    [`${manage(eventId)}/publicar`, 'Este evento foi cancelado e não pode ser publicado.'],
  ] as const) {
    const { status, title, alert } = await send(url, organizer, edition)
    assert.deepEqual({ status, title, alert }, { status: 409, title: 'Jazz no Porão', alert: message })
    assert.deepEqual(await snapshot(eventId), before)
  }
})

for (const restarts of [false, true]) {
  const title = `F05-AC5 e X09: a resposta que chega depois não muda nada${restarts ? ', com reinício' : ''}`
  test(title, async (context) => {
    const own = await startTestApp({ gatewaySlowMs: [3000, 3000] })
    context.after(() => own.close())
    const seller = await own.login('org.a@catraca.test', 'organizador-a')
    const buyer = await own.login('participante@catraca.test', 'participante-1')
    const post = (url: string, cookie: string, payload = {}) =>
      own.app.inject({ method: 'POST', url, headers: { cookie }, payload })
    const created = await post('/organizador/eventos/novo', seller, edition)
    const url = String(created.headers.location)
    await post(`${url}/publicar`, seller)
    const purchase = async (ending: string) => {
      const { statusCode } = await post(`/eventos/${url.split('/').at(-1)}/comprar`, buyer, {
        cardNumber: `400000000000${ending}`,
      })
      assert.equal(statusCode, 303)
    }
    const read = async () => {
      const { rows } = await own.db.query(
        `SELECT status, delivered_at AS "deliveredAt"
         FROM tickets JOIN gateway_charges ON ticket_id = id ORDER BY created_at`,
      )
      return { statuses: rows.map(({ status }) => status), delivered: rows.map(({ deliveredAt }) => deliveredAt) }
    }

    await purchase('0001')
    await until(async () => (await read()).statuses[0] === 'confirmed', 'primeira confirmação')
    await purchase('0003')
    await purchase('0004')
    assert.equal((await post(`${url}/cancelar`, seller)).statusCode, 303)

    const expected = ['refunded', 'cancelled', 'cancelled']
    assert.deepEqual((await read()).statuses, expected)
    if (restarts) await own.restart()
    assert.deepEqual((await read()).delivered.slice(1), [null, null])
    await until(async () => (await read()).delivered.every(Boolean), 'entrega das respostas')
    assert.deepEqual((await read()).statuses, expected)
  })
}

async function sendOverHttp(url: string, cookie: string, fields: Record<string, string> = {}) {
  const response = await fetch(`${t.url}${url}`, {
    method: 'POST',
    redirect: 'manual',
    headers: { cookie },
    body: new URLSearchParams(fields),
  })
  return outcomeOf(response.status, await response.text())
}

const cancelling = (eventId: string) => () => sendOverHttp(`${manage(eventId)}/cancelar`, organizer)
const editing = (eventId: string) => () => sendOverHttp(manage(eventId), organizer, edition)
const buying = (eventId: string) => () =>
  sendOverHttp(`/eventos/${eventId}/comprar`, participant, { cardNumber: '4000000000000001' })

function waitForLocks(waiting: number) {
  return until(async () => {
    const { rows } = await t.db.query(
      `SELECT 1 FROM pg_stat_activity
       WHERE datname = current_database() AND wait_event_type = 'Lock'`,
    )
    return rows.length >= waiting
  }, `${waiting} conexões esperando a trava`)
}

async function inOrder<A, B>(eventId: string, first: () => Promise<A>, second: () => Promise<B>) {
  const { pending } = await withTransaction(t.db, async (tx) => {
    await tx.query('SELECT 1 FROM events WHERE id = $1 FOR UPDATE', [eventId])
    const a = first()
    await waitForLocks(1)
    const b = second()
    await waitForLocks(2)
    return { pending: [a, b] as const }
  })
  return Promise.all(pending)
}

async function statusesOf(eventId: string) {
  return (await ticketsOf(eventId)).map(({ status }) => status)
}

test('corrida: compra e cancelamento, nas duas ordens', async () => {
  const bought = await newEvent()
  const [purchase, cancellation] = await inOrder(bought, buying(bought), cancelling(bought))
  assert.deepEqual([purchase.status, cancellation.status], [303, 303])
  assert.deepEqual(await statusesOf(bought), ['cancelled'])

  const cancelled = await newEvent()
  const [first, refused] = await inOrder(cancelled, cancelling(cancelled), buying(cancelled))
  assert.deepEqual([first.status, refused.status], [303, 404])
  assert.deepEqual(await statusesOf(cancelled), [])
})

test('corrida: resposta do gateway e cancelamento, nas duas ordens', async () => {
  for (const [cardNumber, answeredFirst] of [
    ['4000000000000001', 'refunded'],
    ['4000000000000002', 'declined'],
  ] as const) {
    for (const cancelsFirst of [false, true]) {
      const eventId = await newEvent()
      await buy(eventId, cardNumber)
      const answering = () => respond(eventId)
      const cancel = cancelling(eventId)
      await (cancelsFirst ? inOrder(eventId, cancel, answering) : inOrder(eventId, answering, cancel))

      const { event, tickets: [ticket] } = await snapshot(eventId)
      assert.equal(event.status, 'cancelled')
      assert.equal(ticket.status, cancelsFirst ? 'cancelled' : answeredFirst)
      assert.ok(ticket.delivered_at)
    }
  }
})

test('corrida: edição e cancelamento, nas duas ordens', async () => {
  const edited = await newEvent()
  const [edit, cancellation] = await inOrder(edited, editing(edited), cancelling(edited))
  assert.deepEqual([edit.status, cancellation.status], [303, 303])
  const { name, status, capacity, price_cents } = await storedEvent(edited)
  assert.deepEqual([name, status, capacity, price_cents], ['Editado', 'cancelled', 50, 15000])

  const cancelled = await newEvent()
  const before = await storedEvent(cancelled)
  const [first, refused] = await inOrder(cancelled, cancelling(cancelled), editing(cancelled))
  assert.deepEqual([first.status, refused.status], [303, 409])
  assert.deepEqual(await storedEvent(cancelled), { ...before, status: 'cancelled' })
})

test('corrida: dois cancelamentos, só o primeiro vale', async () => {
  const eventId = await newEvent()
  await addTicket(eventId, 'confirmed')
  await addTicket(eventId, 'pending')
  const [first, second] = await inOrder(eventId, cancelling(eventId), cancelling(eventId))
  assert.equal(first.status, 303)
  assert.deepEqual([second.status, second.alert], [409, 'Este evento já foi cancelado.'])
  assert.deepEqual(await statusesOf(eventId), ['refunded', 'cancelled'])
})

test('corrida: compras e cancelamento simultâneos em 10 eventos', async () => {
  for (let round = 1; round <= 10; round++) {
    const eventId = await newEvent()
    const cancelAt = randomInt(1, 21)
    const statuses: number[] = []
    let cancellation: ReturnType<typeof sendOverHttp> | undefined
    await Promise.all(
      Array.from({ length: 10 }, async () => {
        for (let purchase = 0; purchase < 3; purchase++) {
          statuses.push((await buying(eventId)()).status)
          if (statuses.length === cancelAt) cancellation = cancelling(eventId)()
        }
      }),
    )
    const label = `evento ${round}, cancelado na resposta ${cancelAt}`
    assert.equal((await cancellation)?.status, 303, label)
    const accepted = statuses.filter((status) => status === 303)
    const refused = statuses.filter((status) => status === 404)
    assert.equal(accepted.length + refused.length, 30, label)
    assert.deepEqual(await statusesOf(eventId), accepted.map(() => 'cancelled'), label)
  }
})
