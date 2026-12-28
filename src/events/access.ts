import type { FastifyRequest, onRequestAsyncHookHandler } from 'fastify'
import { currentUser, requireRole } from '../auth/guards.ts'
import { sendNotFound } from '../web/pages.ts'
import { type Event, findOwnEvent } from './events.ts'

declare module 'fastify' {
  interface FastifyRequest {
    event: Event | null
  }
}

export const requireEventOwner: onRequestAsyncHookHandler[] = [
  requireRole('organizer'),
  async (request, reply) => {
    const { eventId } = request.params as { eventId: string }
    request.event = await findOwnEvent(request.server.db, eventId, currentUser(request).id)
    if (!request.event) return sendNotFound(reply)
  },
]

export function currentEvent(request: FastifyRequest): Event {
  if (!request.event) throw new Error('Rota sem requireEventOwner usou currentEvent')
  return request.event
}
