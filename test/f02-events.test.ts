import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { after, before, test } from 'node:test'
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

before(async () => {
  t = await startTestApp()
  const { rows } = await t.db.query("SELECT id FROM users WHERE email = 'org.a@catraca.test'")
  organizerId = rows[0].id
})

after(() => t.close())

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
