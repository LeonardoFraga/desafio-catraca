import type { FastifyReply } from 'fastify'
import { html, type Html } from '../web/html.ts'
import { sendNotFound, sendPage } from '../web/pages.ts'
import { type EventStatus, findEventWithSeats } from './events.ts'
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

export async function sendEventPage(
  reply: FastifyReply,
  eventId: string,
  options: { status?: number; notice?: Html } = {},
): Promise<FastifyReply> {
  const event = await findEventWithSeats(reply.server.db, eventId)
  if (!event) return sendNotFound(reply)

  return sendPage(reply, {
    title: event.name,
    status: options.status,
    body: html`${options.notice}
<dl>
<dt>Situação</dt><dd>${statusLabels[event.status]}</dd>
<dt>Início</dt><dd>${formatDateTime(event.startsAt)}</dd>
<dt>Local</dt><dd>${event.venue}</dd>
<dt>Lotação</dt><dd>${event.capacity}</dd>
<dt>Preço</dt><dd>${formatReais(event.priceCents)}</dd>
<dt>Vagas disponíveis</dt><dd>${event.availableSeats}</dd>
</dl>
${event.status === 'draft' && publishForm(event.id)}`,
  })
}
