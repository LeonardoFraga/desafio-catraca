import type { FastifyInstance } from 'fastify'
import { currentUser, requireRole } from '../auth/guards.ts'
import { parseCard } from '../gateway/card.ts'
import { formField } from '../web/forms.ts'
import { html } from '../web/html.ts'
import { sendError, sendPage } from '../web/pages.ts'
import { purchaseTicket } from './purchase.ts'
import { listOwnTickets, ticketStatusLabels } from './tickets.ts'

const MY_TICKETS = '/meus-ingressos'

export async function purchaseRoutes(app: FastifyInstance): Promise<void> {
  app.addHook('onRequest', requireRole('participant'))

  app.post('/eventos/:eventId/comprar', async (request, reply) => {
    const charge = parseCard(formField(request.body, 'cardNumber'))
    if (!charge) {
      return sendError(
        reply,
        422,
        'Cartão inválido',
        'O número do cartão precisa ter exatamente 16 dígitos, sem espaços.',
      )
    }
    const { eventId } = request.params as { eventId: string }
    const user = currentUser(request)
    const { outcome } = await purchaseTicket(app, {
      eventId,
      buyerId: user.id,
      buyerEmail: user.email,
      charge,
    })
    switch (outcome) {
      case 'unavailable':
        return sendError(reply, 404, 'Evento indisponível', 'Este evento não está à venda.')
      case 'sold_out':
        return sendError(
          reply,
          409,
          'Ingressos esgotados',
          'Não há vaga disponível para este evento.',
        )
      case 'created':
        return reply.redirect(MY_TICKETS, 303)
    }
  })

  app.get(MY_TICKETS, async (request, reply) => {
    const tickets = await listOwnTickets(app.db, currentUser(request).id)
    const table = html`<table>
<thead><tr><th>Evento</th><th>Status</th><th>Código</th></tr></thead>
<tbody>
${tickets.map(
  (ticket) =>
    html`<tr id="${ticket.id}"><td>${ticket.eventName}</td><td>${ticketStatusLabels[ticket.status]}</td><td>${ticket.code}</td></tr>\n`,
)}</tbody>
</table>`
    return sendPage(reply, {
      title: 'Meus ingressos',
      body: tickets.length > 0 ? table : html`<p>Você ainda não comprou ingressos.</p>`,
    })
  })
}
