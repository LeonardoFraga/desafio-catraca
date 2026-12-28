import type { Db } from '../../db/pool.ts'
import { availableSeats, type Event } from '../events/events.ts'

export interface Panel {
  confirmed: number
  pending: number
  checkedIn: number
  availableSeats: number
  revenueCents: number
  refunded: number
}

export async function readPanel(db: Db, eventId: string): Promise<Panel | null> {
  const { rows } = await db.query<
    Omit<Panel, 'availableSeats'> & Pick<Event, 'status' | 'capacity'>
  >(
    `SELECT events.status, events.capacity,
       count(*) FILTER (WHERE tickets.status = 'confirmed') AS confirmed,
       count(*) FILTER (WHERE tickets.status = 'pending') AS pending,
       count(*) FILTER (WHERE tickets.status = 'confirmed' AND tickets.checked_in_at IS NOT NULL) AS "checkedIn",
       coalesce(sum(tickets.price_cents) FILTER (WHERE tickets.status = 'confirmed'), 0) AS "revenueCents",
       count(*) FILTER (WHERE tickets.status = 'refunded') AS refunded
     FROM events LEFT JOIN tickets ON tickets.event_id = events.id
     WHERE events.id = $1 GROUP BY events.id`,
    [eventId],
  )
  if (!rows[0]) return null
  const { status, capacity, ...numbers } = rows[0]
  return {
    ...numbers,
    availableSeats: availableSeats({ status, capacity }, numbers.pending + numbers.confirmed),
  }
}
