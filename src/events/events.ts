import type pg from 'pg'
import { type Db, newId, withTransaction } from '../../db/pool.ts'
import type { EventInput } from './form.ts'

export type EventStatus = 'draft' | 'published' | 'cancelled'

export interface Event {
  id: string
  organizerId: number
  name: string
  venue: string
  startsAt: Date
  capacity: number
  priceCents: number
  status: EventStatus
}

export interface EventWithSeats extends Event {
  availableSeats: number
}

const columns = `events.id, events.organizer_id AS "organizerId", events.name, events.venue,
  events.starts_at AS "startsAt", events.capacity, events.price_cents AS "priceCents", events.status`

const occupiedSeats = `(SELECT count(*) FROM tickets
  WHERE tickets.event_id = events.id AND tickets.status IN ('pending', 'confirmed'))`

export function availableSeats(event: Pick<Event, 'status' | 'capacity'>, occupied: number): number {
  return event.status === 'cancelled' ? 0 : event.capacity - occupied
}

async function selectWithSeats(
  db: Db,
  filter: string,
  values: unknown[] = [],
): Promise<EventWithSeats[]> {
  const { rows } = await db.query<Event & { occupied: number }>(
    `SELECT ${columns}, ${occupiedSeats} AS occupied FROM events ${filter}`,
    values,
  )
  return rows.map(({ occupied, ...event }) => ({
    ...event,
    availableSeats: availableSeats(event, occupied),
  }))
}

export function listEventsOnSale(db: Db): Promise<EventWithSeats[]> {
  return selectWithSeats(db, "WHERE status = 'published' ORDER BY starts_at, id")
}

export async function findEventWithSeats(db: Db, eventId: string): Promise<EventWithSeats | null> {
  const [event] = await selectWithSeats(db, 'WHERE id = $1', [eventId])
  return event ?? null
}

export async function listOwnEvents(db: Db, organizerId: number): Promise<Event[]> {
  const { rows } = await db.query<Event>(
    `SELECT ${columns} FROM events WHERE organizer_id = $1 ORDER BY starts_at, id`,
    [organizerId],
  )
  return rows
}

export async function findOwnEvent(
  db: Db,
  eventId: string,
  organizerId: number,
): Promise<Event | null> {
  const { rows } = await db.query<Event>(
    `SELECT ${columns} FROM events WHERE id = $1 AND organizer_id = $2`,
    [eventId, organizerId],
  )
  return rows[0] ?? null
}

export async function lockEvent(tx: pg.PoolClient, eventId: string): Promise<Event | null> {
  const { rows } = await tx.query<Event>(
    `SELECT ${columns} FROM events WHERE id = $1 FOR UPDATE`,
    [eventId],
  )
  return rows[0] ?? null
}

export async function countOccupiedSeats(db: Db, eventId: string): Promise<number> {
  const { rows } = await db.query<{ occupied: number }>(
    `SELECT ${occupiedSeats} AS occupied FROM events WHERE id = $1`,
    [eventId],
  )
  return rows[0]?.occupied ?? 0
}

export async function createEvent(db: Db, organizerId: number, input: EventInput): Promise<string> {
  const id = newId('evt')
  await db.query(
    `INSERT INTO events (id, organizer_id, name, venue, starts_at, capacity, price_cents)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [id, organizerId, input.name, input.venue, input.startsAt, input.capacity, input.priceCents],
  )
  return id
}

// devolve o motivo da recusa, ou null se salvou
export function updateEvent(
  pool: pg.Pool,
  eventId: string,
  input: EventInput,
): Promise<string | null> {
  return withTransaction(pool, async (tx) => {
    const event = await lockEvent(tx, eventId)
    if (event?.status === 'cancelled') {
      return 'Este evento foi cancelado e não pode mais ser editado.'
    }
    const occupied = await countOccupiedSeats(tx, eventId)
    if (input.capacity < occupied) {
      return `A lotação não pode ficar abaixo das vagas ocupadas (${occupied}).`
    }
    await tx.query(
      `UPDATE events SET name = $2, venue = $3, starts_at = $4, capacity = $5, price_cents = $6
       WHERE id = $1`,
      [eventId, input.name, input.venue, input.startsAt, input.capacity, input.priceCents],
    )
    return null
  })
}

// devolve o motivo da recusa, ou null se publicou
export function publishEvent(pool: pg.Pool, eventId: string): Promise<string | null> {
  return withTransaction(pool, async (tx) => {
    const event = await lockEvent(tx, eventId)
    if (event?.status === 'cancelled') {
      return 'Este evento foi cancelado e não pode ser publicado.'
    }
    await tx.query("UPDATE events SET status = 'published' WHERE id = $1", [eventId])
    return null
  })
}
