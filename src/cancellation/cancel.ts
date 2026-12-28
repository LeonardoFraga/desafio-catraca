import type pg from 'pg'
import { withTransaction } from '../../db/pool.ts'
import { lockEvent } from '../events/events.ts'

export function cancelEvent(pool: pg.Pool, eventId: string): Promise<string | null> {
  return withTransaction(pool, async (tx) => {
    const event = await lockEvent(tx, eventId)
    if (event?.status === 'cancelled') return 'Este evento já foi cancelado.'
    if (event?.status !== 'published') return 'Só um evento publicado pode ser cancelado.'

    await tx.query("UPDATE events SET status = 'cancelled' WHERE id = $1", [eventId])
    await tx.query(
      `UPDATE tickets
       SET status = CASE status WHEN 'confirmed' THEN 'refunded' ELSE 'cancelled' END
       WHERE event_id = $1 AND status IN ('confirmed', 'pending')`,
      [eventId],
    )
    return null
  })
}
