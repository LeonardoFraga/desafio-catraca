import { randomInt } from 'node:crypto'
import type { FastifyInstance } from 'fastify'
import type pg from 'pg'
import { newId, withTransaction } from '../../db/pool.ts'
import { availableSeats, countOccupiedSeats, type Event, lockEvent } from '../events/events.ts'
import type { Charge } from '../gateway/card.ts'
import { createCharge } from '../gateway/charges.ts'

export interface Purchase {
  eventId: string
  buyerId: number | null
  buyerEmail: string
  charge: Charge
}

export type PurchaseResult =
  | { outcome: 'created'; ticketId: string; code: string }
  | { outcome: 'unavailable' }
  | { outcome: 'sold_out' }

const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXY23456789'
const CODE_LENGTH = 8
const CODE_ATTEMPTS = 5

export function generateCode(): string {
  return Array.from(
    { length: CODE_LENGTH },
    () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)],
  ).join('')
}

export async function insertTicket(
  tx: pg.PoolClient,
  event: Pick<Event, 'id' | 'priceCents'>,
  buyer: Pick<Purchase, 'buyerId' | 'buyerEmail'>,
  generate: () => string = generateCode,
): Promise<{ ticketId: string; code: string }> {
  for (let attempt = 0; attempt < CODE_ATTEMPTS; attempt++) {
    const ticketId = newId('tkt')
    const code = generate()
    const { rowCount } = await tx.query(
      `INSERT INTO tickets (id, code, event_id, buyer_id, buyer_email, price_cents, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, clock_timestamp())
       ON CONFLICT (code) DO NOTHING`,
      [ticketId, code, event.id, buyer.buyerId, buyer.buyerEmail, event.priceCents],
    )
    if (rowCount === 1) return { ticketId, code }
  }
  throw new Error(`Nenhum código livre em ${CODE_ATTEMPTS} sorteios`)
}

export function purchaseTicket(
  app: Pick<FastifyInstance, 'db' | 'config'>,
  { eventId, charge, ...buyer }: Purchase,
): Promise<PurchaseResult> {
  return withTransaction(app.db, async (tx) => {
    const event = await lockEvent(tx, eventId)
    if (event?.status !== 'published') return { outcome: 'unavailable' }
    const occupied = await countOccupiedSeats(tx, event.id)
    if (availableSeats(event, occupied) <= 0) return { outcome: 'sold_out' }

    const ticket = await insertTicket(tx, event, buyer)
    await createCharge(tx, app.config, ticket.ticketId, charge)
    return { outcome: 'created', ...ticket }
  })
}
