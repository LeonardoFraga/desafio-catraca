import type { FastifyInstance } from 'fastify'
import { html } from './html.ts'
import { sendPage } from './pages.ts'

export async function provisionalRoutes(app: FastifyInstance): Promise<void> {
  app.get('/', async (_request, reply) =>
    sendPage(reply, { title: 'Eventos', body: html`<p>Nenhum evento à venda.</p>` }),
  )

  app.get('/organizador', async (_request, reply) =>
    sendPage(reply, {
      title: 'Área do organizador',
      body: html`<p>Você ainda não tem eventos.</p>`,
    }),
  )
}
