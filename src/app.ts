import { maxHeaderSize } from 'node:http'
import cookie from '@fastify/cookie'
import formbody from '@fastify/formbody'
import Fastify, {
  type FastifyError,
  type FastifyInstance,
  type FastifyReply,
  type FastifyRequest,
} from 'fastify'
import type pg from 'pg'
import { migrate } from '../db/migrate.ts'
import { createPool } from '../db/pool.ts'
import { seed } from '../db/seed.ts'
import { rejectForeignOrigin, type User } from './auth/guards.ts'
import { authRoutes } from './auth/routes.ts'
import { loadUser } from './auth/session.ts'
import { cancellationRoutes } from './cancellation/routes.ts'
import { checkinRoutes } from './checkin/routes.ts'
import type { Config } from './config.ts'
import { eventRoutes } from './events/routes.ts'
import { gatewayWorker } from './gateway/worker.ts'
import { partnerRoutes } from './partner/routes.ts'
import { escapeMalformedPath } from './partner/url.ts'
import { purchaseRoutes } from './purchases/routes.ts'
import { type NavLink, sendBadRequest, sendError, sendNotFound } from './web/pages.ts'

declare module 'fastify' {
  interface FastifyInstance {
    db: pg.Pool
    config: Config
    nav: NavLink[]
  }
  interface FastifyRequest {
    user: User | null
  }
}

const nav: NavLink[] = [
  { href: '/', label: 'Eventos', for: ['visitor', 'participant', 'organizer'] },
  { href: '/meus-ingressos', label: 'Meus ingressos', for: ['participant'] },
  { href: '/entrar', label: 'Entrar', for: ['visitor'] },
  { href: '/cadastro', label: 'Criar conta', for: ['visitor'] },
  { href: '/organizador', label: 'Área do organizador', for: ['organizer'] },
  { href: '/conta', label: 'Minha conta', for: ['participant', 'organizer'] },
]

const INVALID_TEXT_FOR_DATABASE = '22021'

async function setupWeb(web: FastifyInstance): Promise<void> {
  web.decorateRequest('user', null)
  await web.register(cookie)
  await web.register(formbody)
  web.addHook('onRequest', rejectForeignOrigin)
  web.addHook('onRequest', loadUser)
  web.setNotFoundHandler((_request, reply) => sendNotFound(reply))
  web.setErrorHandler<FastifyError>((error, request, reply) => {
    const status = error.code === INVALID_TEXT_FOR_DATABASE ? 400 : (error.statusCode ?? 500)
    if (status >= 400 && status < 500) return sendBadRequest(reply, status)
    request.log.error(error)
    return sendError(reply, 500, 'Algo deu errado', 'Tente de novo em alguns instantes.')
  })
}

function sendFrameworkError(error: FastifyError, request: FastifyRequest, reply: FastifyReply) {
  if (request.url.startsWith('/api/')) return reply.send(error)
  return sendBadRequest(reply, error.statusCode ?? 400)
}

export async function buildApp(
  config: Config,
  options: { logger?: boolean } = {},
): Promise<FastifyInstance> {
  const app = Fastify({
    ...options,
    frameworkErrors: sendFrameworkError,
    rewriteUrl: (request) => escapeMalformedPath(request.url ?? '/'),
    routerOptions: { maxParamLength: maxHeaderSize },
  })
  const db = createPool(config.databaseUrl)
  db.on('error', (error) => app.log.error(error))
  app.addHook('onClose', () => db.end())
  app.decorate('db', db)
  app.decorate('config', config)
  app.decorate('nav', nav)

  await migrate(db)
  await seed(db)

  app.get('/health', { logLevel: 'warn' }, async () => 'ok')

  app.register(async (web) => {
    await setupWeb(web)
    web.decorateRequest('event', null)
    web.register(authRoutes)
    web.register(eventRoutes)
    web.register(purchaseRoutes)
    web.register(cancellationRoutes)
    web.register(checkinRoutes)
  })
  app.register(partnerRoutes, { prefix: '/api/partner' })
  app.register(gatewayWorker)

  return app
}
