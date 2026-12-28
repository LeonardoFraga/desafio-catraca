import type { EventWithSeats } from '../events/events.ts'
import { html, type Html } from '../web/html.ts'

export function cancellationSection(event: EventWithSeats): Html | false {
  if (event.status !== 'published') return false
  return html`<h2>Cancelar evento</h2>
<form method="post" action="/organizador/eventos/${event.id}/cancelar">
<p>Esta ação não pode ser desfeita. O evento sai de venda, os ingressos confirmados são estornados e os pendentes são cancelados.</p>
<button>Cancelar evento</button>
</form>`
}
