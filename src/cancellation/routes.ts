import type { FastifyInstance } from 'fastify'
import { currentEvent, requireEventOwner } from '../events/access.ts'
import { alertMessage } from '../events/form.ts'
import { eventUrl, sendEventPage } from '../events/page.ts'
import { cancelEvent } from './cancel.ts'

export async function cancellationRoutes(app: FastifyInstance): Promise<void> {
  app.post(
    '/organizador/eventos/:eventId/cancelar',
    { onRequest: requireEventOwner },
    async (request, reply) => {
      const { id } = currentEvent(request)
      const refusal = await cancelEvent(app.db, id)
      if (refusal) return sendEventPage(reply, id, { status: 409, notice: alertMessage(refusal) })
      return reply.redirect(eventUrl(id), 303)
    },
  )
}
