import type { FastifyInstance, FastifyReply } from 'fastify'
import { formField } from '../web/forms.ts'
import { html, type Html } from '../web/html.ts'
import { sendPage } from '../web/pages.ts'
import { parseEmail } from './email.ts'
import { currentUser, requireRole, type User } from './guards.ts'
import { hashPassword, verifyPassword } from './password.ts'
import { closeSession, openSession } from './session.ts'

const roleLabels = { organizer: 'Organizador', participant: 'Participante' }

interface FormState {
  name?: string
  email?: string
  status?: number
  error?: string
}

function sendForm(reply: FastifyReply, title: string, action: string, state: FormState, extra?: Html) {
  return sendPage(reply, {
    title,
    status: state.status,
    body: html`${state.error && html`<p role="alert">${state.error}</p>`}
<form method="post" action="${action}" novalidate>
${extra}
<label>E-mail <input name="email" type="email" value="${state.email}"></label>
<label>Senha <input name="password" type="password"></label>
<button>${title}</button>
</form>`,
  })
}

function sendSignUp(reply: FastifyReply, state: FormState = {}) {
  const nameField = html`<label>Nome <input name="name" value="${state.name}"></label>`
  return sendForm(reply, 'Criar conta', '/cadastro', state, nameField)
}

function sendSignIn(reply: FastifyReply, state: FormState = {}) {
  return sendForm(reply, 'Entrar', '/entrar', state)
}

export async function authRoutes(app: FastifyInstance): Promise<void> {
  app.get('/cadastro', async (_request, reply) => sendSignUp(reply))

  app.post('/cadastro', async (request, reply) => {
    const name = formField(request.body, 'name').trim()
    const typedEmail = formField(request.body, 'email').trim()
    const password = formField(request.body, 'password')
    const reject = (status: number, error: string) =>
      sendSignUp(reply, { name, email: typedEmail, status, error })

    if (!name || !typedEmail || !password) return reject(422, 'Preencha nome, e-mail e senha.')
    const email = parseEmail(typedEmail)
    if (!email) return reject(422, 'E-mail inválido.')

    const { rows } = await app.db.query<Pick<User, 'id'>>(
      `INSERT INTO users (name, email, password_hash, role)
       VALUES ($1, $2, $3, 'participant')
       ON CONFLICT (email) DO NOTHING RETURNING id`,
      [name, email, await hashPassword(password)],
    )
    const account = rows[0]
    if (!account) return reject(409, 'Já existe uma conta com este e-mail.')

    await openSession(request, reply, account.id)
    return reply.redirect('/', 303)
  })

  app.get('/entrar', async (_request, reply) => sendSignIn(reply))

  app.post('/entrar', async (request, reply) => {
    const typedEmail = formField(request.body, 'email').trim()
    const password = formField(request.body, 'password')
    const { rows } = await app.db.query<Pick<User, 'id' | 'role'> & { password_hash: string }>(
      'SELECT id, role, password_hash FROM users WHERE email = $1',
      [parseEmail(typedEmail)],
    )
    const account = rows[0]
    if (!account || !(await verifyPassword(password, account.password_hash))) {
      return sendSignIn(reply, {
        email: typedEmail,
        status: 401,
        error: 'E-mail ou senha incorretos.',
      })
    }

    await openSession(request, reply, account.id)
    return reply.redirect(account.role === 'organizer' ? '/organizador' : '/', 303)
  })

  app.post('/sair', async (request, reply) => {
    await closeSession(request, reply)
    return reply.redirect('/', 303)
  })

  app.get('/conta', { onRequest: requireRole() }, async (request, reply) => {
    const user = currentUser(request)
    return sendPage(reply, {
      title: 'Minha conta',
      body: html`<dl>
<dt>Nome</dt><dd>${user.name}</dd>
<dt>E-mail</dt><dd>${user.email}</dd>
<dt>Papel</dt><dd>${roleLabels[user.role]}</dd>
</dl>`,
    })
  })
}
