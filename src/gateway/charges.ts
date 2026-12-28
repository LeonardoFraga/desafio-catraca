import { randomInt } from 'node:crypto'
import type { Db } from '../../db/pool.ts'
import type { Config } from '../config.ts'
import type { Charge } from './card.ts'

export async function createCharge(
  tx: Db,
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
