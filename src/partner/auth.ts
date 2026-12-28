import { createHash, timingSafeEqual } from 'node:crypto'
import type { onRequestAsyncHookHandler } from 'fastify'

function digest(key: string): Buffer {
  return createHash('sha256').update(key).digest()
}

export function requireApiKey(expected: string): onRequestAsyncHookHandler {
  const expectedDigest = digest(expected)
  return async (request, reply) => {
    const key = request.headers['x-api-key']
    if (typeof key !== 'string' || !timingSafeEqual(digest(key), expectedDigest)) {
      return reply.code(401).send({ error: 'unauthorized' })
    }
  }
}
