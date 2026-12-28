# F03. Compra e gateway: plano

Siga a ordem. Cada etapa termina com a verificação passando, `npm run gates` com saída 0 e um commit. Decisões, nomes e textos estão em `spec.md`.

Use nome e porta próprios: `export COMPOSE_PROJECT_NAME=catraca-f03 WEB_PORT=4303`.

| # | Etapa | Verificar |
|---|---|---|
| 1 | **Cartão.** `src/gateway/card.ts` | Testes: os cinco finais; 15 e 17 dígitos, espaços, letra, quebra de linha, dígitos de outro alfabeto e número em vez de texto dão `null` |
| 2 | **Compra.** `src/purchases/purchase.ts` e `createCharge` em `src/gateway/charges.ts` | Testes: `created`, `unavailable` (inexistente, rascunho, cancelado) e `sold_out`; recusa não insere nada; preço da linha travada; `buyerId` nulo; prazo dentro da faixa; colisão forçada gera outro código e a transação confirma |
| 3 | **Laço.** `listDueCharges` e `deliverCharge` em `charges.ts`, `worker.ts` e registro em `src/app.ts` | Testes: cada final chega ao status certo; lento não atrasa rápido; reinício com pendente; ingresso `cancelled` não muda e a cobrança fica entregue; uma cobrança com erro não impede as outras; erro no banco não derruba o laço; `close()` com vencidas termina limpo |
| 4 | **Telas.** `tickets.ts`, `section.ts`, `routes.ts`, menu e bloco na vitrine. Ajuste do menu esperado em `test/f01-access.test.ts` | Testes: bloco por perfil; `Ingressos esgotados` na vitrine e no envio direto; visitante `303`, organizador `403`; cada conta vê só os próprios ingressos, inclusive de evento cancelado; o campo não tem `maxlength` |
| 5 | **Corridas.** Testes `corrida:` da spec | Passam. Retire `FOR UPDATE` de `lockEvent` e rode os gates: o teste das 30 compras falha. Desfaça. Junte trava e contagem em um comando, como em F03-C14: falha de novo. Desfaça |
| 6 | **Encaixes.** `src/partner/routes.ts`, `src/cancellation/routes.ts` e `section.ts`, vazios, registrados e chamados | Gates passam. `GET /api/partner/events` dá `404` em JSON. A página de gestão não muda |
| 7 | **Conferência.** Executar `contract.md`, com o nome e a porta que ele define | Todos os itens com o resultado esperado |

Fora desta feature: rotas da API, cancelamento, check-in, painel e receita. `docs/state.json`, `AGENTS.md`, `README.md`, `db/`, `src/config.ts` e `test/helpers.ts` não mudam aqui. Se algum precisar mudar, pare e reporte.
