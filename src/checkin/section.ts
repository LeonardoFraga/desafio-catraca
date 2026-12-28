import { alertMessage } from '../events/form.ts'
import { formField } from '../web/forms.ts'
import { html, type Html } from '../web/html.ts'
import { checkinMessages, type CheckinOutcome, parseCode } from './checkin.ts'

export function checkinNotice(query: unknown): Html | false {
  const outcome = formField(query, 'checkin')
  if (!Object.hasOwn(checkinMessages, outcome)) return false
  const message = checkinMessages[outcome as CheckinOutcome]
  const code = parseCode(formField(query, 'codigo'))
  return html`${
    outcome === 'entrada-liberada'
      ? html`<p role="status"><strong>${message}</strong></p>`
      : alertMessage(message)
  }${code && html`\n<p>Código informado: ${code}</p>`}`
}

export function checkinSection(eventId: string): Html {
  return html`<h2>Check-in</h2>
<form method="post" action="/organizador/eventos/${eventId}/check-in" novalidate>
<label>Código do ingresso <input name="code" autocomplete="off"></label>
<button>Fazer check-in</button>
</form>`
}
