import type { FastifyReply } from 'fastify'
import { cancellationSection } from '../cancellation/section.ts'
import { checkinNotice, checkinSection } from '../checkin/section.ts'
import { panelSection } from '../panel/section.ts'
import { html, type Html } from '../web/html.ts'
import { sendNotFound, sendPage } from '../web/pages.ts'
import { type Event, type EventStatus, findEventWithSeats } from './events.ts'
import { eventForm, toTypedEvent, type TypedEvent } from './form.ts'
import { formatDateTime, formatReais } from './format.ts'

export const statusLabels: Record<EventStatus, string> = {
  draft: 'Rascunho',
  published: 'Publicado',
  cancelled: 'Cancelado',
}

export function eventUrl(eventId: string): string {
  return `/organizador/eventos/${eventId}`
}

function publishForm(eventId: string): Html {
  return html`<form method="post" action="${eventUrl(eventId)}/publicar"><button>Publicar evento</button></form>`
}

function editSection(event: Event, typed: TypedEvent = toTypedEvent(event)): Html {
  return html`<h2>Editar evento</h2>
${eventForm(eventUrl(event.id), 'Salvar alterações', typed)}`
}

export async function sendEventPage(
  reply: FastifyReply,
  eventId: string,
  options: { status?: number; notice?: Html; typed?: TypedEvent } = {},
): Promise<FastifyReply> {
  const event = await findEventWithSeats(reply.server.db, eventId)
  if (!event) return sendNotFound(reply)

  return sendPage(reply, {
    title: event.name,
    status: options.status,
    body: html`${options.notice ?? checkinNotice(reply.request.query)}
<dl>
<dt>Situação</dt><dd>${statusLabels[event.status]}</dd>
<dt>Início</dt><dd>${formatDateTime(event.startsAt)}</dd>
<dt>Local</dt><dd>${event.venue}</dd>
<dt>Lotação</dt><dd>${event.capacity}</dd>
<dt>Preço</dt><dd>${formatReais(event.priceCents)}</dd>
</dl>
${event.status === 'draft' && publishForm(event.id)}
${cancellationSection(event)}
${checkinSection(event.id)}
${await panelSection(reply.server.db, event.id)}
${event.status !== 'cancelled' && editSection(event, options.typed)}`,
  })
}
