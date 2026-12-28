import type { FastifyError, FastifyInstance } from 'fastify'
import { parseEmail } from '../auth/email.ts'
import { listEventsOnSale } from '../events/events.ts'
import { toLocalInput } from '../events/format.ts'
import { parseCard } from '../gateway/card.ts'
import { purchaseTicket } from '../purchases/purchase.ts'
import { requireApiKey } from './auth.ts'

interface PurchaseRoute {
  Params: { eventId: string }
  Body: { buyerEmail?: unknown; cardNumber?: unknown } | null | undefined
}

export async function partnerRoutes(app: FastifyInstance): Promise<void> {
  app.addHook('onRequest', requireApiKey(app.config.partnerApiKey))
  app.setNotFoundHandler((_request, reply) => reply.code(404).send({ error: 'not_found' }))
  app.setErrorHandler<FastifyError>((error, request, reply) => {
    const status = error.statusCode ?? 500
    if (status < 400 || status >= 500) {
      request.log.error(error)
      return reply.code(500).send({ error: 'internal_error' })
    }
    // A mensagem do erro pode citar trecho do cartão: não registrar nem devolver.
    if (request.is404) return reply.code(404).send({ error: 'not_found' })
    return reply.code(422).send({ error: 'invalid_request' })
  })

  app.get('/events', async () => {
    const events = await listEventsOnSale(app.db)
    return events.map((event) => ({
      id: event.id,
      name: event.name,
      startsAt: `${toLocalInput(event.startsAt)}:00-03:00`,
      priceCents: event.priceCents,
      availableSeats: event.availableSeats,
    }))
  })

  app.post<PurchaseRoute>('/events/:eventId/purchases', async (request, reply) => {
    const buyerEmail = parseEmail(request.body?.buyerEmail)
    const charge = parseCard(request.body?.cardNumber)
    if (!buyerEmail || !charge) return reply.code(422).send({ error: 'invalid_request' })

    const { eventId } = request.params
    const result = eventId.includes('\0')
      ? ({ outcome: 'unavailable' } as const)
      : await purchaseTicket(app, { eventId, buyerId: null, buyerEmail, charge })
    switch (result.outcome) {
      case 'unavailable':
        return reply.code(404).send({ error: 'event_not_available' })
      case 'sold_out':
        return reply.code(409).send({ error: 'sold_out' })
      case 'created':
        return reply
          .code(202)
          .send({ ticketId: result.ticketId, code: result.code, status: 'pending' })
    }
  })
}
