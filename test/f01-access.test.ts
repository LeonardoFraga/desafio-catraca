import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { sessionCookie, startTestApp, type TestApp } from './helpers.ts'

let t: TestApp
let organizer: string
let participant: string

before(async () => {
  t = await startTestApp()
  organizer = await t.login('org.a@catraca.test', 'organizador-a')
  participant = await t.login('participante@catraca.test', 'participante-1')
})

after(() => t.close())

function open(url: string, cookie = '') {
  return t.app.inject({ url, headers: { cookie } })
}

test('F01-AC5: cada conta da seed entra com o próprio papel e destino', async () => {
  for (const [email, password, destination, role] of [
    ['org.a@catraca.test', 'organizador-a', '/organizador', 'Organizador'],
    ['org.b@catraca.test', 'organizador-b', '/organizador', 'Organizador'],
    ['participante@catraca.test', 'participante-1', '/', 'Participante'],
  ] as const) {
    const response = await t.app.inject({
      method: 'POST',
      url: '/entrar',
      payload: { email, password },
    })
    assert.equal(response.headers.location, destination)
    const page = await open('/conta', sessionCookie(response))
    assert.ok(page.body.includes(`<dt>Papel</dt><dd>${role}</dd>`), email)
  }
})

test('F01-AC10: só o organizador acessa a área de organizador', async () => {
  const allowed = await open('/organizador', organizer)
  assert.equal(allowed.statusCode, 200)
  assert.match(allowed.body, /<h1>Área do organizador<\/h1>/)
  assert.equal(allowed.headers['cache-control'], 'no-store')

  const denied = await open('/organizador', participant)
  assert.equal(denied.statusCode, 403)
  assert.match(denied.body, /<h1>Acesso negado<\/h1>/)
  assert.doesNotMatch(denied.body, /Área do organizador/)

  const visitor = await open('/organizador')
  assert.equal(visitor.statusCode, 303)
  assert.equal(visitor.headers.location, '/entrar')
})

test('o menu mostra só o que serve a cada perfil, inclusive na página de erro', async () => {
  const labels = (body: string) => {
    const nav = body.slice(body.indexOf('<nav>'), body.indexOf('</nav>'))
    return [...nav.matchAll(/>([^<>\n]+)</g)].map(([, label]) => label)
  }
  for (const url of ['/', '/nao-existe']) {
    assert.deepEqual(labels((await open(url)).body), ['Eventos', 'Entrar', 'Criar conta'])
    assert.deepEqual(labels((await open(url, participant)).body), ['Eventos', 'Meus ingressos', 'Minha conta', 'Sair'])
    assert.deepEqual(labels((await open(url, organizer)).body), [
      'Eventos',
      'Área do organizador',
      'Minha conta',
      'Sair',
    ])
  }
})

test('envio a partir de outro site é recusado, sem efeito', async () => {
  const host = new URL(t.url).host
  const signUp = (email: string, origin?: string) =>
    fetch(`${t.url}/cadastro`, {
      method: 'POST',
      redirect: 'manual',
      headers: origin === undefined ? {} : { origin },
      body: new URLSearchParams({ name: 'M', email, password: 'a' }),
    })

  for (const origin of ['http://malicioso.example', 'http://127.0.0.1:1', 'null', '']) {
    assert.equal((await signUp('recusado@example.com', origin)).status, 403, origin)
  }
  const { rows } = await t.db.query(
    "SELECT count(*) AS total FROM users WHERE email = 'recusado@example.com'",
  )
  assert.equal(rows[0].total, 0)

  assert.equal((await signUp('mesma@example.com', `http://${host}`)).status, 303)
  assert.equal((await signUp('sem@example.com')).status, 303)
})

test('falha inesperada dá 500 sem detalhe na tela', async () => {
  await t.db.query('ALTER TABLE sessions RENAME TO sessions_fora')
  const response = await open('/', participant)
  await t.db.query('ALTER TABLE sessions_fora RENAME TO sessions')
  assert.equal(response.statusCode, 500)
  assert.match(response.body, /<h1>Algo deu errado<\/h1>/)
  assert.doesNotMatch(response.body, /sessions/)
})
