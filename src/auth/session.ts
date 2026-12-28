import { createHash, randomBytes } from 'node:crypto'
import type { FastifyReply, FastifyRequest } from 'fastify'
import type { User } from './guards.ts'

const COOKIE = 'catraca_session'
const DURATION_SECONDS = 7 * 24 * 60 * 60

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex')
}

export async function loadUser(request: FastifyRequest): Promise<void> {
  const token = request.cookies[COOKIE]
  if (!token) return
  const { rows } = await request.server.db.query<User>(
    `SELECT u.id, u.name, u.email, u.role
     FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = $1 AND s.expires_at > now()`,
    [hashToken(token)],
  )
  request.user = rows[0] ?? null
}

async function deleteSession(request: FastifyRequest): Promise<void> {
  const token = request.cookies[COOKIE]
  if (!token) return
  await request.server.db.query('DELETE FROM sessions WHERE token_hash = $1', [hashToken(token)])
}

export async function openSession(
  request: FastifyRequest,
  reply: FastifyReply,
  userId: number,
): Promise<void> {
  await deleteSession(request)
  const token = randomBytes(32).toString('hex')
  await request.server.db.query(
    `INSERT INTO sessions (token_hash, user_id, expires_at)
     VALUES ($1, $2, now() + make_interval(secs => $3))`,
    [hashToken(token), userId, DURATION_SECONDS],
  )
  reply.setCookie(COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: DURATION_SECONDS,
  })
}

export async function closeSession(request: FastifyRequest, reply: FastifyReply): Promise<void> {
  await deleteSession(request)
  reply.clearCookie(COOKIE, { path: '/' })
}
