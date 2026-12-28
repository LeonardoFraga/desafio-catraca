import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { parseEmail } from '../src/auth/email.ts'
import { sessionCookie, startTestApp, type TestApp } from './helpers.ts'

let t: TestApp

before(async () => {
  t = await startTestApp()
})

after(() => t.close())

function post(url: string, fields: Record<string, string> | string, headers = {}) {
  return t.app.inject({
    method: 'POST',
    url,
    headers: { 'content-type': 'application/x-www-form-urlencoded', ...headers },
    payload: new URLSearchParams(fields).toString(),
  })
}

function openAccountPage(cookie: string) {
  return t.app.inject({ url: '/conta', headers: { cookie } })
}

async function countUsers(where = 'true'): Promise<number> {
  const { rows } = await t.db.query(`SELECT count(*) AS total FROM users WHERE ${where}`)
  return rows[0].total
}

test('F01-AC7: o cadastro cria participante e já abre a sessão', async () => {
  const response = await post('/cadastro', {
    name: '  Ana <b>"T"</b> ',
    email: ' Ana@Example.com ',
    password: 'segredo-ana',
  })
  assert.equal(response.statusCode, 303)
  assert.equal(response.headers.location, '/')

  const cookie = response.cookies[0]
  assert.equal(cookie?.httpOnly, true)
  assert.equal(cookie?.sameSite, 'Lax')
  assert.equal(cookie?.path, '/')
  assert.equal(cookie?.maxAge, 604800)

  const page = await openAccountPage(sessionCookie(response))
  assert.equal(page.statusCode, 200)
  assert.match(page.body, /<dd>Ana &lt;b&gt;&quot;T&quot;&lt;\/b&gt;<\/dd>/)
  assert.match(page.body, /<dd>ana@example\.com<\/dd>/)
  assert.match(page.body, /<dd>Participante<\/dd>/)
})

test('F01-AC7: cadastro inválido volta ao formulário sem criar conta', async () => {
  const total = await countUsers()
  const missing = 'Preencha nome, e-mail e senha.'
  const cases: [string, number, string][] = [
    ['name=+&email=x@example.com&password=a', 422, missing],
    ['name=X&password=a', 422, missing],
    ['name=X&email=x@example.com', 422, missing],
    ['name=a%00b&email=x@example.com&password=a', 422, missing],
    ['name=a&name=b&email=x@example.com&password=a', 422, missing],
    ['name=X&email=sem-arroba&password=a', 422, 'E-mail inválido.'],
    ['name=X&email=ORG.A@Catraca.TEST&password=a', 409, 'Já existe uma conta com este e-mail.'],
  ]
  for (const [fields, status, message] of cases) {
    const response = await post('/cadastro', fields)
    assert.equal(response.statusCode, status, fields)
    assert.ok(response.body.includes(message), fields)
    assert.equal(response.cookies.length, 0)
  }
  assert.equal(await countUsers(), total)
})

test('o formulário devolve nome e e-mail, nunca a senha', async () => {
  const { body } = await post('/cadastro', {
    name: 'Nome "digitado"',
    email: 'sem-arroba',
    password: 'segredo-digitado',
  })
  assert.match(body, /value="Nome &quot;digitado&quot;"/)
  assert.match(body, /value="sem-arroba"/)
  assert.doesNotMatch(body, /segredo-digitado/)
})

test('F01-AC8: sair apaga a sessão, e o cookie antigo deixa de valer', async () => {
  const cookie = await t.login('participante@catraca.test', 'participante-1')
  assert.equal((await openAccountPage(cookie)).statusCode, 200)

  const response = await post('/sair', {}, { cookie })
  assert.equal(response.statusCode, 303)
  assert.equal(response.headers.location, '/')
  assert.equal(response.cookies[0]?.value, '')

  const page = await openAccountPage(cookie)
  assert.equal(page.statusCode, 303)
  assert.equal(page.headers.location, '/entrar')
})

test('F01-AC8: a entrada exige a senha certa e ignora a caixa do e-mail', async () => {
  for (const [email, password] of [
    ['participante@catraca.test', 'errada'],
    ['ninguem@catraca.test', 'participante-1'],
    ['', ''],
  ] as const) {
    const response = await post('/entrar', { email, password })
    assert.equal(response.statusCode, 401)
    assert.match(response.body, /E-mail ou senha incorretos\./)
    assert.equal(response.cookies.length, 0)
  }
  const cookie = await t.login(' Participante@Catraca.TEST ', 'participante-1')
  assert.equal((await openAccountPage(cookie)).statusCode, 200)
})

test('entrar de novo encerra a sessão anterior do navegador', async () => {
  const cookie = await t.login('participante@catraca.test', 'participante-1')
  const fields = { email: 'org.a@catraca.test', password: 'organizador-a' }
  await post('/entrar', fields, { cookie })
  assert.equal((await openAccountPage(cookie)).statusCode, 303)
})

test('sessão vencida não vale', async () => {
  const cookie = await t.login('org.b@catraca.test', 'organizador-b')
  await t.db.query(
    "UPDATE sessions SET expires_at = now() WHERE user_id = (SELECT id FROM users WHERE email = 'org.b@catraca.test')",
  )
  assert.equal((await openAccountPage(cookie)).statusCode, 303)
})

test('F01-AC9: o cadastro não oferece nem aceita papel de organizador', async () => {
  const form = await t.app.inject('/cadastro')
  const fields = [...form.body.matchAll(/<(?:input|select)[^>]* name="([^"]+)"/g)].map(([, name]) => name)
  assert.deepEqual(fields, ['name', 'email', 'password'])

  const forged = { name: 'F', password: 'a', role: 'organizer', papel: 'organizador' }
  await post('/cadastro', { ...forged, email: 'falso1@example.com' })
  await t.app.inject({
    method: 'POST',
    url: '/cadastro',
    payload: { ...forged, email: 'falso2@example.com' },
  })
  assert.equal(await countUsers("email LIKE 'falso%' AND role = 'participant'"), 2)
  assert.equal(await countUsers("role = 'organizer'"), 2)
})

test('nem senha nem token ficam em claro no banco', async () => {
  const cookie = await t.login('org.a@catraca.test', 'organizador-a')
  const token = cookie.split('=')[1]
  const { rows } = await t.db.query(
    `SELECT (SELECT count(*) FROM sessions WHERE token_hash = $1)
          + (SELECT count(*) FROM users WHERE password_hash LIKE '%organizador-a%') AS total`,
    [token],
  )
  assert.equal(rows[0].total, 0)
})

test('parseEmail apara, põe em minúsculas e recusa o que não é e-mail', () => {
  assert.equal(parseEmail(' Ana@Example.COM '), 'ana@example.com')
  for (const value of [
    undefined,
    null,
    1,
    ['a@b.co'],
    '',
    'a',
    'a@',
    '@b.co',
    'a@b',
    'a b@c.co',
    'a@b@c.co',
    'a\0@b.co',
    `${'a'.repeat(250)}@b.co`,
  ]) {
    assert.equal(parseEmail(value), null, String(value))
  }
})

test('corpo que o servidor não aceita mantém o status e mostra Requisição inválida', async () => {
  const cases = [
    { type: 'application/xml', payload: '<a/>', status: 415 },
    { type: 'application/json', payload: '{', status: 400 },
    { type: 'application/x-www-form-urlencoded', payload: 'x'.repeat(2_000_000), status: 413 },
  ]
  for (const { type, payload, status } of cases) {
    const response = await t.app.inject({
      method: 'POST',
      url: '/entrar',
      headers: { 'content-type': type },
      payload,
    })
    assert.equal(response.statusCode, status, type)
    assert.match(response.body, /<h1>Requisição inválida<\/h1>/)
  }
})
