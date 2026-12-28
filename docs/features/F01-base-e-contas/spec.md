# F01. Base e contas: spec

Atende F01-AC1 a F01-AC10 de `docs/prd.md`. Tudo que as features F02 a F06 usam daqui está na seção 11.

## 1. Versões

Fixadas sem `^`. A combinação foi testada em container: checagem de tipos, execução direta de `.ts` e testes.

| Item | Versão |
|---|---|
| Imagem da aplicação | `node:24.24.0-alpine3.25` |
| Imagem do banco | `postgres:17.12-alpine3.25` |
| `fastify` | 5.12.10 |
| `@fastify/cookie` | 11.1.6 |
| `@fastify/formbody` | 9.0.2 |
| `pg` | 8.23.1 |
| `typescript` | 7.1.2 |
| `@types/node` | 24.19.5 (linha 24, igual ao Node; a `latest` é da linha 26) |
| `@types/pg` | 8.23.1 |

O Node 24 apaga os tipos e executa. Ele não confere tipos nem lê o `tsconfig.json`, então o TypeScript entra só nos gates. `tsconfig.json`: `strict`, `noEmit`, `target` e `lib` `esnext`, `module` `nodenext`, `types: ["node"]`, `allowImportingTsExtensions`, `verbatimModuleSyntax`, `erasableSyntaxOnly`, `noUncheckedIndexedAccess`; `include`: `src`, `db`, `test`.

Consequências para todo o código: imports relativos terminam em `.ts`, tipos usam `import type`, e não há `enum`, `namespace` nem propriedade declarada no construtor.

`package.json` tem `"private": true` e `"type": "module"`. O lockfile é gerado em container, sem `npm install` na máquina:

```sh
docker run --rm -v "$PWD":/app -w /app node:24.24.0-alpine3.25 npm install --package-lock-only
```

## 2. Arquivos da F01

```
package.json  package-lock.json  tsconfig.json  .dockerignore
Dockerfile  compose.yml  README.md
scripts/gates.sh  scripts/compose.gates.yml
db/pool.ts  db/migrate.ts  db/seed.ts  db/migrations/001_schema.sql
src/server.ts  src/app.ts  src/config.ts
src/auth/{password,session,guards,email,routes}.ts
src/web/{html,pages,forms,provisional}.ts
test/helpers.ts  test/f01-*.test.ts
```

## 3. Ambiente

### Comandos

| `npm run` | Executa |
|---|---|
| `up` | `docker compose up -d --build --wait --wait-timeout 180` |
| `down` | `docker compose down --remove-orphans` |
| `gates` | `bash scripts/gates.sh` |

São comandos do Docker e do shell, iguais em Linux e macOS, e não usam nenhum pacote do projeto. Por isso dispensam `npm install`. O script precisa funcionar no bash 3.2 do macOS.

### `compose.yml`

- `name: catraca`. A variável `COMPOSE_PROJECT_NAME` prevalece sobre esse nome.
- `db`: sem `ports`. Volume nomeado `pgdata`. Healthcheck `pg_isready -h 127.0.0.1 -U catraca`: o `-h` evita aceitar o servidor provisório, só de socket, da primeira subida.
- `app`: `build` com `target: app`, `ports: "${WEB_PORT:-4300}:3000"`, espera o banco saudável. Healthcheck com o `wget` da imagem em `http://127.0.0.1:3000/health`.
- `app` recebe `DATABASE_URL` e `PARTNER_API_KEY` sem valor (repassa o da máquina, se houver). Não recebe `GATEWAY_*`.
- Usuário, senha e banco são `catraca`. Só a rede interna alcança o banco.

A única porta publicada é a `WEB_PORT`. O projeto não usa 5000, 7000, 5432, 5433 nem 5436 na máquina.

### `Dockerfile`

Três estágios. `base` copia `package.json` e `package-lock.json`. `app` faz `npm ci --omit=dev`, copia o código, usa `USER node` e executa `node src/server.ts`. `gates` faz `npm ci`, copia o código e executa:

```sh
npx tsc && node --test --test-reporter=spec 'test/**/*.test.ts'
```

`.dockerignore`: `node_modules`, `.git`, `.env`, `docs`, `*.md`.

### Gates isolados

`scripts/gates.sh` usa `scripts/compose.gates.yml`, com projeto `catraca-gates-$$-$RANDOM` passado por `-p`, que prevalece sobre `COMPOSE_PROJECT_NAME`. Constrói, roda `docker compose run --rm gates` e devolve o código de saída dele. Um `trap` em `EXIT` executa `down -v --remove-orphans --rmi local`, também em falha ou interrupção.

O banco dos gates usa `tmpfs` e nenhuma porta é publicada. Assim, os gates rodam com o produto de pé e em vários worktrees ao mesmo tempo. O serviço `gates` recebe `NODE_ENV=test`, `DATABASE_URL`, `GATEWAY_FAST_MS=100-200` e `GATEWAY_SLOW_MS=1500-2000`.

## 4. Configuração

`src/config.ts` é o único lugar que lê variáveis de ambiente.

```ts
export type MsRange = readonly [min: number, max: number]
export interface Config {
  databaseUrl: string
  partnerApiKey: string
  gatewayFastMs: MsRange
  gatewaySlowMs: MsRange
}
export function loadConfig(env: NodeJS.ProcessEnv): Config
```

| Variável | Padrão | Observação |
|---|---|---|
| `WEB_PORT` | `4300` | Lida só pelo `compose.yml`. No container a porta é sempre 3000 |
| `DATABASE_URL` | nenhum | Ausente: erro ao iniciar |
| `PARTNER_API_KEY` | `catraca-parceiro-dev` | Vazia conta como ausente. Documentada no README |
| `GATEWAY_FAST_MS` | `2000-4000` | Formato `min-max`, em milissegundos |
| `GATEWAY_SLOW_MS` | `31000-38000` | Idem |

As duas `GATEWAY_*` só são lidas com `NODE_ENV=test`; fora disso vale o padrão, como pede o PRD. Valor fora do formato é erro ao iniciar. Os padrões ficam dentro das faixas do PRD, com folga para a entrega da resposta.

## 5. Início do processo

`buildApp(config)` monta tudo, e `src/server.ts` só a chama e abre a porta 3000:

1. cria o pool;
2. aplica as migrações;
3. aplica a seed;
4. registra as rotas.

A porta só abre depois disso, então o healthcheck só passa com o produto pronto. Se algo falhar, o processo sai com erro e `npm run up` também falha.

`SIGTERM` e `SIGINT` chamam `app.close()`, que encerra o pool por último, e saem com 0.

**Migração.** `migrate(db)` cria `schema_migrations (name text primary key, applied_at timestamptz)` e aplica em ordem alfabética os arquivos de `db/migrations/` que faltam, cada um em uma transação junto com o próprio registro. Não há reversão.

**Seed.** `seed(db)` insere as três contas com `ON CONFLICT (email) DO UPDATE`, regravando nome, senha e papel. Rodar de novo não duplica e restaura a credencial documentada.

| Conta | Nome | E-mail | Senha |
|---|---|---|---|
| Organizador A | `Organizador A` | `org.a@catraca.test` | `organizador-a` |
| Organizador B | `Organizador B` | `org.b@catraca.test` | `organizador-b` |
| Participante | `Participante` | `participante@catraca.test` | `participante-1` |

## 6. Banco

Esquema completo do produto, em `db/migrations/001_schema.sql`. Nenhuma feature posterior precisa de migração.

```sql
CREATE TABLE users (
  id            integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name          text NOT NULL,
  email         text NOT NULL UNIQUE CHECK (email = lower(email)),
  password_hash text NOT NULL,
  role          text NOT NULL CHECK (role IN ('organizer', 'participant')),
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE sessions (
  token_hash text PRIMARY KEY,
  user_id    integer NOT NULL REFERENCES users (id),
  expires_at timestamptz NOT NULL
);

CREATE TABLE events (
  id           text PRIMARY KEY,
  organizer_id integer NOT NULL REFERENCES users (id),
  name         text NOT NULL,
  venue        text NOT NULL,
  starts_at    timestamptz NOT NULL,
  capacity     integer NOT NULL CHECK (capacity >= 1),
  price_cents  integer NOT NULL CHECK (price_cents > 0),
  status       text NOT NULL DEFAULT 'draft'
               CHECK (status IN ('draft', 'published', 'cancelled')),
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX events_organizer_idx ON events (organizer_id);

CREATE TABLE tickets (
  id            text PRIMARY KEY,
  code          text NOT NULL UNIQUE CHECK (code ~ '^[A-Z0-9]{8}$'),
  event_id      text NOT NULL REFERENCES events (id),
  buyer_id      integer REFERENCES users (id),
  buyer_email   text NOT NULL,
  price_cents   integer NOT NULL CHECK (price_cents > 0),
  status        text NOT NULL DEFAULT 'pending'
                CHECK (status IN ('pending', 'confirmed', 'declined', 'cancelled', 'refunded')),
  checked_in_at timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX tickets_event_status_idx ON tickets (event_id, status);
CREATE INDEX tickets_buyer_idx ON tickets (buyer_id);

CREATE TABLE gateway_charges (
  ticket_id    text PRIMARY KEY REFERENCES tickets (id),
  outcome      text NOT NULL CHECK (outcome IN ('approved', 'declined')),
  respond_at   timestamptz NOT NULL,
  delivered_at timestamptz
);
CREATE INDEX gateway_charges_due_idx ON gateway_charges (respond_at) WHERE delivered_at IS NULL;
```

- `buyer_id` é nulo nas vendas da API. `tickets.price_cents` é o valor pago.
- Não há coluna para número de cartão nem contador de vagas.
- `capacity` e `price_cents` vão até 2.147.483.647. Quem valida formulário (F02) rejeita acima disso, para não virar erro 500.
- O pool converte `bigint` para número. `count(*)` e `sum()` de inteiros chegam como `number`, não como texto.
- IDs de evento e ingresso: `newId('evt')` e `newId('tkt')`, prefixo mais 16 caracteres hexadecimais aleatórios.

## 7. Composição do app

`src/app.ts` separa dois escopos do Fastify:

```ts
app.get('/health', async () => 'ok')

app.register(async (web) => {
  await setupWeb(web)               // cookie, formbody, origem, sessão, páginas de erro
  web.register(authRoutes)
  web.register(provisionalRoutes)   // F02 troca por eventRoutes
})
```

- **`web`**: telas. Cada feature acrescenta `web.register(xxxRoutes)`.
- **API de parceiros**: F03 acrescenta fora de `web` a linha `app.register(partnerRoutes, { prefix: '/api/partner' })`. Como fica em outro escopo, a API não herda sessão, checagem de origem, formulários nem páginas HTML de erro. O plugin define o próprio `onRequest`, `setErrorHandler` e, se quiser, `setNotFoundHandler`.

Uma feature é uma função `async (app: FastifyInstance) => void`. O que ela inicia sozinha, como o laço do gateway, começa em `onReady` e para em `onClose`, no mesmo plugin.

O menu é a constante `nav: NavLink[]`, também em `src/app.ts`, ao lado dos registros, e exposta como `app.nav`, de onde `sendPage` a lê. Assim F03 inclui "Meus ingressos" com uma linha, sem tocar em `src/web/`.

## 8. Contas e acesso

**Senha.** `scrypt` assíncrono do Node, sal de 16 bytes, guardado como `sal:hash` em hexadecimal, comparado com `timingSafeEqual`.

**Sessão.** Token de 32 bytes aleatórios no cookie `catraca_session` (`HttpOnly`, `SameSite=Lax`, `Path=/`, 7 dias). O banco guarda só o SHA-256 dele. Sem `Secure`, porque o produto roda em `http://localhost`. Abrir sessão apaga a que o navegador trazia. A cada requisição de `web`, `request.user` recebe a conta da sessão válida ou `null`.

Cookies não distinguem porta. Dois ambientes em `localhost` no mesmo perfil de navegador derrubam a sessão um do outro.

**Proteção.** `requireRole(...papéis)` é um gancho `onRequest`, então atua antes de ler o corpo e vale para `GET` e `POST`. Sem papéis, exige apenas login.

| Quem chega | Resposta |
|---|---|
| Visitante | `303` para `/entrar` |
| Logado com outro papel | `403`, página `Acesso negado` |
| Papel aceito | segue |

**Envio a partir de outro site.** Em `web`, todo método além de `GET`, `HEAD` e `OPTIONS` passa por uma checagem: se houver cabeçalho `Origin` e o host dele, com porta, for diferente do `Host`, a resposta é `403`, sem efeito. `Origin: null` também é recusado. Navegadores sempre enviam `Origin` em formulários `POST`; `curl` não envia e passa. Não há token em formulário. O layout não pode definir `Referrer-Policy: no-referrer`, que transformaria a origem legítima em `null`.

### Rotas

| Rota | Quem | Comportamento |
|---|---|---|
| `GET /` | todos | Provisória: título `Eventos` e `Nenhum evento à venda.` |
| `GET /cadastro` | todos | Campos `name`, `email`, `password`. Nada sobre papel |
| `POST /cadastro` | todos | Cria participante, abre sessão, `303` para `/` |
| `GET /entrar` | todos | Campos `email`, `password` |
| `POST /entrar` | todos | Abre sessão. `303` para `/organizador` (organizador) ou `/` (participante) |
| `POST /sair` | todos | Apaga a sessão no banco e o cookie, `303` para `/` |
| `GET /conta` | logado | `Minha conta`: nome, e-mail e papel (`Organizador` ou `Participante`) |
| `GET /organizador` | organizador | Provisória: título `Área do organizador` e `Você ainda não tem eventos.` |
| `GET /health` | todos | `200`, `ok` |

`/conta` é a página que exige login antes de existir "Meus ingressos", e mostra o papel de cada conta.

**Cadastro.** Nome e e-mail são aparados; o e-mail vai para minúsculas. O papel é sempre `participant`, fixo no `INSERT`; qualquer outro campo enviado é ignorado. Erros voltam ao formulário com nome e e-mail preenchidos, nunca a senha:

| Situação | Status | Mensagem |
|---|---|---|
| Campo vazio | `422` | `Preencha nome, e-mail e senha.` |
| E-mail mal formado | `422` | `E-mail inválido.` |
| E-mail já usado (violação de `UNIQUE`) | `409` | `Já existe uma conta com este e-mail.` |
| Entrada com e-mail ou senha errados | `401` | `E-mail ou senha incorretos.` |

Não há tamanho mínimo de senha, porque o PRD não pede. Os formulários usam `novalidate`, para que o servidor seja sempre quem responde.

### Páginas provisórias

`src/web/provisional.ts` contém `GET /` e `GET /organizador`. Ao registrar `eventRoutes`, a F02 remove a linha `provisionalRoutes`, apaga o arquivo e assume as duas rotas. Precisa manter o título `Área do organizador`, conferido pelos testes da F01. Os testes da F01 não conferem os textos provisórios.

## 9. Telas e erros

`html` é uma template tag que escapa `& < > " '` em todo valor interpolado. Só um `Html`, criado pela própria tag, entra sem escape. Listas são concatenadas; `null`, `undefined` e `false` somem. Não existe atalho para HTML cru. Atributos sempre entre aspas.

`sendPage` monta o documento em `pt-BR` com menu, título em `<title>` e `<h1>`, estilo mínimo embutido e sem JavaScript. Toda página sai com `Cache-Control: no-store`, para que voltar no navegador depois de sair não mostre dados. Não use `text-transform`, que altera os textos fixos do PRD.

Menu: `Eventos` para todos; `Entrar` e `Criar conta` para visitante; `Área do organizador` para organizador; `Minha conta` e o botão `Sair` para logados.

| Erro em `web` | Resposta |
|---|---|
| Rota ou recurso inexistente | `404`, `Página não encontrada`, idêntica em todos os casos |
| Erro 4xx do Fastify (corpo grande, tipo não aceito) | O próprio status, `Requisição inválida` |
| Byte nulo que chegou ao banco (código `22021`) | `400`, `Requisição inválida` |
| Qualquer outro | `500`, `Algo deu errado`, sem detalhe na tela e com o erro no log |

O log registra método, URL e status, nunca o corpo. Erro em conexão ociosa do pool vai para o log e não derruba o processo.

## 10. Testes

`node --test` roda cada arquivo em um processo. `startTestApp` cria um banco novo no servidor dos gates, então arquivos não interferem entre si. Ela sobe o app real em porta livre, e os testes usam `fetch` ou `app.inject`.

A F01 testa: seed repetida, cadastro e suas rejeições, papel forjado, entrada, saída com token antigo, proteção por papel, origem, escape, formato da configuração e restrições do esquema.

## 11. O que as outras features usam

```ts
// db/pool.ts
export type Db = pg.Pool | pg.PoolClient
export function newId(prefix: 'evt' | 'tkt'): string
export function withTransaction<T>(pool: pg.Pool, fn: (tx: pg.PoolClient) => Promise<T>): Promise<T>

// src/app.ts
export function buildApp(config: Config, options?: { logger?: boolean }): Promise<FastifyInstance>
// em toda instância: app.db: pg.Pool, app.config: Config, app.nav: NavLink[]
// em web: request.user: User | null

// src/auth/guards.ts
export type Role = 'organizer' | 'participant'
export interface User { id: number; name: string; email: string; role: Role }
export function requireRole(...roles: Role[]): onRequestAsyncHookHandler
export function currentUser(request: FastifyRequest): User   // lança erro se não houver sessão

// src/auth/email.ts: aparado e em minúsculas, ou null se não for texto ou for mal formado
export function parseEmail(value: unknown): string | null

// src/web/html.ts
export type HtmlValue = Html | string | number | null | undefined | false | HtmlValue[]
export function html(strings: TemplateStringsArray, ...values: HtmlValue[]): Html

// src/web/pages.ts
export interface NavLink { href: string; label: string; for: readonly (Role | 'visitor')[] }
export function sendPage(reply: FastifyReply, page: { title: string; body: Html; status?: number }): FastifyReply
export function sendError(reply: FastifyReply, status: number, title: string, message: string): FastifyReply
export function sendNotFound(reply: FastifyReply): FastifyReply

// src/web/forms.ts: '' se faltar, vier repetido, não for texto ou tiver byte nulo; não apara
export function formField(body: unknown, name: string): string

// test/helpers.ts
export interface TestApp {
  app: FastifyInstance
  db: pg.Pool
  url: string
  login(email: string, password: string): Promise<string>   // valor para o cabeçalho Cookie
  restart(): Promise<void>                                  // mesmo banco; renova app, db e url
  close(): Promise<void>
}
export function startTestApp(overrides?: Partial<Config>): Promise<TestApp>
```

Uso típico em uma feature:

```ts
export async function eventRoutes(app: FastifyInstance) {
  app.register(async (area) => {
    area.addHook('onRequest', requireRole('organizer'))
    area.get('/organizador', async (request, reply) => { /* ... */ })
  })
}
```

Dentro de `withTransaction`, use só `tx`. Consultar `app.db` ali pede uma segunda conexão e pode travar o pool sob carga.

Fuso, formatação de data e de reais ficam com a F02, que é a primeira a precisar deles.
