import type { FastifyReply } from 'fastify'
import type { Role } from '../auth/guards.ts'
import { html, type Html } from './html.ts'

export interface NavLink {
  href: string
  label: string
  for: readonly (Role | 'visitor')[]
}

const style = html`<style>
  body { font-family: system-ui, sans-serif; max-width: 60rem; margin: 0 auto; padding: 1rem; line-height: 1.5; }
  nav { display: flex; flex-wrap: wrap; gap: 1rem; align-items: center; border-bottom: 1px solid #ccc; padding-bottom: 1rem; }
  label { display: block; margin: 0.75rem 0; }
  label input { display: block; width: 100%; max-width: 24rem; padding: 0.4rem; box-sizing: border-box; }
  [role="alert"] { color: #a00; font-weight: bold; }
</style>`

export function sendPage(
  reply: FastifyReply,
  page: { title: string; body: Html; status?: number },
): FastifyReply {
  const { user } = reply.request
  const links = reply.server.nav.filter((link) => link.for.includes(user?.role ?? 'visitor'))
  const document = html`<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${page.title}</title>
${style}
</head>
<body>
<nav>
${links.map((link) => html`<a href="${link.href}">${link.label}</a>\n`)}
${user && html`<form method="post" action="/sair"><button>Sair</button></form>`}
</nav>
<main>
<h1>${page.title}</h1>
${page.body}
</main>
</body>
</html>
`
  return reply
    .code(page.status ?? 200)
    .header('cache-control', 'no-store')
    .type('text/html; charset=utf-8')
    .send(document.toString())
}

export function sendError(
  reply: FastifyReply,
  status: number,
  title: string,
  message: string,
): FastifyReply {
  return sendPage(reply, { status, title, body: html`<p>${message}</p>` })
}

export function sendNotFound(reply: FastifyReply): FastifyReply {
  return sendError(reply, 404, 'Página não encontrada', 'O endereço aberto não existe.')
}

export function sendBadRequest(reply: FastifyReply, status: number): FastifyReply {
  return sendError(reply, status, 'Requisição inválida', 'Não foi possível atender ao pedido enviado.')
}
