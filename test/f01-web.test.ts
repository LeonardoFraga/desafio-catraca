import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { buildApp } from '../src/app.ts'
import { formField } from '../src/web/forms.ts'
import { html } from '../src/web/html.ts'
import { createTestDatabase, startTestApp, type TestApp } from './helpers.ts'

let t: TestApp

before(async () => {
  t = await startTestApp()
})

after(() => t.close())

test('todo valor interpolado sai escapado, menos o que a própria tag criou', () => {
  const value = `<script>alert("x" & 'y')</script>`
  const escaped = '&lt;script&gt;alert(&quot;x&quot; &amp; &#39;y&#39;)&lt;/script&gt;'
  assert.equal(html`<p title="${value}">${value}</p>`.toString(), `<p title="${escaped}">${escaped}</p>`)
  assert.equal(
    html`<ul>${['<a>', '<b>'].map((item) => html`<li>${item}</li>`)}</ul>`.toString(),
    '<ul><li>&lt;a&gt;</li><li>&lt;b&gt;</li></ul>',
  )
  assert.equal(html`[${null}${undefined}${false}${0}]`.toString(), '[0]')
})

test('campo de formulário ausente, repetido, não texto ou com byte nulo vira vazio', () => {
  assert.equal(formField({ a: ' x ' }, 'a'), ' x ')
  for (const body of [undefined, null, 'texto', {}, { a: ['x', 'y'] }, { a: 1 }, { a: 'x\0y' }]) {
    assert.equal(formField(body, 'a'), '')
  }
  assert.equal(formField({}, 'toString'), '')
})

test('F01-AC1: o produto responde assim que a porta abre', async () => {
  const home = await fetch(t.url)
  assert.equal(home.status, 200)
  assert.equal(home.headers.get('cache-control'), 'no-store')
  const health = await fetch(`${t.url}/health`)
  assert.equal(health.status, 200)
  assert.equal(await health.text(), 'ok')
})

test('rota inexistente dá 404 em HTML', async () => {
  const response = await t.app.inject('/nao-existe')
  assert.equal(response.statusCode, 404)
  assert.match(response.headers['content-type'] as string, /text\/html/)
  assert.match(response.body, /<h1>Página não encontrada<\/h1>/)
})

test('endereço malformado mostra Requisição inválida, menos na API', async () => {
  const page = await fetch(`${t.url}/%ZZ`)
  assert.equal(page.status, 400)
  assert.match(page.headers.get('content-type') ?? '', /text\/html/)
  assert.match(await page.text(), /<h1>Requisição inválida<\/h1>/)

  const api = await fetch(`${t.url}/api/partner/tickets/%ZZ`)
  assert.equal(api.status, 401)
  assert.match(api.headers.get('content-type') ?? '', /application\/json/)
  assert.deepEqual(await api.json(), { error: 'unauthorized' })
})

test('reiniciar mantém o banco e troca o endereço', async () => {
  await t.db.query("UPDATE users SET created_at = '2020-01-01' WHERE email = 'org.a@catraca.test'")
  await t.restart()
  assert.equal((await fetch(t.url)).status, 200)
  const { rows } = await t.db.query(
    "SELECT count(*) AS total, count(*) FILTER (WHERE created_at = '2020-01-01') AS antigas FROM users",
  )
  assert.deepEqual(rows[0], { total: 3, antigas: 1 })
})

test('ao encerrar, o que um plugin iniciou ainda usa o banco', async () => {
  const database = await createTestDatabase()
  const app = await buildApp({ ...t.app.config, databaseUrl: database.databaseUrl })
  let total = 0
  app.register(async (plugin) => {
    plugin.addHook('onClose', async () => {
      const { rows } = await plugin.db.query('SELECT count(*) AS total FROM users')
      total = rows[0].total
    })
  })
  await app.ready()
  await app.close()
  await database.drop()
  assert.equal(total, 3)
})
