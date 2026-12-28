import type { FastifyError, FastifyInstance } from 'fastify'
import { requireApiKey } from './auth.ts'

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
}
