# F03. Compra e gateway: spec

Atende F03-AC1 a F03-AC13, X02 e X04 de `docs/prd.md`. O que F04, F05 e F06 usam daqui está na seção 9. O que a F03 usa está na seção 11 de `docs/features/F01-base-e-contas/spec.md` e na seção 9 de `docs/features/F02-eventos-e-vitrine/spec.md`.

## 1. Arquivos

```
src/gateway/card.ts          parseCard e a tabela de resultados
src/gateway/charges.ts       criar, listar vencidas e entregar cobrança
src/gateway/worker.ts        gatewayWorker, o laço periódico
src/purchases/purchase.ts    purchaseTicket, geração do código, inserção do ingresso
src/purchases/tickets.ts     rótulos de status e ingressos de uma conta
src/purchases/section.ts     bloco de compra da vitrine
src/purchases/routes.ts      purchaseRoutes
src/partner/routes.ts        encaixe vazio da F04
src/cancellation/routes.ts   encaixe vazio da F05
src/cancellation/section.ts  encaixe vazio da F05
test/f03-purchases.test.ts   cartão, código, telas, acesso e corridas
test/f03-gateway.test.ts     resultados, prazos, reinício e falhas do laço
```

Fora das próprias pastas, só a ligação:

- `src/app.ts`: `web.register(purchaseRoutes)` e `web.register(cancellationRoutes)` dentro de `web`; fora dele, `app.register(partnerRoutes, { prefix: '/api/partner' })` e `app.register(gatewayWorker)`; no menu, depois de `Eventos`, `{ href: '/meus-ingressos', label: 'Meus ingressos', for: ['participant'] }`;
- `src/events/storefront.ts`: `${purchaseSection(event, reply.request.user)}` logo depois do `</dl>`;
- `src/events/page.ts`: `${cancellationSection(event)}` entre o botão de publicar e o formulário de edição;
- `test/f01-access.test.ts`: o menu esperado do participante passa a ser `['Eventos', 'Meus ingressos', 'Minha conta', 'Sair']`. É consequência do item de menu, e nada mais muda nesse arquivo.

Não há migração, dependência nova nem variável de ambiente nova. `db/pool.ts` não muda.

## 2. Cartão

```ts
// src/gateway/card.ts
export interface Charge { outcome: 'approved' | 'declined'; speed: 'fast' | 'slow' }
export function parseCard(value: unknown): Charge | null
```

`parseCard` aceita só texto que case com `/^[0-9]{16}$/`, sem aparar. Qualquer outra coisa, inclusive número, dá `null`. Serve à vitrine e à F04.

| Final | `outcome` | `speed` |
|---|---|---|
| `0001` | `approved` | `fast` |
| `0002` | `declined` | `fast` |
| `0003` | `approved` | `slow` |
| `0004` | `declined` | `slow` |
| qualquer outro | `declined` | `fast` |

**O número morre aqui.** O retorno traz só o efeito do cartão, e é isso que o resto do sistema recebe. `purchaseTicket` não tem parâmetro de cartão, então não há como gravar nem registrar o número depois da validação. A rota não põe o valor em mensagem, tela, erro nem log. O log do Fastify registra método, URL e status, e o cartão vai sempre no corpo.

## 3. Compra

```ts
// src/purchases/purchase.ts
export interface Purchase {
  eventId: string
  buyerId: number | null   // null nas vendas da API
  buyerEmail: string
  charge: Charge
}
export type PurchaseResult =
  | { outcome: 'created'; ticketId: string; code: string }   // sempre nasce pending
  | { outcome: 'unavailable' }                               // inexistente, rascunho ou cancelado
  | { outcome: 'sold_out' }

export function purchaseTicket(
  app: Pick<FastifyInstance, 'db' | 'config'>,
  purchase: Purchase,
): Promise<PurchaseResult>
```

É a única porta de venda. Recusa é retorno, não exceção; exceção significa falha de verdade e vira 500. Quem chama já validou o cartão e o e-mail, por isso o cartão inválido vem antes do evento nos dois canais, como na ordem da seção 2.4 do PRD.

Dentro de `withTransaction`, usando só `tx`:

1. `lockEvent(tx, eventId)`; `null` ou situação diferente de `published`: `unavailable`;
2. **em outro comando**, `countOccupiedSeats(tx, event.id)`;
3. `availableSeats(event, occupied) <= 0`: `sold_out`;
4. insere o ingresso, com `event.priceCents` da linha travada;
5. insere a cobrança.

O commit fecha tudo junto: não existe ingresso pendente sem cobrança agendada. A resposta HTTP sai depois do commit e não espera o gateway.

`lockEvent` e `countOccupiedSeats` entram em `purchase.ts` por um único `import ... from '../events/events.ts'`. O contrato depende disso para trocar as duas em uma cópia e provar que o teste enxerga o defeito.

### Código do ingresso

- 8 caracteres de `ABCDEFGHJKMNPQRSTUVWXY23456789`: sem `0`, `O`, `1`, `I`, `L`, que se confundem, e sem `Z`, para que `ZZZZZZZZ` nunca exista.
- Sorteio com `crypto.randomInt`. São 30^8, cerca de 656 bilhões de combinações.
- A unicidade é do `UNIQUE` do banco, em todos os eventos.

A inserção usa `INSERT ... ON CONFLICT (code) DO NOTHING` e olha `rowCount`. Se for 0, sorteia outro código e outro id e tenta de novo, até 5 vezes; depois, lança erro. Capturar a violação de `UNIQUE` não serviria: no PostgreSQL, um erro aborta a transação inteira, e a nova tentativa falharia também.

`insertTicket(tx, event, buyer, generate = generateCode)` recebe o gerador como último parâmetro só para o teste forçar a colisão.

### Relógio

`created_at`, `respond_at` e `delivered_at` usam `clock_timestamp()` do banco. `now()` é o início da transação, anterior à espera pela trava, e encurtaria o prazo de quem ficou na fila. O relógio da aplicação não entra em nenhuma conta.

## 4. Gateway simulado

**Agendar.** `createCharge(tx, config, ticketId, charge)` grava `outcome` e `respond_at`, sorteando um inteiro de milissegundos em `config.gatewayFastMs` ou `config.gatewaySlowMs`. Os padrões da F01 são 2.000 a 4.000 e 31.000 a 38.000. Na faixa rápida, sobra 1 segundo até o limite de 5 para o laço entregar; na lenta, sobram 2 até os 40. A F01 só lê a configuração de atraso com `NODE_ENV=test`, e nada aqui cria outro caminho.

**Entregar.** `gatewayWorker` é um plugin fora de `web`. Começa em `onReady` e repete: espera 250 ms, faz uma rodada, espera 250 ms. É um `setTimeout` rearmado no fim da rodada, não um `setInterval`, para que duas rodadas nunca se sobreponham. Cada rodada:

1. lista, sem trava e sem limite, as cobranças com `delivered_at IS NULL AND respond_at <= clock_timestamp()`, por `respond_at` e depois `ticket_id`;
2. para cada uma, em transação própria:
   1. `lockEvent(tx, eventId)`;
   2. `UPDATE tickets SET status = $2 WHERE id = $1 AND status = 'pending'`;
   3. `UPDATE gateway_charges SET delivered_at = clock_timestamp() WHERE ticket_id = $1`.

O passo 2.2 não encontrar linha é normal: o ingresso já foi cancelado. A cobrança fica entregue do mesmo jeito, e `delivered_at` prova que a resposta chegou e não mudou nada. Recusa libera a vaga sem passo extra, porque `declined` não entra na contagem.

| Situação | O que acontece |
|---|---|
| Cartão lento na frente | Não atrasa ninguém: só cobranças vencidas entram na rodada |
| Reinício ou queda | O agendamento está no banco. Ao voltar, a primeira rodada entrega o que venceu; o resto mantém o prazo original |
| Queda no meio de uma entrega | A transação se desfaz inteira, e a cobrança volta na próxima rodada |
| Uma cobrança falha | O erro é tratado por cobrança: vai para o log com o `ticketId`, e a rodada segue. Ela é tentada de novo a cada rodada |
| Muitas falham | Como a lista não tem limite, elas não tomam o lugar das outras |
| Banco fora do ar | A busca falha, vai para o log, e a próxima rodada tenta de novo. O processo não cai, e o pool abre conexões novas |
| Encerramento | `onClose` marca a parada, cancela o temporizador e espera a rodada. Entre uma cobrança e outra, a rodada confere a marca e sai. O pool só fecha depois, como garante a F01 |

Uma falha permanente gera cerca de 4 linhas de log por segundo. É aceito, porque nenhum caminho do produto a provoca.

**Muitas vencendo juntas.** A entrega é em série. No protótipo, 1.000 cobranças vencidas ao mesmo tempo foram entregues em 0,4 s, e as 30 de uma rajada confirmaram em até 4,1 s da compra. Mesmo com 10 ms por entrega, em um disco lento, 30 cobranças somam 0,3 s, dentro do segundo de folga. Entregar em paralelo ou em lote não é necessário, e o lote faria um erro derrubar o grupo.

## 5. Fila no mesmo evento

O pool é o padrão do `pg`: 10 conexões e nenhum limite de tempo, nem para obter conexão, nem para comando, nem para trava. O Fastify também não limita o tempo da requisição. Isso aguenta a rajada porque:

- **Não há impasse.** Quem tem a trava já tem a própria conexão e só usa `tx`, então sempre termina, mesmo com as outras 9 conexões esperando por ela. Consultar `app.db` dentro da transação quebraria isso.
- **A trava dura pouco.** Entre a trava e o commit há quatro comandos SQL e nenhuma espera externa. A fila anda na velocidade do banco.
- **Quem não tem conexão espera na memória**, por ordem de chegada, sem erro. A compra de outro evento e a vitrine entram nessa mesma fila e só esperam o que já estava na frente.
- **Não há prazo que estoure.** Um limite curto transformaria fila em erro 500, que é o que R07 não admite: a resposta precisa ser aceita ou esgotado.

Medido no protótipo: com 300 compras simultâneas em um evento, a compra feita ao mesmo tempo em outro respondeu em 0,14 s; todas as 300 foram atendidas. Com a trava segurada de fora por 4 s e 30 compras esperando, tudo atrasou esse tempo e nada falhou.

Alternativas descartadas:

- **Pool maior:** só aumenta quantos esperam pela mesma trava.
- **Fila por evento em memória:** esconderia a falta da trava no banco, e o teste de concorrência passaria com o defeito.

## 6. Rotas e telas

| Rota | Quem | Comportamento |
|---|---|---|
| `POST /eventos/:eventId/comprar` | participante | Campo `cardNumber`. Compra e responde `303` para `/meus-ingressos` |
| `GET /meus-ingressos` | participante | Os ingressos da conta |

As duas usam `requireRole('participant')`: visitante recebe `303` para `/entrar`; organizador, `403`.

A compra lê o campo com `formField` e o passa a `parseCard` sem aparar. `buyerId` e `buyerEmail` vêm da sessão, nunca do formulário.

| Resultado | Status | Resposta |
|---|---|---|
| Cartão inválido | `422` | Página `Cartão inválido`: `O número do cartão precisa ter exatamente 16 dígitos, sem espaços.` |
| `unavailable` | `404` | Página `Evento indisponível`: `Este evento não está à venda.` |
| `sold_out` | `409` | Página `Ingressos esgotados`: `Não há vaga disponível para este evento.` |
| `created` | `303` | `/meus-ingressos` |

As páginas de recusa usam `sendError`. Têm o menu, de onde se volta a `Eventos`, e não repetem o cartão nem dados do evento.

**Bloco de compra na vitrine.** `purchaseSection(event, user)` devolve `Html | false`:

| Situação | Mostra |
|---|---|
| Sem vaga, qualquer pessoa | `<p>Ingressos esgotados</p>` |
| Com vaga, visitante | Link `Entre para comprar`, para `/entrar` |
| Com vaga, participante | Campo `Número do cartão` e botão `Comprar ingresso` |
| Com vaga, organizador | Nada |

O campo é `<input name="cardNumber" inputmode="numeric" autocomplete="off">`, sem `maxlength`, `pattern` nem `type="number"`: um limite no navegador cortaria o 17º dígito e aceitaria um cartão errado. O formulário tem `novalidate`.

**Meus ingressos.** Tabela com `Evento`, `Status` e `Código`, da compra mais recente para a mais antiga. A consulta filtra só por `buyer_id`: não filtra por situação do evento, para não perder ingressos de evento cancelado, nem usa o e-mail, para não mostrar compra da API. O status sai pelo rótulo do PRD, em minúsculas. Cada ingresso ocupa uma única linha do HTML:

```html
<tr id="tkt_..."><td>Jazz no Porão</td><td>pendente</td><td>K7Q2M9XA</td></tr>
```

Sem ingressos, `Você ainda não comprou ingressos.`

## 7. Encaixes para F04 e F05

Já registrados e vazios. Cada feature preenche os próprios arquivos sem tocar em `src/app.ts` nem em `src/events/`.

```ts
// src/partner/routes.ts, registrado fora de web com prefixo /api/partner
export async function partnerRoutes(_app: FastifyInstance): Promise<void> {}

// src/cancellation/routes.ts, registrado dentro de web
export async function cancellationRoutes(_app: FastifyInstance): Promise<void> {}

// src/cancellation/section.ts, chamado pela página de gestão
export function cancellationSection(_event: EventWithSeats): Html | false { return false }
```

- Na F04, as rotas são declaradas sem o prefixo, como `/events`. Até lá, `/api/partner/*` responde o 404 padrão do Fastify.
- `cancellationSection` e as rotas ficam em arquivos separados porque a página de gestão importa a seção, e as rotas importam a página.

## 8. Testes

Os testes usam os atrasos curtos dos gates e esperam por condição, com prazo, em vez de dormir um tempo fixo.

| Assunto | Prova |
|---|---|
| Cartão | Tabela de finais; 15 e 17 dígitos, espaços, letra, dígitos de outro alfabeto, quebra de linha e número em vez de texto dão `null` |
| Código | Formato; colisão forçada na mesma transação resulta em outro código, e a transação confirma |
| Compra | Os três resultados; preço e lotação da linha travada; `buyerId` nulo; recusa não insere ingresso nem cobrança |
| Telas | Bloco por perfil; esgotado; envio direto; acesso; ingressos só da conta, inclusive de evento cancelado; venda sem conta com o mesmo e-mail não aparece |
| Laço | Os cinco finais; lento pendente sem atrasar rápido; reinício com pendente e com prazo vencido; resposta para ingresso já `cancelled` não o altera e marca a entrega |
| Falhas | Gatilho que faz falhar um ingresso não impede os outros; tabela de cobranças renomeada por instantes não derruba o laço |
| Encerramento | `close()` com cobranças vencidas termina sem erro, e o reinício entrega o que faltou |

**Corridas**, com nome iniciado por `corrida:`, por HTTP real:

- `corrida: 30 compras simultâneas em lotação 5`: nome literal, usado pelo contrato. Em 10 eventos novos, 5 respostas `303`, 25 `409` e 5 ingressos no banco. Usa `fetch`, para que as requisições concorram de fato.
- Compra que espera a trava de outra transação, no método da seção 10 da spec da F02. Se a outra ocupa a última vaga, a resposta é esgotado; se cancela o evento, indisponível; se muda o preço, o ingresso sai com o preço novo.

O teste das 30 compras precisa falhar sem `FOR UPDATE` em `lockEvent` e também com trava e contagem no mesmo comando. No protótipo, falhou nos dois casos, com 8 e 11 vendas em 5 vagas.

## 9. O que as outras features usam

```ts
// src/gateway/card.ts
export function parseCard(value: unknown): Charge | null

// src/purchases/purchase.ts
export function purchaseTicket(app, purchase: Purchase): Promise<PurchaseResult>

// src/purchases/tickets.ts
export type TicketStatus = 'pending' | 'confirmed' | 'declined' | 'cancelled' | 'refunded'
export const ticketStatusLabels: Record<TicketStatus, string>
```

| Feature | Usa |
|---|---|
| F04 | `parseCard(body.cardNumber)`, `purchaseTicket` com `buyerId: null`, `TicketStatus` e o encaixe `partnerRoutes`. `unavailable` é `404`, e `sold_out` é `409` |
| F05 | Os encaixes de cancelamento e a condição `status = 'pending'` da entrega. O cancelamento trava o evento e só muda `tickets`; não mexe em `gateway_charges` |
| F06 | `tickets.code`, `status`, `price_cents` e `checked_in_at`, direto no SQL, com o evento travado no check-in. O código está em maiúsculas |

Uso na F04, depois de validar chave e corpo:

```ts
const result = await purchaseTicket(app, { eventId, buyerId: null, buyerEmail: email, charge })
```

**Aviso para a F04.** O erro de JSON inválido do Node pode citar um trecho do corpo, com o cartão. O `setErrorHandler` da API não deve registrar esse erro em log nem devolver a mensagem dele.
