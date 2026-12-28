# F04. API de parceiros: spec

Atende F04-AC1 a F04-AC12, X03, X05 e X08 de `docs/prd.md`. O formato das rotas é o da seção 2.4 do PRD. O que a F04 usa das outras features está na seção 11 da spec da F01, na 9 da F02 e na 9 da F03.

## 1. Arquivos

```
src/partner/routes.ts       partnerRoutes: as três rotas, 404 e erros
src/partner/auth.ts         requireApiKey
src/partner/url.ts          escapeMalformedPath
test/f04-partner.test.ts    chave, corpo, ordem, formatos, erros e corridas
```

Fora de `src/partner/`, só o ajuste autorizado:

- `src/app.ts`: o import de `escapeMalformedPath` e a opção `rewriteUrl: (request) => escapeMalformedPath(request.url ?? '/')` na criação do Fastify;
- `test/f01-web.test.ts`: no teste `endereço malformado mostra Requisição inválida, menos na API`, a parte da API passa a esperar `401` com `{"error":"unauthorized"}`.

Não há migração, dependência nova nem variável de ambiente nova.

## 2. Chave

```ts
export function requireApiKey(expected: string): onRequestAsyncHookHandler
```

É o único `onRequest` de `partnerRoutes`, registrado antes das rotas. Nessa fase o corpo ainda não foi lido. O Fastify também roda o hook no `setNotFoundHandler` do mesmo plugin, então rota desconhecida e método errado passam por ele.

- A chave esperada é `app.config.partnerApiKey`.
- Compara os resumos SHA-256 das duas chaves com `timingSafeEqual`. O resumo iguala os tamanhos, que `timingSafeEqual` exige e que uma comparação prévia revelaria.
- Cabeçalho ausente, vazio, repetido (o Node junta os valores com vírgula) ou diferente: `401` com `{"error":"unauthorized"}`.
- A chave só vale no cabeçalho `X-Api-Key`. Endereço e `Authorization` não contam.

### Endereço malformado

O roteador recusa `/api/partner/tickets/%ZZ` antes de qualquer hook. Em vez de repetir a checagem da chave em `frameworkErrors`, o endereço é corrigido antes do roteamento:

```ts
// src/partner/url.ts
export function escapeMalformedPath(url: string): string
```

Se a URL começa com `/api/partner/` e `decodeURIComponent` falha no caminho (sem a query), todo `%` do caminho vira `%25`. Nos demais casos, a URL volta igual. Assim `%ZZ` chega como um id comum, que não existe, e a requisição segue o fluxo normal: chave, corpo, evento. Isso preserva a ordem 401, 422, 404 também na compra, o que `frameworkErrors` não permitiria, porque ali o corpo não foi lido.

`frameworkErrors` não muda e continua valendo para as telas.

## 3. Rotas

Declaradas sem o prefixo. Respostas são objetos, que o Fastify serializa com `Content-Type: application/json; charset=utf-8`.

### `GET /events`

`200` com `listEventsOnSale(app.db)`, na ordem que ela devolve. Cada item é montado campo a campo, para que `venue`, `capacity`, `organizerId` e `status` não vazem:

| Campo | Origem |
|---|---|
| `id`, `name` | O evento |
| `startsAt` | `` `${toLocalInput(event.startsAt)}:00-03:00` `` |
| `priceCents` | `event.priceCents`, inteiro |
| `availableSeats` | `event.availableSeats`, inteiro. Evento esgotado continua na lista, com 0 |

Sem evento à venda, `[]`.

### `POST /events/:eventId/purchases`

1. `parseEmail(body?.buyerEmail)` e `parseCard(body?.cardNumber)`. Se um dos dois for `null`: `422` com `{"error":"invalid_request"}`.
2. Se `eventId` tem byte nulo: `404` com `{"error":"event_not_available"}`. O PostgreSQL recusa esse byte em texto e daria 500.
3. `purchaseTicket(app, { eventId, buyerId: null, buyerEmail, charge })`:

| Resultado | Resposta |
|---|---|
| `created` | `202` com `{ ticketId, code, status: 'pending' }` |
| `unavailable` | `404` com `{"error":"event_not_available"}` |
| `sold_out` | `409` com `{"error":"sold_out"}` |

Não há outra consulta ao evento: situação, vaga e preço são decididos dentro da trava, na mesma regra da vitrine. `buyerId` é sempre `null`, mesmo que o e-mail seja de uma conta. É isso que mantém a compra fora de "Meus ingressos".

O e-mail segue a regra do cadastro: aparado, em minúsculas, até 254 caracteres. O cartão é texto com exatamente 16 dígitos, sem aparar.

### `GET /tickets/:ticketId`

Uma consulta em `tickets` pelo `id`, sem filtrar canal nem situação do evento. `200` com `ticketId`, `code`, `eventId`, `status` (o valor do banco, que já é o da API) e `checkedIn`, que é `checked_in_at IS NOT NULL`. O check-in não depende do status: ingresso estornado que já entrou mostra `refunded` com `true`.

Ingresso inexistente ou id com byte nulo: `404` com `{"error":"ticket_not_found"}`. Id longo é só um id que não existe. O limite é o do cabeçalho HTTP.

## 4. Corpo inválido

Só vale um objeto JSON enviado como `application/json`, com ou sem `charset`. Campos extras são ignorados. Todo o resto é `422` com `{"error":"invalid_request"}`, sem abrir transação:

| Caso | Quem recusa |
|---|---|
| JSON quebrado; corpo vazio com `application/json` | Leitor do Fastify, `400` |
| `Content-Type` ausente, desconhecido ou de formulário, com corpo | Leitor do Fastify, `415` |
| Corpo acima de 1 MiB, o limite padrão | Leitor do Fastify, `413` |
| `text/plain`; sem corpo; `null`; array; número; texto | A rota: os campos não existem |
| Campo faltando, de tipo errado ou mal formado | `parseEmail` e `parseCard` |

Os erros do leitor viram `422` no `setErrorHandler`. A rota não precisa tratar cada caso: `body?.campo` em qualquer valor JSON dá `undefined` ou algo que as duas funções recusam.

## 5. Erros

`partnerRoutes` tem os próprios `setNotFoundHandler` e `setErrorHandler`. Nada sob `/api/partner` usa as funções de `src/web/`, por isso não há HTML nem redirecionamento.

| Situação, com chave válida | Resposta |
|---|---|
| Rota desconhecida ou método errado | `404` com `{"error":"not_found"}` |
| Erro 4xx do Fastify em rota existente | `422` com `{"error":"invalid_request"}` |
| Erro 4xx do Fastify em rota desconhecida (`request.is404`), como `DELETE` com JSON quebrado | `404` com `{"error":"not_found"}` |
| Qualquer outro erro | `500` com `{"error":"internal_error"}`, e o erro vai para o log |

O PRD não define `not_found` nem `internal_error`. São a menor resposta no mesmo formato das outras.

**Erro 4xx nunca é registrado nem devolvido.** A mensagem de JSON inválido do Node cita cerca de 10 caracteres do corpo, que podem ser do cartão. O log padrão da requisição traz só método, URL e status. O erro 500 pode ir para o log, porque o cartão morre em `parseCard` e nenhum comando SQL o recebe.

Requisição que nem chega a ser HTTP válido, como método inexistente ou cabeçalho acima de 16 KB, é recusada pelo servidor Node com o JSON padrão do Fastify, sem passar pelo app.

## 6. Testes

Usam `startTestApp` e os atrasos curtos dos gates, e esperam por condição, não por tempo fixo.

| Assunto | Prova |
|---|---|
| Endereço | `escapeMalformedPath`: `%ZZ`, `%FF` e `%` no fim viram `%25`; endereço válido, query malformada e caminho fora da API voltam iguais |
| Chave | Ausente, vazia, errada, prefixo e repetida, nas três rotas, em rota desconhecida, método errado, endereço malformado e corpo quebrado. Chave trocada por `startTestApp({ partnerApiKey })` |
| Formatos | `deepEqual` do corpo inteiro nas três rotas, para pegar campo a mais |
| Corpo | Cada linha da seção 4, com a contagem de ingressos igual antes e depois |
| Ordem | Combinações de 401, 422, 404 e 409 |
| Consulta | Ingresso da API e da vitrine; os cinco status; `checkedIn`; byte nulo e id longo |
| Erros | Com `tickets` renomeada, `500` sem detalhe |
| Vazamento | App com o log ligado e capturado: JSON quebrado com cartão não deixa dígitos no log nem na resposta |
| Conta | Compra com o e-mail de um participante não aparece em `/meus-ingressos` |

**Corridas**, por HTTP real com `fetch`:

- `corrida: 30 compras simultâneas pela API em lotação 5`: nome literal, usado pelo contrato. Em 10 eventos novos, 5 respostas `202`, 25 `409` e 5 ingressos no banco;
- `corrida: 30 compras divididas entre vitrine e API em lotação 5`: 15 de cada canal, exatamente 5 aceitas na soma.

## 7. O que a F06 usa

As três rotas, como o PRD as define. A F06 grava `tickets.checked_in_at`, e a consulta passa a mostrar `checkedIn` verdadeiro sem mudança aqui. O evento cancelado some da listagem e dá `event_not_available` pela situação do evento, também sem mudança.
