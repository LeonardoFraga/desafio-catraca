import { formField } from '../web/forms.ts'
import { html, type Html } from '../web/html.ts'
import { formatAmount, formatReais, parseLocalInput, parseReais, toLocalInput } from './format.ts'

export interface TypedEvent {
  name: string
  startsAt: string
  venue: string
  capacity: string
  price: string
}

export interface EventInput {
  name: string
  startsAt: Date
  venue: string
  capacity: number
  priceCents: number
}

const MAX_INTEGER = 2_147_483_647

export function readEventForm(body: unknown): TypedEvent {
  const field = (name: string) => formField(body, name).trim()
  return {
    name: field('name'),
    startsAt: field('startsAt'),
    venue: field('venue'),
    capacity: field('capacity'),
    price: field('price'),
  }
}

export function toTypedEvent(event: EventInput): TypedEvent {
  return {
    name: event.name,
    startsAt: toLocalInput(event.startsAt),
    venue: event.venue,
    capacity: String(event.capacity),
    price: formatAmount(event.priceCents),
  }
}

export type ParsedEvent = { input: EventInput; error?: never } | { input?: never; error: string }

export function parseEvent(typed: TypedEvent): ParsedEvent {
  const { name, venue } = typed
  if (Object.values(typed).includes('')) {
    return { error: 'Preencha nome, início, local, lotação e preço.' }
  }

  const startsAt = parseLocalInput(typed.startsAt)
  if (!startsAt) return { error: 'Data e hora de início inválidas.' }
  if (startsAt.getTime() <= Date.now()) return { error: 'O início precisa estar no futuro.' }

  const capacity = /^\d+$/.test(typed.capacity) ? Number(typed.capacity) : 0
  if (capacity < 1) return { error: 'A lotação precisa ser um número inteiro, no mínimo 1.' }
  if (capacity > MAX_INTEGER) return { error: 'A lotação máxima é 2.147.483.647.' }

  const priceCents = parseReais(typed.price)
  if (!priceCents) {
    return { error: 'O preço precisa ser maior que zero, como 100,00 ou 1.234,56.' }
  }
  if (priceCents > MAX_INTEGER) return { error: `O preço máximo é ${formatReais(MAX_INTEGER)}.` }

  return { input: { name, startsAt, venue, capacity, priceCents } }
}

export function alertMessage(message: string): Html {
  return html`<p role="alert">${message}</p>`
}

export function eventForm(action: string, button: string, typed?: TypedEvent): Html {
  return html`<form method="post" action="${action}" novalidate>
<label>Nome <input name="name" value="${typed?.name}"></label>
<label>Início <input name="startsAt" type="datetime-local" value="${typed?.startsAt}"></label>
<label>Local <input name="venue" value="${typed?.venue}"></label>
<label>Lotação <input name="capacity" inputmode="numeric" value="${typed?.capacity}"></label>
<label>Preço (R$) <input name="price" inputmode="decimal" value="${typed?.price}"></label>
<button>${button}</button>
</form>`
}
