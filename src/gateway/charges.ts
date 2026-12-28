import { randomInt } from 'node:crypto'
import type pg from 'pg'
import { type Db, withTransaction } from '../../db/pool.ts'
import type { Config } from '../config.ts'
import { lockEvent } from '../events/events.ts'
import type { Charge } from './card.ts'

export async function createCharge(
  tx: pg.PoolClient,
  config: Pick<Config, 'gatewayFastMs' | 'gatewaySlowMs'>,
  ticketId: string,
  charge: Charge,
): Promise<void> {
  const [min, max] = charge.speed === 'fast' ? config.gatewayFastMs : config.gatewaySlowMs
  await tx.query(
    `INSERT INTO gateway_charges (ticket_id, outcome, respond_at)
     VALUES ($1, $2, clock_timestamp() + $3 * interval '1 millisecond')`,
    [ticketId, charge.outcome, randomInt(min, max + 1)],
  )
}

export interface DueCharge {
  ticketId: string
  eventId: string
  outcome: Charge['outcome']
}

export async function listDueCharges(db: Db): Promise<DueCharge[]> {
  const { rows } = await db.query<DueCharge>(
    `SELECT ticket_id AS "ticketId", event_id AS "eventId", outcome
     FROM gateway_charges JOIN tickets ON tickets.id = ticket_id
     WHERE delivered_at IS NULL AND respond_at <= clock_timestamp()
     ORDER BY respond_at, ticket_id`,
  )
  return rows
}

export function deliverCharge(pool: pg.Pool, charge: DueCharge): Promise<void> {
  return withTransaction(pool, async (tx) => {
    await lockEvent(tx, charge.eventId)
    await tx.query("UPDATE tickets SET status = $2 WHERE id = $1 AND status = 'pending'", [
      charge.ticketId,
      charge.outcome === 'approved' ? 'confirmed' : 'declined',
    ])
    await tx.query(
      'UPDATE gateway_charges SET delivered_at = clock_timestamp() WHERE ticket_id = $1',
      [charge.ticketId],
    )
  })
}
