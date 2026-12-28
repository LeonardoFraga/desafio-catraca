import type { FastifyInstance, FastifyReply } from 'fastify'
import { currentUser, requireRole } from '../auth/guards.ts'
import { html } from '../web/html.ts'
import { sendPage } from '../web/pages.ts'
import { currentEvent, requireEventOwner } from './access.ts'
import { createEvent, listOwnEvents, publishEvent, updateEvent } from './events.ts'
import { alertMessage, eventForm, parseEvent, readEventForm, type TypedEvent } from './form.ts'
import { formatDateTime } from './format.ts'
import { eventUrl, sendEventPage, statusLabels } from './page.ts'
import { sendStorefront } from './storefront.ts'

const NEW_EVENT = '/organizador/eventos/novo'

function sendNewEvent(reply: FastifyReply, rejected?: { error: string; typed: TypedEvent }) {
  return sendPage(reply, {
    title: 'Criar evento',
    status: rejected && 422,
    body: html`${rejected && alertMessage(rejected.error)}
${eventForm(NEW_EVENT, 'Criar evento', rejected?.typed)}`,
  })
}

export async function eventRoutes(app: FastifyInstance): Promise<void> {
  app.get('/', (_request, reply) => sendStorefront(reply))

  app.get('/organizador', { onRequest: requireRole('organizer') }, async (request, reply) => {
    const events = await listOwnEvents(app.db, currentUser(request).id)
    const table = html`<table>
<thead><tr><th>Nome</th><th>Início</th><th>Situação</th></tr></thead>
<tbody>
${events.map(
  (event) => html`<tr>
<td><a href="${eventUrl(event.id)}">${event.name}</a></td>
<td>${formatDateTime(event.startsAt)}</td>
<td>${statusLabels[event.status]}</td>
</tr>
`,
)}</tbody>
</table>`
    return sendPage(reply, {
      title: 'Área do organizador',
      body: html`<p><a href="${NEW_EVENT}">Criar evento</a></p>
${events.length > 0 ? table : html`<p>Você ainda não tem eventos.</p>`}`,
    })
  })

  app.get(NEW_EVENT, { onRequest: requireRole('organizer') }, async (_request, reply) =>
    sendNewEvent(reply),
  )

  app.post(NEW_EVENT, { onRequest: requireRole('organizer') }, async (request, reply) => {
    const typed = readEventForm(request.body)
    const { input, error } = parseEvent(typed)
    if (!input) return sendNewEvent(reply, { error, typed })
    const id = await createEvent(app.db, currentUser(request).id, input)
    return reply.redirect(eventUrl(id), 303)
  })

  app.get('/organizador/eventos/:eventId', { onRequest: requireEventOwner }, (request, reply) =>
    sendEventPage(reply, currentEvent(request).id),
  )

  app.post(
    '/organizador/eventos/:eventId',
    { onRequest: requireEventOwner },
    async (request, reply) => {
      const { id } = currentEvent(request)
      const typed = readEventForm(request.body)
      const reject = (status: number, message: string) =>
        sendEventPage(reply, id, { status, notice: alertMessage(message), typed })

      const { input, error } = parseEvent(typed)
      if (!input) return reject(422, error)
      const refusal = await updateEvent(app.db, id, input)
      if (refusal) return reject(409, refusal)
      return reply.redirect(eventUrl(id), 303)
    },
  )

  app.post(
    '/organizador/eventos/:eventId/publicar',
    { onRequest: requireEventOwner },
    async (request, reply) => {
      const { id } = currentEvent(request)
      const refusal = await publishEvent(app.db, id)
      if (refusal) return sendEventPage(reply, id, { status: 409, notice: alertMessage(refusal) })
      return reply.redirect(eventUrl(id), 303)
    },
  )
}
