import type { FastifyReply } from 'fastify'
import { purchaseSection } from '../purchases/section.ts'
import { html } from '../web/html.ts'
import { sendPage } from '../web/pages.ts'
import { listEventsOnSale } from './events.ts'
import { formatDateTime, formatReais } from './format.ts'

export async function sendStorefront(reply: FastifyReply): Promise<FastifyReply> {
  const events = await listEventsOnSale(reply.server.db)
  const items = events.map(
    (event) => html`<li id="${event.id}">
<h2>${event.name}</h2>
<dl>
<dt>Início</dt><dd>${formatDateTime(event.startsAt)}</dd>
<dt>Local</dt><dd>${event.venue}</dd>
<dt>Preço</dt><dd>${formatReais(event.priceCents)}</dd>
<dt>Vagas disponíveis</dt><dd>${event.availableSeats}</dd>
</dl>
${purchaseSection(event, reply.request.user)}
</li>
`,
  )
  return sendPage(reply, {
    title: 'Eventos',
    body: items.length > 0 ? html`<ul>\n${items}</ul>` : html`<p>Nenhum evento à venda.</p>`,
  })
}
