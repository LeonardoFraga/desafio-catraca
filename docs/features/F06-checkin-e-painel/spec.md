# F06. Check-in e painel: spec

Atende F06-AC1 a F06-AC12, X07, X10, X11, X12 e X13 de `docs/prd.md`. O que a F06 usa está na seção 11 da spec da F01, nas seções 7 a 9 da F02, na 9 da F03, na 7 da F04 e na 8 da F05.

## 1. Arquivos

```
src/checkin/checkin.ts      checkinMessages, parseCode e checkIn, a transação
src/checkin/routes.ts       checkinRoutes
src/checkin/section.ts      checkinNotice, a resposta; checkinSection, o formulário
src/panel/panel.ts          readPanel, a consulta
src/panel/section.ts        panelSection, o bloco
test/f06-checkin.test.ts    situações, código digitado, recarga, acesso, corridas e cancelamento
test/f06-panel.test.ts      números, receita, vagas e estorno
```

Fora dessas pastas, só a ligação:

| Arquivo | Mudança |
|---|---|
| `src/app.ts` | Import de `checkinRoutes` e `web.register(checkinRoutes)`, depois de `cancellationRoutes` |
| `src/events/page.ts` | Imports; `options.notice ?? checkinNotice(reply.request.query)` no lugar de `options.notice`; saída da linha `Vagas disponíveis` do resumo; os dois blocos depois de `cancellationSection(event)` |
| `test/f02-events.test.ts` | Uma expectativa, descrita na seção 7 |

Não há migração, dependência nova nem variável de ambiente nova.

`section.ts` das duas pastas não importa `src/events/page.ts`, porque a página importa as seções. O endereço da ação é escrito por extenso, como na F05. Só `routes.ts` importa a página.

## 2. Código digitado

```ts
// src/checkin/checkin.ts
// em maiúsculas e sem espaços; null se não tiver a forma de um código
export function parseCode(typed: string): string | null
```

1. Tira todo espaço (`/\s/g`), no começo, no fim e no meio.
2. Se o que sobrou não casa com `/^[A-Za-z0-9]{8}$/`, devolve `null`.
3. Senão, passa para maiúsculas. A forma vem antes das maiúsculas porque alguns caracteres viram letras comuns em `toUpperCase()`, como `ſ`, que vira `S`.

A rota lê o campo com `formField(request.body, 'code')`, que já devolve `''` para campo ausente, repetido ou com byte nulo. Código `null` é um código que não existe: a resposta é `invalido`, sem abrir transação. Assim nenhum texto fora da forma chega ao PostgreSQL, e nada disso dá erro 500. Corpo acima do limite geral do Fastify continua com a resposta geral da F01, `413`.

A forma aceita é a do `CHECK` da coluna `tickets.code`, não a do alfabeto do gerador, para não depender dele.

## 3. Transação

```ts
export const checkinMessages = {
  invalido: 'Ingresso inválido para este evento',
  'evento-cancelado': 'Evento cancelado',
  'nao-confirmado': 'Ingresso não confirmado',
  'ja-utilizado': 'Ingresso já utilizado',
  'entrada-liberada': 'Entrada liberada',
} as const
export type CheckinOutcome = keyof typeof checkinMessages

export function checkIn(pool: pg.Pool, eventId: string, code: string): Promise<CheckinOutcome>
```

Dentro de `withTransaction`, usando só `tx`:

1. `lockEvent(tx, eventId)`;
2. em outro comando, busca o ingresso por código **e** evento:

```sql
SELECT id, status, checked_in_at IS NOT NULL AS "checkedIn"
FROM tickets WHERE code = $1 AND event_id = $2
```

3. decide nesta ordem, e a primeira verdadeira vale:

| Ordem | Condição | Resultado |
|---|---|---|
| 1 | Nenhum ingresso | `invalido` |
| 2 | `status` do evento travado é `cancelled` | `evento-cancelado` |
| 3 | `status` do ingresso diferente de `confirmed` | `nao-confirmado` |
| 4 | `checkedIn` | `ja-utilizado` |
| 5 | Nenhuma das anteriores | `entrada-liberada` |

4. só no caso 5, `UPDATE tickets SET checked_in_at = clock_timestamp() WHERE id = $1`.

- A situação do evento vem da linha travada, nunca de `currentEvent(request).status`, lida antes da trava.
- `clock_timestamp()` dá a hora da entrada. `now()` daria a do começo da transação, anterior à espera pela trava.
- O `UPDATE` não repete as condições. Quem protege é a trava, que todas as transações do evento respeitam, e repetir esconderia a falta dela nos testes.
- O check-in nunca muda `status`. O cancelamento nunca muda `checked_in_at`. Por isso a API mostra `refunded` com `checkedIn` verdadeiro sem código novo.

O contrato altera estes trechos em cópias, com `sed`. Mantenha: `lockEvent` importado sozinho, em uma linha, de `'../events/events.ts'`; `return 'ja-utilizado'` na mesma linha do seu `if`; ` AND event_id = $2` escrito assim; e, na consulta do painel, `sum(tickets.price_cents)`.

## 4. Rota e resposta

`POST /organizador/eventos/:eventId/check-in`, com `{ onRequest: requireEventOwner }` e o campo `code`. A rota não consulta sessão nem papel.

Os cinco resultados respondem `303` para a própria página de gestão, com o resultado no endereço:

```
/organizador/eventos/evt_...?checkin=entrada-liberada&codigo=K7Q2M9XA
```

`codigo` só vai quando `parseCode` o aceitou, já normalizado. Um texto longo ou estranho não entra no endereço.

| Quem | Resposta |
|---|---|
| Outro organizador, ou evento inexistente | `404`, `Página não encontrada` |
| Participante | `403`, `Acesso negado` |
| Visitante | `303` para `/entrar` |
| Outra origem | `403`, regra geral da F01 |

Todas vêm prontas de F01 e F02, atuam antes de ler o corpo e não trazem dado do evento. Abrir o endereço por GET dá `404`.

### Por que redirecionar

Responder a página direto no POST faria a recarga reenviar o formulário: quem acabou de entrar passaria de `Entrada liberada` a `Ingresso já utilizado`. Com o redirecionamento, recarregar é um GET, que não grava nada e mostra a mesma mensagem com o mesmo código.

O resultado vai no endereço, e não em cookie, porque duas abas ou dois envios simultâneos trocariam as respostas entre si. A consequência aceita: o endereço guarda uma resposta passada. Reaberto, mostra a mesma mensagem, mesmo que o evento tenha sido cancelado depois. É a resposta que aquele código recebeu, e por isso o código aparece junto. Quem registra a entrada é o banco, e o painel mostra o número atual.

**Clique duplo.** O segundo envio é outro check-in e responde `Ingresso já utilizado`, como F06-AC6 exige. O navegador mostra a última resposta.

## 5. Tela

```ts
// src/checkin/section.ts
export function checkinNotice(query: unknown): Html | false
export function checkinSection(eventId: string): Html
// src/panel/section.ts
export function panelSection(db: Db, eventId: string): Promise<Html | false>
```

**A resposta** ocupa o lugar de aviso da página, logo abaixo do título, o mesmo das outras ações. Fica visível sem rolar.

```html
<p role="status"><strong>Entrada liberada</strong></p>
<p>Código informado: K7Q2M9XA</p>
```

- `Entrada liberada` usa `role="status"`. As outras quatro usam `alertMessage`, com `role="alert"`, que o estilo da F01 pinta de vermelho. A mensagem fica sozinha no elemento, sem outro texto.
- Lê `checkin` e `codigo` com `formField`. `checkin` só vale se for chave própria de `checkinMessages` (`Object.hasOwn`, para que `__proto__` não passe). `codigo` só aparece se `parseCode` o aceitar. Endereço alterado não consegue pôr texto na página.
- Se a chamada de `sendEventPage` trouxe `notice`, ele vale, e o resultado do check-in não aparece.

**O formulário** fica depois do bloco de cancelamento:

```html
<h2>Check-in</h2>
<form method="post" action="/organizador/eventos/evt_.../check-in" novalidate>
<label>Código do ingresso <input name="code" autocomplete="off"></label>
<button>Fazer check-in</button>
</form>
```

O campo volta vazio, pronto para o próximo código. Sem `autofocus`: ele rolaria a página até o campo e esconderia a resposta em tela pequena.

**O painel** vem em seguida, com o título `Painel` e um `<dl>`, um `<dt>`/`<dd>` por linha, na ordem de R12: `Confirmados`, `Pendentes`, `Check-ins`, `Vagas disponíveis`, `Receita`, `Estornados`.

**Situações do evento.** Os dois blocos aparecem sempre, sem condição:

| Situação | Check-in | Painel |
|---|---|---|
| Rascunho | Disponível. Não há ingresso, então todo código dá `Ingresso inválido para este evento` | Zeros, `R$ 0,00` e as vagas iguais à lotação |
| Publicado | Tabela da seção 3 | Números do evento |
| Cancelado | Disponível, conforme a interpretação do PRD | Tudo zero, menos `Estornados` |

R04 e R12 dão check-in e painel a toda página de gestão, sem exceção para rascunho. Esconder um deles seria mais uma regra.

**Frase reservada.** `Evento cancelado` só aparece como resposta do check-in. Nenhum título ou texto da F06 a usa. Um teste da F05 confere a página do evento cancelado antes de qualquer check-in.

## 6. Painel

```ts
// src/panel/panel.ts
export interface Panel {
  confirmed: number
  pending: number
  checkedIn: number
  availableSeats: number
  revenueCents: number
  refunded: number
}
export function readPanel(db: Db, eventId: string): Promise<Panel | null>   // null se o evento não existe
```

Um comando só, então todos os números são do mesmo instante:

```sql
SELECT events.status, events.capacity,
  count(*) FILTER (WHERE tickets.status = 'confirmed') AS confirmed,
  count(*) FILTER (WHERE tickets.status = 'pending') AS pending,
  count(*) FILTER (WHERE tickets.status = 'confirmed' AND tickets.checked_in_at IS NOT NULL) AS "checkedIn",
  coalesce(sum(tickets.price_cents) FILTER (WHERE tickets.status = 'confirmed'), 0) AS "revenueCents",
  count(*) FILTER (WHERE tickets.status = 'refunded') AS refunded
FROM events LEFT JOIN tickets ON tickets.event_id = events.id
WHERE events.id = $1 GROUP BY events.id
```

- **Vagas:** `availableSeats({ status, capacity }, pending + confirmed)`, a função da F02, com a situação e a lotação lidas no mesmo comando. Não use o `availableSeats` do evento que a página já leu: ele é de outro instante, e a tela poderia mostrar números que não fecham.
- **Receita:** soma `tickets.price_cents`, o valor pago. Nunca `events.price_cents`, que é o preço atual.
- **Somas grandes:** a soma de `integer` é `bigint`, então não estoura nos 21 milhões de reais de um único `integer`. O pool já lê `bigint` como `number`. O valor e a formatação são exatos ao centavo até cerca de R$ 70 trilhões, o que exigiria mais de 3 milhões de ingressos no preço máximo.
- **Formato:** `formatReais`, com espaço comum. Sem confirmados, `coalesce` dá `R$ 0,00`.
- **Cancelado:** não há caso especial. O cancelamento já deixou o evento sem confirmados nem pendentes, e `availableSeats` dá zero.

O resumo no alto da página continua em consulta própria. Se um cancelamento ocorrer entre as duas leituras, a situação do resumo pode ser a anterior até a próxima recarga. Os números do painel são sempre coerentes entre si.

## 7. O que muda nos testes existentes

O painel assume o rótulo `Vagas disponíveis`, e a linha sai do resumo, como a F02 previu. Como o painel usa a mesma marcação `<dt>`/`<dd>`, os testes que leem as vagas na gestão continuam valendo.

| Teste | Mudança | Por quê |
|---|---|---|
| `test/f02-events.test.ts`, linha 164, em `F02-AC1: o evento nasce rascunho do organizador logado e abre na gestão` | O objeto esperado ganha `Confirmados: '0'`, `Pendentes: '0'`, `'Check-ins': '0'`, `Receita: 'R$ 0,00'` e `Estornados: '0'`. `'Vagas disponíveis': '5'` fica | O teste compara todos os rótulos da página, e agora há mais cinco |

Nenhum teste da F05 muda. No protótipo desta spec, os 119 testes anteriores passaram só com essa alteração.

Os contratos da F02 à F05 valem para os commits em que foram avaliados. No da F05, os passos que esperam a página do evento cancelado "sem nenhum botão" agora encontram `Fazer check-in`, o que o PRD prevê.

## 8. Corridas

Todas as transações travam o evento primeiro, e a decisão vem em comando posterior à trava.

| Contra | Se o outro vem antes | Se o check-in vem antes |
|---|---|---|
| Mesmo código | `ja-utilizado` | `entrada-liberada`; o outro recebe `ja-utilizado` |
| Cancelamento | `evento-cancelado`; `checked_in_at` fica nulo | `entrada-liberada`; o ingresso vira `refunded` com `checked_in_at` |
| Aprovação do gateway | `entrada-liberada` | `nao-confirmado`; o ingresso é confirmado em seguida |

Se o cancelamento terminar entre a entrada liberada e a abertura da página, a mensagem ainda é `Entrada liberada`, porque o check-in veio antes. O resumo já mostra `Cancelado`.

## 9. Testes

Usam `startTestApp`, prazos longos do gateway quando o laço não importa e espera por condição, sempre com prazo, para que um defeito faça o teste falhar em vez de travar os gates.

| Assunto | Prova |
|---|---|
| Situações | As cinco mensagens; em cancelado, os cinco status e o que já entrou dão `Evento cancelado`; inexistente e de outro evento dão `Ingresso inválido para este evento` também em cancelado. Só `entrada-liberada` grava |
| Código | `parseCode`: minúsculas, espaços, tabulação e espaço não separável; vazio, 7 e 9 caracteres, longo, `ſ`. Pela rota: byte nulo, campo repetido e ausente, sem 500 |
| Resposta | `303` com o endereço; GET repetido não grava e mostra o mesmo; `__proto__`, valor desconhecido e repetido sem mensagem; `codigo` malformado não aparece |
| Acesso | Outro organizador, participante, visitante e outra origem, em GET e POST, sem dado nem efeito |
| Painel | Os cinco status com e sem `checked_in_at`; vizinho não conta; mudança de preço; vazio; soma acima de 2.147.483.647; cancelamento real; cada rótulo uma vez |
| Canais | Compra real pela vitrine e pela API, com `checkedIn` na consulta antes e depois |

Estes nomes são literais, porque o contrato os procura:

- `F06-AC2: o mesmo código de novo dá Ingresso já utilizado`
- `F06-AC4 e X07: código inexistente ou de outro evento não vale`
- `F06-AC9: a receita soma o valor pago em cada compra`
- `corrida: o mesmo código várias vezes ao mesmo tempo, uma só entrada liberada`
- `corrida: check-in e cancelamento, nas duas ordens`

**Corridas**, por HTTP real, com `fetch`, na forma da seção 7 da spec da F05: outra conexão trava o evento sem alterá-lo, em `withTransaction`; o teste dispara uma operação por vez e espera cada uma aparecer em `pg_stat_activity`; depois confirma. As promessas saem dentro de um objeto e só são aguardadas depois do commit. Cabem no máximo 8 operações em espera: o pool tem 10 conexões, uma segura a trava e outra observa. Use 5 no teste do mesmo código.

**O que cada defeito derruba**, medido no protótipo e repetido em F06-C13:

| Defeito | Teste que falha |
|---|---|
| Check-in sem `FOR UPDATE` | As duas corridas |
| Sem a condição de já utilizado | `F06-AC2` e a corrida do mesmo código |
| Busca sem o evento | `F06-AC4 e X07` |
| Receita com o preço atual | `F06-AC9` |
