import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { after, before, test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import { withTransaction } from '../db/pool.ts'
import {
  availableSeats,
  countOccupiedSeats,
  createEvent,
  findEventWithSeats,
  listEventsOnSale,
  lockEvent,
} from '../src/events/events.ts'
import { startTestApp, type TestApp } from './helpers.ts'

const valid = {
  name: 'Jazz no Porão',
  startsAt: '2035-06-10T21:00',
  venue: 'Bar do Zé',
  capacity: '5',
  price: '100,00',
}

let t: TestApp
let organizerId: number
let organizerA: string
let organizerB: string
let participant: string

before(async () => {
  t = await startTestApp()
  const { rows } = await t.db.query("SELECT id FROM users WHERE email = 'org.a@catraca.test'")
  organizerId = rows[0].id
  organizerA = await t.login('org.a@catraca.test', 'organizador-a')
  organizerB = await t.login('org.b@catraca.test', 'organizador-b')
  participant = await t.login('participante@catraca.test', 'participante-1')
})

after(() => t.close())

const manage = (id: string) => `/organizador/eventos/${id}`
const missing = manage('evt_0000000000000000')

function open(url: string, cookie = '') {
  return t.app.inject({ url, headers: { cookie } })
}

function send(url: string, cookie = '', fields: Record<string, string> = {}) {
  return t.app.inject({
    method: 'POST',
    url,
    headers: { cookie, 'content-type': 'application/x-www-form-urlencoded' },
    payload: new URLSearchParams(fields).toString(),
  })
}

const alertOf = (body: string) => /<p role="alert">(.*)<\/p>/.exec(body)?.[1]

function summaryOf(body: string) {
  const pairs = body.matchAll(/<dt>(.*)<\/dt><dd>(.*)<\/dd>/g)
  return Object.fromEntries([...pairs].map(([, label, value]) => [label, value]))
}

async function storefrontItem(id: string) {
  const { body } = await open('/')
  return new RegExp(`<li id="${id}">([^]*?)</li>`).exec(body)?.[1]
}

async function stored(id: string) {
  const { rows } = await t.db.query('SELECT * FROM events WHERE id = $1', [id])
  return rows[0]
}

async function newEvent(changes: { name?: string; capacity?: number; status?: string } = {}) {
  const id = await createEvent(t.db, organizerId, {
    name: changes.name ?? valid.name,
    startsAt: new Date('2035-06-11T00:00:00Z'),
    venue: valid.venue,
    capacity: changes.capacity ?? 5,
    priceCents: 10000,
  })
  if (changes.status) {
    await t.db.query('UPDATE events SET status = $2 WHERE id = $1', [id, changes.status])
  }
  return id
}

async function addTickets(eventId: string, ...statuses: string[]) {
  for (const status of statuses) {
    const code = randomBytes(4).toString('hex').toUpperCase()
    await t.db.query(
      `INSERT INTO tickets (id, code, event_id, buyer_email, price_cents, status)
       VALUES ($1, $2, $3, 'x@example.com', 10000, $4)`,
      [`tkt_${code}`, code, eventId, status],
    )
  }
}

test('a vitrine sem eventos diz que não há nada à venda', async () => {
  assert.match((await open('/')).body, /<p>Nenhum evento à venda\.<\/p>/)
})

test('F02-AC7: só pendentes e confirmados ocupam vaga, e cancelado tem zero', async () => {
  const id = await newEvent({ capacity: 10, status: 'published' })
  await addTickets(id, 'pending', 'confirmed', 'declined', 'cancelled', 'refunded')
  await addTickets(await newEvent(), 'pending', 'confirmed')

  assert.strictEqual(await countOccupiedSeats(t.db, id), 2)
  assert.strictEqual((await findEventWithSeats(t.db, id))?.availableSeats, 8)
  const onSale = await listEventsOnSale(t.db)
  assert.strictEqual(onSale.find((event) => event.id === id)?.availableSeats, 8)

  await t.db.query("UPDATE events SET status = 'cancelled' WHERE id = $1", [id])
  assert.strictEqual((await findEventWithSeats(t.db, id))?.availableSeats, 0)
  assert.strictEqual(availableSeats({ status: 'cancelled', capacity: 10 }, 2), 0)
})

test('a trava devolve o evento, ou null se ele não existe', async () => {
  const id = await newEvent()
  await withTransaction(t.db, async (tx) => {
    assert.deepEqual(await lockEvent(tx, id), {
      id,
      organizerId,
      name: valid.name,
      venue: valid.venue,
      startsAt: new Date('2035-06-11T00:00:00Z'),
      capacity: 5,
      priceCents: 10000,
      status: 'draft',
    })
    assert.equal(await lockEvent(tx, 'evt_0000000000000000'), null)
  })
})

test('F02-AC1: o evento nasce rascunho do organizador logado e abre na gestão', async () => {
  const empty = await open('/organizador', organizerB)
  assert.match(empty.body, /Você ainda não tem eventos\./)

  const response = await send('/organizador/eventos/novo', organizerA, {
    ...valid,
    name: 'Criado pela tela',
    status: 'published',
    organizerId: '999',
  })
  assert.equal(response.statusCode, 303)
  const location = response.headers.location as string
  assert.match(location, /^\/organizador\/eventos\/evt_[0-9a-f]{16}$/)

  const event = await stored(location.split('/').at(-1) as string)
  assert.equal(event.organizer_id, organizerId)
  assert.equal(event.status, 'draft')
  assert.equal(event.starts_at.toISOString(), '2035-06-11T00:00:00.000Z')
  assert.deepEqual([event.venue, event.capacity, event.price_cents], ['Bar do Zé', 5, 10000])

  const page = await open(location, organizerA)
  assert.equal(page.statusCode, 200)
  assert.match(page.body, /<h1>Criado pela tela<\/h1>/)
  assert.deepEqual(summaryOf(page.body), {
    Situação: 'Rascunho',
    Início: '10/06/2035, 21:00',
    Local: 'Bar do Zé',
    Lotação: '5',
    Preço: 'R$ 100,00',
    Confirmados: '0',
    Pendentes: '0',
    'Check-ins': '0',
    'Vagas disponíveis': '5',
    Receita: 'R$ 0,00',
    Estornados: '0',
  })

  const list = await open('/organizador', organizerA)
  assert.ok(list.body.includes(`<a href="${location}">Criado pela tela</a>`))
})

test('F02-AC2 e AC3: criação inválida responde 422, devolve o digitado e não grava', async () => {
  const count = async () => (await t.db.query('SELECT count(*) AS total FROM events')).rows[0].total
  const total = await count()
  for (const [changes, message] of [
    [{ venue: ' ' }, /^Preencha/],
    [{ capacity: '1.5' }, /^A lotação/],
    [{ price: '0' }, /^O preço/],
    [{ startsAt: '2020-01-01T10:00' }, /^O início/],
    [{ startsAt: '2035-02-30T10:00' }, /^Data e hora/],
  ] as const) {
    const fields = { ...valid, name: '<i>"Digitado"</i>', ...changes }
    const response = await send('/organizador/eventos/novo', organizerA, fields)
    assert.equal(response.statusCode, 422)
    assert.match(alertOf(response.body) ?? '', message)
    assert.ok(response.body.includes('value="&lt;i&gt;&quot;Digitado&quot;&lt;/i&gt;"'))
  }
  assert.equal((await send('/organizador/eventos/novo', organizerA)).statusCode, 422)
  assert.equal(await count(), total)
})

test('F02-AC8 e X01: evento alheio não aparece na lista e responde igual a inexistente', async () => {
  const id = await newEvent({ name: 'Segredo de A' })
  assert.match((await open('/organizador', organizerA)).body, /Segredo de A/)
  assert.doesNotMatch((await open('/organizador', organizerB)).body, /Segredo de A/)

  const before = await stored(id)
  const reference = await open(missing, organizerB)
  assert.equal(reference.statusCode, 404)
  assert.match(reference.body, /<h1>Página não encontrada<\/h1>/)
  const { date: _, ...headers } = reference.headers

  for (const response of [
    await open(manage(id), organizerB),
    await send(manage(id), organizerB, { ...valid, name: 'Invadido' }),
    await send(missing, organizerB, valid),
    await send(`${manage(id)}/publicar`, organizerB),
    await send(`${missing}/publicar`, organizerB),
    await open(manage('x'.repeat(101)), organizerB),
    await send(`${manage('x'.repeat(5000))}/publicar`, organizerB),
  ]) {
    const { date: _, ...actual } = response.headers
    assert.equal(response.statusCode, 404)
    assert.equal(response.body, reference.body)
    assert.deepEqual(actual, headers)
  }
  assert.deepEqual(await stored(id), before)
})

test('F02-AC9 e X01: participante e visitante são recusados sem dado nem efeito', async () => {
  const id = await newEvent({ name: 'Reservado' })
  const before = await stored(id)
  for (const event of [manage(id), missing, manage('x'.repeat(101))]) {
    for (const [cookie, status] of [[participant, 403], ['', 303]] as const) {
      for (const response of [
        await open(event, cookie),
        await send(event, cookie, valid),
        await send(`${event}/publicar`, cookie),
      ]) {
        assert.equal(response.statusCode, status)
        assert.doesNotMatch(response.body, /Reservado|100,00/)
        if (status === 303) assert.equal(response.headers.location, '/entrar')
      }
    }
  }
  for (const [cookie, status] of [[participant, 403], ['', 303]] as const) {
    assert.equal((await open('/organizador/eventos/novo', cookie)).statusCode, status)
    const response = await send('/organizador/eventos/novo', cookie, { ...valid, name: 'Invadido' })
    assert.equal(response.statusCode, status)
  }
  assert.deepEqual(await stored(id), before)
  const { rows } = await t.db.query("SELECT id FROM events WHERE name = 'Invadido'")
  assert.deepEqual(rows, [])
})

test('F02-AC4 e AC5: o evento só entra na vitrine depois de publicado', async () => {
  const id = await newEvent({ name: 'Na vitrine' })
  assert.equal(await storefrontItem(id), undefined)
  assert.match((await open(manage(id), organizerA)).body, /Publicar evento/)

  for (let click = 0; click < 2; click++) {
    const response = await send(`${manage(id)}/publicar`, organizerA)
    assert.equal(response.statusCode, 303)
    assert.equal(response.headers.location, manage(id))
    assert.equal((await stored(id)).status, 'published')
  }

  const item = (await storefrontItem(id)) ?? ''
  assert.match(item, /<h2>Na vitrine<\/h2>/)
  assert.deepEqual(summaryOf(item), {
    Início: '10/06/2035, 21:00',
    Local: 'Bar do Zé',
    Preço: 'R$ 100,00',
    'Vagas disponíveis': '5',
  })
  const page = await open(manage(id), organizerA)
  assert.equal(summaryOf(page.body).Situação, 'Publicado')
  assert.doesNotMatch(page.body, /Publicar evento/)
})

test('rascunho com data vencida pode ser publicado e aparece na vitrine', async () => {
  const id = await newEvent()
  await t.db.query("UPDATE events SET starts_at = '2020-01-01' WHERE id = $1", [id])
  assert.equal((await send(`${manage(id)}/publicar`, organizerA)).statusCode, 303)
  assert.ok(await storefrontItem(id))
})

test('evento sem vaga continua na vitrine com zero vagas', async () => {
  const id = await newEvent({ capacity: 2, status: 'published' })
  await addTickets(id, 'pending', 'confirmed')
  assert.equal(summaryOf((await storefrontItem(id)) ?? '')['Vagas disponíveis'], '0')
})

test('a vitrine segue a ordem do início e depois do id', async () => {
  const ids = await Promise.all([1, 2, 3].map(() => newEvent({ status: 'published' })))
  await t.db.query("UPDATE events SET starts_at = '2034-01-01' WHERE id = $1", [ids[2]])
  const shown = [...(await open('/')).body.matchAll(/<li id="(evt_\w+)">/g)].map(([, id]) => id)
  assert.deepEqual(
    shown.filter((id) => ids.includes(id as string)),
    [ids[2], ...ids.slice(0, 2).sort()],
  )
})

test('evento cancelado sai da vitrine e não volta a ser publicado', async () => {
  const id = await newEvent({ status: 'cancelled' })
  assert.equal(await storefrontItem(id), undefined)

  const response = await send(`${manage(id)}/publicar`, organizerA)
  assert.equal(response.statusCode, 409)
  assert.equal(alertOf(response.body), 'Este evento foi cancelado e não pode ser publicado.')
  assert.equal((await stored(id)).status, 'cancelled')
  assert.equal(summaryOf(response.body).Situação, 'Cancelado')
  assert.equal(summaryOf(response.body)['Vagas disponíveis'], '0')
  assert.doesNotMatch(response.body, /Publicar evento/)
})

function typedValues(body: string) {
  const inputs = body.matchAll(/<input name="(\w+)"[^>]* value="([^"]*)">/g)
  return Object.fromEntries([...inputs].map(([, name, value]) => [name, value]))
}

test('F02-AC5: o dono edita pela URL de gestão, e salvar sem mexer não muda nada', async () => {
  const id = await newEvent({ status: 'published' })
  const original = await stored(id)
  const page = await open(manage(id), organizerA)
  assert.deepEqual(typedValues(page.body), valid)

  const same = await send(manage(id), organizerA, typedValues(page.body))
  assert.equal(same.statusCode, 303)
  assert.equal(same.headers.location, manage(id))
  assert.deepEqual(await stored(id), original)

  const response = await send(manage(id), organizerA, {
    name: 'Jazz & <b>Blues</b>',
    startsAt: '2035-07-01T00:30',
    venue: 'Casa Nova',
    capacity: '6',
    price: '1.234,56',
    status: 'cancelled',
  })
  assert.equal(response.statusCode, 303)
  assert.deepEqual(await stored(id), {
    ...original,
    name: 'Jazz & <b>Blues</b>',
    starts_at: new Date('2035-07-01T03:30:00Z'),
    venue: 'Casa Nova',
    capacity: 6,
    price_cents: 123456,
  })
  const item = (await storefrontItem(id)) ?? ''
  assert.match(item, /<h2>Jazz &amp; &lt;b&gt;Blues&lt;\/b&gt;<\/h2>/)
  assert.equal(summaryOf(item).Início, '01/07/2035, 00:30')
})

test('F02-AC2 e AC3: edição inválida não salva nada e devolve o digitado', async () => {
  const id = await newEvent()
  const original = await stored(id)
  for (const [changes, message] of [
    [{ venue: '' }, /^Preencha/],
    [{ capacity: '0' }, /^A lotação/],
    [{ capacity: '1.5' }, /^A lotação/],
    [{ price: '-5' }, /^O preço/],
    [{ startsAt: '2020-01-01T10:00' }, /^O início/],
  ] as const) {
    const typed = { ...valid, name: 'Outro', price: '9', ...changes }
    const response = await send(manage(id), organizerA, typed)
    assert.equal(response.statusCode, 422)
    assert.match(alertOf(response.body) ?? '', message)
    assert.deepEqual(typedValues(response.body), typed)
    assert.match(response.body, /<h1>Jazz no Porão<\/h1>/)
    assert.equal(summaryOf(response.body).Preço, 'R$ 100,00')
    assert.deepEqual(await stored(id), original)
  }
})

test('F02-AC6: a lotação desce até as vagas ocupadas, não abaixo, e pode subir', async () => {
  const id = await newEvent({ capacity: 10, status: 'published' })
  await addTickets(id, 'pending', 'confirmed', 'confirmed', 'declined', 'cancelled', 'refunded')
  const original = await stored(id)

  const typed = { ...valid, name: 'Não salvar', venue: 'Outro', capacity: '2', price: '999,00' }
  const refused = await send(manage(id), organizerA, typed)
  assert.equal(refused.statusCode, 409)
  assert.equal(
    alertOf(refused.body),
    'A lotação não pode ficar abaixo das vagas ocupadas (3).',
  )
  assert.deepEqual(typedValues(refused.body), typed)
  assert.deepEqual(await stored(id), original)

  for (const [capacity, seats] of [['3', '0'], ['4', '1']] as const) {
    assert.equal((await send(manage(id), organizerA, { ...valid, capacity })).statusCode, 303)
    const page = await open(manage(id), organizerA)
    assert.equal(summaryOf(page.body)['Vagas disponíveis'], seats)
  }
})

test('evento cancelado não mostra formulário e recusa edição', async () => {
  const id = await newEvent({ status: 'cancelled' })
  const original = await stored(id)
  const page = await open(manage(id), organizerA)
  assert.equal(page.statusCode, 200)
  assert.doesNotMatch(page.body, /Editar evento|Salvar alterações|Publicar evento|name="price"/)

  const response = await send(manage(id), organizerA, { ...valid, capacity: '50' })
  assert.equal(response.statusCode, 409)
  assert.equal(alertOf(response.body), 'Este evento foi cancelado e não pode mais ser editado.')
  assert.doesNotMatch(response.body, /Salvar alterações/)
  assert.deepEqual(await stored(id), original)
})

async function waitForLock() {
  for (let attempt = 0; attempt < 200; attempt++) {
    const { rows } = await t.db.query(
      `SELECT 1 FROM pg_stat_activity
       WHERE datname = current_database() AND wait_event_type = 'Lock'`,
    )
    if (rows.length > 0) return
    await sleep(25)
  }
  assert.fail('a requisição não esperou pela trava')
}

async function sendWhileLocked(id: string, url: string, fields: Record<string, string>, change: string) {
  const { pending } = await withTransaction(t.db, async (tx) => {
    await tx.query('SELECT 1 FROM events WHERE id = $1 FOR UPDATE', [id])
    await tx.query(change, [id])
    const pending = fetch(t.url + url, {
      method: 'POST',
      redirect: 'manual',
      headers: { cookie: organizerA },
      body: new URLSearchParams(fields),
    })
    await waitForLock()
    return { pending }
  })
  const response = await pending
  return { status: response.status, alert: alertOf(await response.text()) }
}

test('corrida: ingresso que entra durante a espera conta na redução da lotação', async () => {
  const id = await newEvent({ status: 'published' })
  await addTickets(id, 'pending')
  const original = await stored(id)
  const response = await sendWhileLocked(
    id,
    manage(id),
    { ...valid, capacity: '1', price: '1,00' },
    `INSERT INTO tickets (id, code, event_id, buyer_email, price_cents)
     VALUES ('tkt_corrida', 'CORRIDA1', $1, 'x@example.com', 10000)`,
  )
  assert.deepEqual(response, {
    status: 409,
    alert: 'A lotação não pode ficar abaixo das vagas ocupadas (2).',
  })
  assert.deepEqual(await stored(id), original)
})

test('corrida: evento cancelado durante a espera não é editado', async () => {
  const id = await newEvent({ status: 'published' })
  const original = await stored(id)
  const response = await sendWhileLocked(
    id,
    manage(id),
    { ...valid, name: 'Tarde demais', price: '1,00' },
    "UPDATE events SET status = 'cancelled' WHERE id = $1",
  )
  assert.deepEqual(response, {
    status: 409,
    alert: 'Este evento foi cancelado e não pode mais ser editado.',
  })
  assert.deepEqual(await stored(id), { ...original, status: 'cancelled' })
})

test('corrida: evento cancelado durante a espera não é publicado', async () => {
  const id = await newEvent()
  const response = await sendWhileLocked(
    id,
    `${manage(id)}/publicar`,
    {},
    "UPDATE events SET status = 'cancelled' WHERE id = $1",
  )
  assert.deepEqual(response, {
    status: 409,
    alert: 'Este evento foi cancelado e não pode ser publicado.',
  })
  assert.equal((await stored(id)).status, 'cancelled')
})

test('corrida: edições simultâneas são aplicadas inteiras, uma por vez', async () => {
  const id = await newEvent({ status: 'published' })
  const responses = await Promise.all(
    Array.from({ length: 20 }, (_, index) => {
      const n = index + 10
      return send(manage(id), organizerA, {
        name: `Edição ${n}`,
        startsAt: `2035-06-10T21:${n}`,
        venue: `Local ${n}`,
        capacity: String(n),
        price: `${n},00`,
      })
    }),
  )
  assert.deepEqual(new Set(responses.map((response) => response.statusCode)), new Set([303]))

  const final = await stored(id)
  const n = final.capacity
  assert.ok(n >= 10 && n < 30)
  assert.deepEqual(
    [final.name, final.starts_at.toISOString(), final.venue, final.price_cents],
    [`Edição ${n}`, `2035-06-11T00:${n}:00.000Z`, `Local ${n}`, n * 100],
  )
})
