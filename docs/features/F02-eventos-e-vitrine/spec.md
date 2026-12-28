# F02. Eventos e vitrine: spec

Atende F02-AC1 a F02-AC9 e X01 de `docs/prd.md`. O que as features F03 a F06 usam daqui está na seção 9. O que a F02 usa da base está na seção 11 de `docs/features/F01-base-e-contas/spec.md`.

## 1. Arquivos

```
src/events/events.ts      tipos, consultas, trava, vagas, criar, editar, publicar
src/events/access.ts      checagem única de acesso ao evento
src/events/format.ts      reais e datas, ida e volta
src/events/form.ts        validação e campos do formulário
src/events/page.ts        página de gestão
src/events/storefront.ts  vitrine
src/events/routes.ts      eventRoutes
test/f02-form.test.ts     validação e formatos, sem banco
test/f02-events.test.ts   rotas, acesso, vagas e corridas
```

Fora de `src/events/`, a F02 só faz a ligação prevista:

- em `src/app.ts`, troca `web.register(provisionalRoutes)` por `web.register(eventRoutes)` e acrescenta, antes dos registros, `web.decorateRequest('event', null)`;
- apaga `src/web/provisional.ts`, como prevê a spec da F01.

Não há migração, dependência nova nem mudança no menu.

## 2. Rotas e telas

| Rota | Quem | Comportamento |
|---|---|---|
| `GET /` | todos | Vitrine |
| `GET /organizador` | organizador | Lista dos próprios eventos |
| `GET /organizador/eventos/novo` | organizador | Formulário de criação |
| `POST /organizador/eventos/novo` | organizador | Cria rascunho, `303` para a página de gestão |
| `GET /organizador/eventos/:eventId` | dono | Página de gestão |
| `POST /organizador/eventos/:eventId` | dono | Salva a edição, `303` para a própria página |
| `POST /organizador/eventos/:eventId/publicar` | dono | Publica, `303` para a página de gestão |

Criar e editar enviam para a mesma URL do formulário. Assim, a tela de erro fica em um endereço que pode ser reaberto.

**Vitrine.** Título `Eventos`. Mostra os eventos publicados, por início e depois por id. Evento sem vaga ou com data passada continua na lista. Sem nenhum, mostra `Nenhum evento à venda.` Cada evento é um item com esta estrutura:

```html
<li id="evt_...">
<h2>Jazz no Porão</h2>
<dl>
<dt>Início</dt><dd>05/12/2026, 21:00</dd>
<dt>Local</dt><dd>Bar do Zé</dd>
<dt>Preço</dt><dd>R$ 100,00</dd>
<dt>Vagas disponíveis</dt><dd>2</dd>
</dl>
</li>
```

**Lista do organizador.** Título `Área do organizador`, link `Criar evento` e uma tabela com nome (link para a gestão), `Início` e `Situação`, na mesma ordem da vitrine. Sem eventos, `Você ainda não tem eventos.`

**Criação.** Título `Criar evento`, botão `Criar evento`.

**Página de gestão.** O título é o nome do evento. A seção 7 define os blocos.

**Situação na tela:** `Rascunho`, `Publicado` ou `Cancelado`.

Em toda tela, cada par `<dt>…</dt><dd>…</dd>` e cada `<p role="alert">…</p>` ocupa uma única linha do HTML. Não há JavaScript, `confirm()` nem `text-transform`.

## 3. Formulário e validação

O mesmo formulário e a mesma validação servem à criação e à edição. Sempre com `novalidate`: quem responde é o servidor.

| Rótulo | `name` | `<input>` | Regra, depois de aparar |
|---|---|---|---|
| `Nome` | `name` | texto | Não vazio |
| `Início` | `startsAt` | `datetime-local` | `AAAA-MM-DDTHH:MM`, com `:00` opcional no fim; data que existe; depois do momento atual |
| `Local` | `venue` | texto | Não vazio |
| `Lotação` | `capacity` | texto, `inputmode="numeric"` | Só dígitos; de 1 a 2.147.483.647 |
| `Preço (R$)` | `price` | texto, `inputmode="decimal"` | Seção 4; de 1 a 2.147.483.647 centavos |

Lotação e preço são campos de texto porque um `type="number"` descarta o que não entende e manda vazio, e a mensagem sairia errada.

Os campos são lidos com `formField`, então ausente, repetido, não texto ou com byte nulo conta como vazio. Os máximos são os da coluna `integer`; sem eles, o banco responderia com erro 500. Nome e local não têm limite próprio: a coluna é `text` e o Fastify já recusa corpo acima de 1 MiB.

A primeira regra que falhar, na ordem da tabela, define a mensagem:

| Situação | Status | Mensagem |
|---|---|---|
| Algum campo vazio | `422` | `Preencha nome, início, local, lotação e preço.` |
| Início em formato inválido ou data que não existe | `422` | `Data e hora de início inválidas.` |
| Início que não está no futuro | `422` | `O início precisa estar no futuro.` |
| Lotação que não seja só dígitos, ou 0 | `422` | `A lotação precisa ser um número inteiro, no mínimo 1.` |
| Lotação acima do máximo | `422` | `A lotação máxima é 2.147.483.647.` |
| Preço em formato inválido, 0 ou negativo | `422` | `O preço precisa ser maior que zero, como 100,00 ou 1.234,56.` |
| Preço acima do máximo | `422` | `O preço máximo é R$ 21.474.836,47.` |
| Edição: lotação abaixo das vagas ocupadas | `409` | `A lotação não pode ficar abaixo das vagas ocupadas (N).` |
| Edição de evento cancelado | `409` | `Este evento foi cancelado e não pode mais ser editado.` |
| Publicação de evento cancelado | `409` | `Este evento foi cancelado e não pode ser publicado.` |

Todo erro volta à mesma tela com a mensagem em `<p role="alert">` e, onde há formulário, com os valores digitados. Na página de gestão, o resumo continua mostrando os valores salvos.

Validação de campos vem antes da trava. Envio com campo inválido para evento cancelado responde `422`; as duas respostas recusam, sem efeito.

As mensagens não usam o texto exato `Evento cancelado`, que é resposta fixa do check-in (R10).

## 4. Reais e datas

**Reais.** O valor é sempre um inteiro de centavos. A leitura aceita:

| Forma | Exemplos | Centavos |
|---|---|---|
| Inteiro | `100` | 10000 |
| Vírgula decimal, até 2 casas | `100,00`, `100,5` | 10000, 10050 |
| Ponto de milhar em grupos de 3 | `1.234,56`, `1.234` | 123456, 123400 |
| Ponto decimal com 1 ou 2 casas, como um campo numérico envia | `100.00`, `100.5` | 10000, 10050 |
| Qualquer uma com `R$` na frente | `R$ 100,00` | 10000 |

Um ponto seguido de 3 dígitos é sempre milhar. Recusa `100,999`, `1,234.56`, `1.23,45`, `0.500`, `1234.567`, `-5`, `1e3` e `abc`. Expressão conferida no Node do projeto:

```ts
/^(?:R\$\s*)?(?:(\d+|[1-9]\d{0,2}(?:\.\d{3})+)(?:,(\d{1,2}))?|(\d+)\.(\d{1,2}))$/
```

A conversão junta reais e centavos como inteiros; não usa `parseFloat`.

`formatReais` escreve `R$ `, com espaço comum, seguido do número em `pt-BR` com 2 casas. Não use `style: 'currency'`: ele põe um espaço especial depois de `R$`, e o texto deixa de bater com `R$ 350,00`. O formulário de edição vem preenchido com o mesmo número, sem `R$`.

**Datas.** O fuso é sempre o de São Paulo, qualquer que seja o do container ou do navegador.

- Leitura: `new Date('AAAA-MM-DDTHH:MM:00-03:00')`. Toda data aceita está no futuro, e São Paulo não tem horário de verão, então o deslocamento é sempre `-03:00`. O JavaScript aceita `2035-02-30` e o empurra para março. Por isso, a existência da data é conferida no calendário em UTC: lida como UTC, ela precisa sair igual à enviada. Conferir no fuso de São Paulo recusaria datas antigas de horário de verão com a mensagem errada.
- Escrita para tela (`05/12/2026, 21:00`) e para o campo (`2026-12-05T21:00`): `Intl.DateTimeFormat` com `timeZone: 'America/Sao_Paulo'` e `hourCycle: 'h23'`.

Salvar o formulário de edição sem mexer em nada não altera nenhum valor.

## 5. Vagas

Existe uma só definição de vaga ocupada, um trecho de SQL em `events.ts` usado por toda consulta:

```sql
(SELECT count(*) FROM tickets WHERE tickets.event_id = events.id AND tickets.status IN ('pending', 'confirmed'))
```

E uma só conta, a função pura `availableSeats(event, occupied)`: zero se o evento está `cancelled`; senão, `capacity - occupied`. Vitrine, gestão e features seguintes passam por ela. Nada guarda contador.

`listEventsOnSale` e a página de gestão leem evento e contagem em um comando só, porque só exibem. Quem decide algo com base na contagem usa a trava, como na seção 6.

## 6. Mudanças no evento

**Criar.** `INSERT` com `newId('evt')` e o `id` da conta logada. A situação é a padrão do banco, `draft`. Nenhum campo do formulário define dono nem situação.

**Editar.** Em `withTransaction`:

1. `lockEvent(tx, id)`;
2. se está `cancelled`, recusa;
3. **em outro comando**, `countOccupiedSeats(tx, id)`;
4. se a lotação nova é menor que a contagem, recusa; igual é aceita;
5. um único `UPDATE` com os cinco campos.

A trava e a contagem não podem estar no mesmo comando: depois de esperar pela trava, a contagem usaria a foto anterior à espera e não veria a compra que acabou de entrar.

**Publicar.** Em `withTransaction`: `lockEvent`; se `cancelled`, recusa; senão, passa `draft` para `published`. Evento já publicado fica como está e responde `303`, para que um clique duplo não vire erro. Publicar não confere a data, conforme a seção 4 do PRD.

`FOR UPDATE` aparece uma só vez no código da F02, dentro de `lockEvent`.

**Edições concorrentes.** Entram em fila pela trava. Cada uma é aplicada inteira ou recusada inteira, e a última aceita fica. Não há aviso de edição simultânea, porque o PRD não pede.

## 7. Página de gestão e encaixes

`sendEventPage` lê de novo o evento e as vagas a cada chamada, então a tela mostra o estado posterior à ação, inclusive nas respostas de erro. Os blocos saem nesta ordem:

| # | Bloco | Aparece quando | Dono |
|---|---|---|---|
| 1 | Aviso (`notice`), logo abaixo do título | A ação teve algo a dizer | quem chamou |
| 2 | Resumo: `Situação`, `Início`, `Local`, `Lotação`, `Preço`, `Vagas disponíveis` | sempre | F02 |
| 3 | Botão `Publicar evento` | `draft` | F02 |
| 4 | Cancelamento | decidido pela F05 | F05 |
| 5 | Check-in e painel | decidido pela F06 | F06 |
| 6 | Título `Editar evento`, formulário e botão `Salvar alterações` | `draft` ou `published` | F02 |

Em evento cancelado, os blocos 3 e 6 somem e o resumo mostra `Cancelado` e `Vagas disponíveis` 0. A URL continua abrindo.

A F02 não cria encaixes vazios. Cada bloco de outra feature é uma função que recebe o evento já lido e devolve `Html` ou `false`, chamada em `page.ts` na posição da tabela:

```ts
${cancellationSection(event)}               // src/cancellation/, ligado pela F03, preenchido pela F05
${await checkinAndPanelSection(db, event)}  // src/checkin/ e src/panel/, ligado pela F06
```

Os nomes são sugestões; a posição e o contrato (`EventWithSeats` entra, `Html | false` sai) são fixos. As rotas dessas ações usam a checagem da seção 8 e ficam abaixo da URL de gestão: `POST /organizador/eventos/:eventId/cancelar` e `POST /organizador/eventos/:eventId/check-in`. Para responder, ou redirecionam com `303` para a gestão, ou chamam `sendEventPage` com `notice`, que é por onde saem as mensagens do check-in.

**Vagas disponíveis** é um rótulo do painel de R12, que ainda não existe na F02. Quando a F06 ligar o painel, ela retira essa linha do resumo, para que o rótulo apareça uma vez só.

**Vitrine e F03.** O botão ou formulário de compra entra em `storefront.ts`, dentro do `<li>`, logo depois do `</dl>`, por uma função da F03 que recebe `EventWithSeats` e a conta (`request.user`, que pode ser `null`) e devolve `Html | false`. É ela que mostra `Ingressos esgotados`, no lugar da compra, quando `availableSeats` é 0. A F02 não escreve esse texto e não esconde o evento: sem vaga, ele aparece com `Vagas disponíveis` 0.

## 8. Acesso ao evento

`requireEventOwner` é a única checagem. É uma lista de dois ganchos `onRequest`, então atua antes de ler o corpo e vale para `GET` e `POST`:

1. `requireRole('organizer')`, da F01;
2. busca por `id = :eventId` **e** `organizer_id` da conta. Achou: guarda em `request.event`. Não achou: `sendNotFound`.

| Quem chega em qualquer rota `/organizador/eventos/:eventId...` | Resposta |
|---|---|
| Visitante | `303` para `/entrar` |
| Participante | `403`, `Acesso negado` |
| Outro organizador | `404`, `Página não encontrada` |
| Qualquer organizador, evento inexistente | `404`, idêntica à anterior, byte a byte |
| Dono | segue |

As respostas de visitante e participante não dependem de o evento existir. Nenhuma recusa traz nome, número ou situação do evento.

O parâmetro da rota precisa se chamar `eventId`. `request.event` foi lido antes da trava: serve para saber qual é o evento, não para decidir. Toda ação que muda algo relê com `lockEvent`. O dono nunca muda, então não precisa ser conferido de novo.

## 9. O que as outras features usam

```ts
// src/events/events.ts
export type EventStatus = 'draft' | 'published' | 'cancelled'
export interface Event {
  id: string
  organizerId: number
  name: string
  venue: string
  startsAt: Date
  capacity: number
  priceCents: number
  status: EventStatus
}
export interface EventWithSeats extends Event { availableSeats: number }

// trava a linha até o fim da transação; null se o evento não existe
export function lockEvent(tx: pg.PoolClient, eventId: string): Promise<Event | null>
// em comando próprio; para decidir, só depois de lockEvent e com o mesmo tx
export function countOccupiedSeats(db: Db, eventId: string): Promise<number>
export function availableSeats(event: Pick<Event, 'status' | 'capacity'>, occupied: number): number
export function listEventsOnSale(db: Db): Promise<EventWithSeats[]>

// src/events/access.ts
export const requireEventOwner: onRequestAsyncHookHandler[]
export function currentEvent(request: FastifyRequest): Event   // lança erro se a rota não usou requireEventOwner

// src/events/page.ts
export function sendEventPage(
  reply: FastifyReply,
  eventId: string,
  options?: { status?: number; notice?: Html; typed?: TypedEvent },   // typed é interno da F02
): Promise<FastifyReply>

// src/events/format.ts
export function formatReais(cents: number): string     // 'R$ 1.234,56'
export function formatDateTime(date: Date): string     // '05/12/2026, 21:00'
export function toLocalInput(date: Date): string       // '2026-12-05T21:00'
```

| Feature | Usa |
|---|---|
| F03 | `lockEvent`, `countOccupiedSeats`, `availableSeats`, `priceCents` da linha travada, encaixe da vitrine, `formatReais`, `formatDateTime` |
| F04 | `listEventsOnSale`. O `startsAt` da API é `toLocalInput(e.startsAt) + ':00-03:00'` |
| F05 | `requireEventOwner`, `currentEvent`, `lockEvent`, `sendEventPage`, encaixe da gestão |
| F06 | As mesmas da F05, `availableSeats` com a contagem da consulta do painel, `formatReais` |

Uso típico em F05 e F06:

```ts
app.post('/organizador/eventos/:eventId/cancelar', { onRequest: requireEventOwner }, async (request, reply) => {
  const { id } = currentEvent(request)
  await withTransaction(app.db, async (tx) => {
    const event = await lockEvent(tx, id)
    // decidir por event.status, não por currentEvent(request).status
  })
  return reply.redirect(`/organizador/eventos/${id}`, 303)
})
```

Compra na F03, dentro da transação: `lockEvent`; se `null` ou diferente de `published`, indisponível; `countOccupiedSeats`; se `availableSeats(event, occupied)` é 0, esgotado; senão, insere com `event.priceCents`.

## 10. Testes

`test/f02-form.test.ts`: tabela completa de preços da seção 4, limites, datas que não existem, início no minuto atual, ida e volta da data com o processo em outro fuso, espaço comum em `formatReais`.

`test/f02-events.test.ts`: cada critério da F02 e X01. Os ingressos são inseridos direto na tabela.

As corridas são provadas com ordem forçada, não por sorte. Uma segunda conexão trava o evento, o teste dispara a requisição, espera até `pg_stat_activity` mostrar uma sessão do banco do teste com `wait_event_type = 'Lock'` e só então confirma a transação. Os nomes dos testes começam com `corrida:`. `app.inject` só envia a requisição quando a promessa é consumida: use `fetch`, ou chame `.then` antes de esperar pela trava.

| Teste | Quem segura a trava | Requisição que espera | Resultado |
|---|---|---|---|
| Lotação | Insere um ingresso `pending` | Edição com lotação igual às vagas ocupadas de antes e preço novo | `409`; nem lotação nem preço mudam |
| Cancelamento | Passa o evento para `cancelled` | Edição válida | `409`; nada muda |
| Cancelamento e publicação | Passa o rascunho para `cancelled` | Publicação | `409`; continua `cancelled` |
| Edições entre si | ninguém | 20 edições simultâneas, cada uma com os cinco valores próprios | Todas `303`; os cinco valores finais são de uma mesma edição |

Sem `FOR UPDATE` em `lockEvent`, ou com a contagem no mesmo comando da trava, o primeiro teste precisa falhar.
