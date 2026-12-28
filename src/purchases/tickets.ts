import type { Db } from '../../db/pool.ts'

export type TicketStatus = 'pending' | 'confirmed' | 'declined' | 'cancelled' | 'refunded'

export const ticketStatusLabels: Record<TicketStatus, string> = {
  pending: 'pendente',
  confirmed: 'confirmado',
  declined: 'recusado',
  cancelled: 'cancelado',
  refunded: 'estornado',
}

export interface OwnTicket {
  id: string
  eventName: string
  status: TicketStatus
  code: string
}

export async function listOwnTickets(db: Db, buyerId: number): Promise<OwnTicket[]> {
  const { rows } = await db.query<OwnTicket>(
    `SELECT tickets.id, events.name AS "eventName", tickets.status, tickets.code
     FROM tickets JOIN events ON events.id = tickets.event_id
     WHERE tickets.buyer_id = $1 ORDER BY tickets.created_at DESC, tickets.id`,
    [buyerId],
  )
  return rows
}
