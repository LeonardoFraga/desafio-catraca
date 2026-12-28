import type { FastifyReply, FastifyRequest, onRequestAsyncHookHandler } from 'fastify'
import { sendBadRequest, sendError } from '../web/pages.ts'

export type Role = 'organizer' | 'participant'

export interface User {
  id: number
  name: string
  email: string
  role: Role
}

export function requireRole(...roles: Role[]): onRequestAsyncHookHandler {
  return async (request, reply) => {
    if (!request.user) return reply.redirect('/entrar', 303)
    if (roles.length > 0 && !roles.includes(request.user.role)) {
      return sendError(reply, 403, 'Acesso negado', 'Sua conta não tem acesso a esta página.')
    }
  }
}

export function currentUser(request: FastifyRequest): User {
  if (!request.user) throw new Error('Rota sem requireRole usou currentUser')
  return request.user
}

const readMethods = new Set(['GET', 'HEAD', 'OPTIONS'])

export async function rejectForeignOrigin(request: FastifyRequest, reply: FastifyReply) {
  const { origin, host } = request.headers
  if (readMethods.has(request.method) || origin === undefined) return
  if (!URL.canParse(origin) || new URL(origin).host !== host?.toLowerCase()) {
    return sendBadRequest(reply, 403)
  }
}
