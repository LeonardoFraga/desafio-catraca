import type { EventWithSeats } from '../events/events.ts'
import type { Html } from '../web/html.ts'

export function cancellationSection(_event: EventWithSeats): Html | false {
  return false
}
