import type { User } from '../auth/guards.ts'
import type { EventWithSeats } from '../events/events.ts'
import { html, type Html } from '../web/html.ts'

export function purchaseSection(event: EventWithSeats, user: User | null): Html | false {
  if (event.availableSeats <= 0) return html`<p>Ingressos esgotados</p>`
  if (!user) return html`<p><a href="/entrar">Entre para comprar</a></p>`
  if (user.role !== 'participant') return false
  return html`<form method="post" action="/eventos/${event.id}/comprar" novalidate>
<label>Número do cartão <input name="cardNumber" inputmode="numeric" autocomplete="off"></label>
<button>Comprar ingresso</button>
</form>`
}
