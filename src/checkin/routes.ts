import type { FastifyInstance } from 'fastify'
import { currentEvent, requireEventOwner } from '../events/access.ts'
import { eventUrl } from '../events/page.ts'
import { formField } from '../web/forms.ts'
import { checkIn, parseCode } from './checkin.ts'

export async function checkinRoutes(app: FastifyInstance): Promise<void> {
  app.post(
    '/organizador/eventos/:eventId/check-in',
    { onRequest: requireEventOwner },
    async (request, reply) => {
      const { id } = currentEvent(request)
      const code = parseCode(formField(request.body, 'code'))
      const query = code
        ? `checkin=${await checkIn(app.db, id, code)}&codigo=${code}`
        : 'checkin=invalido'
      return reply.redirect(`${eventUrl(id)}?${query}`, 303)
    },
  )
}
