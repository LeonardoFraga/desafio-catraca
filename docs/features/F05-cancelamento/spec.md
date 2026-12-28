# F05. Cancelamento: spec

Atende F05-AC1 a F05-AC10, X06 e X09 de `docs/prd.md`. O que a F06 usa daqui está na seção 8. O que a F05 usa está na seção 11 de `docs/features/F01-base-e-contas/spec.md`, na seção 9 de `docs/features/F02-eventos-e-vitrine/spec.md` e nas seções 4, 7 e 9 de `docs/features/F03-compra-e-gateway/spec.md`.

## 1. Arquivos

```
src/cancellation/cancel.ts       cancelEvent, a transação
src/cancellation/routes.ts       cancellationRoutes, encaixe já registrado
src/cancellation/section.ts      cancellationSection, encaixe já chamado pela gestão
test/f05-cancellation.test.ts    telas, acesso, efeitos, gateway e corridas
```

Nada fora dessas pastas muda. Os encaixes da F03 já ligam a rota e o bloco. Não há migração, dependência nova nem variável de ambiente nova.

`section.ts` não importa `src/events/page.ts`, porque a página importa a seção. Por isso, escreve o endereço da ação por extenso, como faz `src/purchases/section.ts`. Só `routes.ts` importa a página.

## 2. Transação

```ts
// src/cancellation/cancel.ts
// null se cancelou; senão, a mensagem de recusa
export function cancelEvent(pool: pg.Pool, eventId: string): Promise<string | null>
```

Mesmo formato de `updateEvent` e `publishEvent` da F02. Dentro de `withTransaction`, usando só `tx`:

1. `lockEvent(tx, eventId)`;
2. decide pela situação da linha travada, nunca por `currentEvent(request).status`, que foi lida antes da trava;
3. `UPDATE events SET status = 'cancelled' WHERE id = $1`;
4. em outro comando, todos os ingressos de uma vez:

```sql
UPDATE tickets
SET status = CASE status WHEN 'confirmed' THEN 'refunded' ELSE 'cancelled' END
WHERE event_id = $1 AND status IN ('confirmed', 'pending')
```

| Antes | Depois |
|---|---|
| `confirmed` | `refunded` |
| `pending` | `cancelled` |
| `declined` | `declined` |

- **Um commit só.** Quem lê vê tudo como antes ou tudo cancelado. O limite de 10 segundos de R11 fica atendido quando a resposta HTTP sai, sem tarefa em segundo plano.
- **Só `status` muda.** `checked_in_at` fica como está, porque a API precisa mostrar `refunded` com `checkedIn` verdadeiro. `gateway_charges` não é tocada: a resposta ainda chega, e `delivered_at` prova que chegou.
- **Transação curta.** São três comandos entre `BEGIN` e `COMMIT`, sem laço por ingresso nem espera externa. A trava segura as entregas do gateway desse evento, e a entrega é em série para todos os eventos, então uma transação longa atrasaria todo mundo. No protótipo, 5.000 ingressos foram atualizados em 27 ms.
- **`lockEvent` entra por um único `import ... from '../events/events.ts'`**, em uma linha. O contrato depende disso para retirar a trava em uma cópia.

Não há caminho de volta: nenhum comando do produto leva `cancelled` a outra situação, nem muda ingresso `refunded` ou `cancelled`.

## 3. Rota

`POST /organizador/eventos/:eventId/cancelar`, com `{ onRequest: requireEventOwner }`. Sem campos: o corpo é ignorado. A rota não consulta sessão nem papel.

| Quem ou quando | Status | Resposta |
|---|---|---|
| Dono, evento publicado | `303` | Página de gestão |
| Dono, rascunho | `409` | Gestão com o alerta `Só um evento publicado pode ser cancelado.` |
| Dono, evento já cancelado | `409` | Gestão com o alerta `Este evento já foi cancelado.` |
| Outro organizador, ou evento inexistente | `404` | `Página não encontrada`, sem dado do evento |
| Participante | `403` | `Acesso negado` |
| Visitante | `303` | `/entrar` |
| Outra origem | `403` | Regra geral da F01 |

As recusas usam `sendEventPage` com `alertMessage`, de `src/events/form.ts`, como na publicação. As quatro últimas linhas já vêm prontas de F01 e F02.

**Clique duplo.** O segundo envio espera a trava, encontra o evento cancelado e recebe `409`. O navegador mostra a última resposta: a página do evento cancelado, com o alerta. O alerta é verdadeiro nesse caso, e a recusa é o que F05-AC4 pede. Responder `303` ao segundo envio esconderia de quem reenvia que nada foi feito.

## 4. Tela

`cancellationSection(event)` devolve o bloco só com `event.status === 'published'`; nos outros casos, `false`.

```html
<h2>Cancelar evento</h2>
<form method="post" action="/organizador/eventos/evt_.../cancelar">
<p>Esta ação não pode ser desfeita. O evento sai de venda, os ingressos confirmados são estornados e os pendentes são cancelados.</p>
<button>Cancelar evento</button>
</form>
```

- O aviso está sempre visível, ao lado do botão. Não há `confirm()`, JavaScript nem página intermediária: o PRD não pede confirmação, e o aviso cobre o que é irreversível.
- O bloco não informa quantos ingressos serão atingidos. O PRD não pede, e os números são do painel da F06.
- **Evento cancelado não ganha bloco próprio.** A F02 já mostra `Situação: Cancelado` e `Vagas disponíveis: 0`, o que basta.
- **Frase reservada.** `Evento cancelado` é resposta literal do check-in (R10). Nenhum texto desta feature a usa, nem título nem alerta. Assim, na F06, encontrá-la na página significa que o check-in respondeu.

## 5. O que já vem pronto

Conferido no código. A F05 prova o comportamento com o cancelamento real e não o repete.

| Efeito | Onde já está |
|---|---|
| Edição some no cancelado | `sendEventPage` só chama `editSection` fora de `cancelled` |
| Publicação some no cancelado | `publishForm` só aparece em `draft` |
| Envio direto de editar ou publicar é recusado com `409` | `updateEvent` e `publishEvent` conferem a situação depois da trava |
| Sai da vitrine | `listEventsOnSale` filtra `published` |
| Compra recusada com `404` | `purchaseTicket` exige `published` depois da trava |
| Vagas em zero | `availableSeats` |
| Resposta tardia não muda o ingresso | `deliverCharge` exige `status = 'pending'` |
| Resposta sobrevive ao reinício | A cobrança está no banco |
| `Meus ingressos` com `estornado` e `cancelado` | `listOwnTickets` não filtra por situação do evento |

A edição de evento cancelado com campos inválidos recebe `422` pela validação, antes do `409`. Nos dois casos é recusada, sem efeito e sem formulário.

## 6. Corridas

Todas as transações travam o evento primeiro, então uma termina antes de a outra decidir. Como a decisão e a contagem vêm em comandos posteriores à trava, a segunda enxerga o que a primeira gravou.

| Contra | Se o outro vem antes | Se o cancelamento vem antes |
|---|---|---|
| Compra | Aceita; o ingresso `pending` vira `cancelled` | Recusada com `404`, sem ingresso |
| Aprovação do gateway | `confirmed`, depois `refunded` | `cancelled`, com a resposta entregue |
| Recusa do gateway | `declined`, e fica assim | `cancelled`, com a resposta entregue |
| Edição | Vale, e o evento é cancelado com os dados novos | Recusada com `409`; os dados antigos ficam |
| Outro cancelamento | O segundo recebe `409` | O mesmo |

Não há impasse: a linha do evento é sempre a primeira travada, e só quem a tem mexe nos ingressos.

## 7. Testes

Usam prazos do gateway longos, para que o laço não interfira, e chamam `deliverCharge` direto quando a ordem importa. O teste do laço usa os atrasos curtos dos gates em uma aplicação própria. As esperas são por condição, com prazo.

| Assunto | Prova |
|---|---|
| Efeito | Os cinco status de partida, com `declined`, `checked_in_at` e `gateway_charges` intactos; outro evento não muda |
| Tela | Bloco só em `published`, com o aviso no mesmo formulário; nada de JavaScript; cancelado sem formulários e sem a frase `Evento cancelado` |
| Recusas | Rascunho e segundo cancelamento com `409`; editar e publicar em cancelado sem efeito no banco |
| Acesso | Outro organizador, participante, visitante e outra origem, sem efeito |
| Depois | Fora da vitrine; compra recusada; `Meus ingressos` com `estornado` e `cancelado` |
| X09 | Confirmada, `0003` e `0004` pendentes; cancelar; a resposta chega pelo laço e nada muda. Repetir com `restart()` no intervalo |

**Corridas**, por HTTP real, com `fetch`. Os nomes são literais, porque o contrato os procura:

- `corrida: compra e cancelamento, nas duas ordens`
- `corrida: resposta do gateway e cancelamento, nas duas ordens`, com aprovação e recusa
- `corrida: edição e cancelamento, nas duas ordens`
- `corrida: dois cancelamentos, só o primeiro vale`
- `corrida: compras e cancelamento simultâneos em 10 eventos`

As quatro primeiras são determinísticas:

1. outra conexão trava o evento com `SELECT ... FOR UPDATE`, **sem alterá-lo**;
2. dispara a primeira operação e espera até uma conexão aguardar trava em `pg_stat_activity`;
3. dispara a segunda e espera até haver duas;
4. confirma, e as duas seguem na ordem em que chegaram.

A conexão que segura a trava não pode alterar a linha: isso faria as duas acordarem juntas, e a ordem deixaria de ser garantida. Ela roda em `withTransaction`, para que um teste que falha solte a trava. As duas promessas saem de lá dentro de um objeto e só são aguardadas depois do commit; aguardá-las antes trava o teste.

A última é aleatória: 10 compradores fazem 3 compras seguidas cada um, ao mesmo tempo, e o cancelamento sai quando chega a k-ésima resposta, com k sorteado entre 1 e 20. Disparar as 30 compras de uma vez e cancelar em seguida não serve: o cancelamento entra no fim da fila do pool, e todas são aceitas. Para cada evento, as compras com `303` são exatamente os ingressos `cancelled`, e as outras têm `404`.

**Fechar a aplicação extra.** O teste que sobe uma aplicação própria a fecha em `context.after`, não na última linha. No protótipo, uma falha antes do fechamento deixou o laço do gateway vivo, e os gates nunca terminaram, em vez de falhar.

**O que cada defeito derruba.** Medido no protótipo e repetido em F05-C10:

| Defeito | Teste que falha |
|---|---|
| Entrega sem `status = 'pending'` | Resposta do gateway e cancelamento |
| Cancelamento sem `FOR UPDATE` | Dois cancelamentos |
| Compra sem `FOR UPDATE` | Compra e cancelamento |

Sem a própria trava, o cancelamento ainda se protege das compras, porque o `UPDATE` do evento espera quem o travou e vem antes do `UPDATE` dos ingressos. O que se perde é a decisão: dois cancelamentos passam os dois.

## 8. O que a F06 usa

A F06 não importa nada daqui. Ela lê o banco:

- `events.status = 'cancelled'` é definitivo. No check-in, a decisão vem depois de `lockEvent`.
- Em evento cancelado, só existem ingressos `refunded`, `cancelled` e `declined`.
- Um ingresso `refunded` pode ter `checked_in_at`. O painel não o conta em Check-ins.
- A frase `Evento cancelado` não aparece na página de gestão por conta da F02 nem da F05, a menos que esteja no nome do evento.
- `gateway_charges` de ingresso cancelado continua a ser entregue até 40 segundos depois da compra.

A F05 não depende da API de parceiros. Ingressos sem conta seguem a mesma regra, porque o cancelamento só olha o evento e o status. O encontro das duas é provado em X13.
