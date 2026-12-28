import type pg from 'pg'
import { withTransaction } from '../../db/pool.ts'
import { lockEvent } from '../events/events.ts'
import type { TicketStatus } from '../purchases/tickets.ts'

export const checkinMessages = {
  invalido: 'Ingresso inválido para este evento',
  'evento-cancelado': 'Evento cancelado',
  'nao-confirmado': 'Ingresso não confirmado',
  'ja-utilizado': 'Ingresso já utilizado',
  'entrada-liberada': 'Entrada liberada',
} as const

export type CheckinOutcome = keyof typeof checkinMessages

export function parseCode(typed: string): string | null {
  const code = typed.replace(/\s/g, '')
  // Antes de toUpperCase, que transforma em letra comum caracteres como "ſ".
  return /^[A-Za-z0-9]{8}$/.test(code) ? code.toUpperCase() : null
}

export function checkIn(pool: pg.Pool, eventId: string, code: string): Promise<CheckinOutcome> {
  return withTransaction(pool, async (tx) => {
    const event = await lockEvent(tx, eventId)
    const { rows } = await tx.query<{ id: string; status: TicketStatus; checkedIn: boolean }>(
      `SELECT id, status, checked_in_at IS NOT NULL AS "checkedIn"
       FROM tickets WHERE code = $1 AND event_id = $2`,
      [code, eventId],
    )
    const ticket = rows[0]
    if (!ticket) return 'invalido'
    if (event?.status === 'cancelled') return 'evento-cancelado'
    if (ticket.status !== 'confirmed') return 'nao-confirmado'
    if (ticket.checkedIn) return 'ja-utilizado'

    await tx.query('UPDATE tickets SET checked_in_at = clock_timestamp() WHERE id = $1', [ticket.id])
    return 'entrada-liberada'
  })
}
