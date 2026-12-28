# F04. API de parceiros: plano

Siga a ordem. Cada etapa termina com a verificação passando, `npm run gates` com saída 0 e um commit. Decisões, nomes e textos estão em `spec.md`.

Use nome e porta próprios: `export COMPOSE_PROJECT_NAME=catraca-f04 WEB_PORT=4304`.

| # | Etapa | Verificar |
|---|---|---|
| 1 | **Chave e erros.** `src/partner/auth.ts` e, em `routes.ts`, o hook, o `setNotFoundHandler` e o `setErrorHandler` | Testes: sem chave, vazia, errada e repetida dão `401` em qualquer caminho e método; com a chave, rota desconhecida dá `404` com `not_found` |
| 2 | **Endereço malformado.** `src/partner/url.ts`, `rewriteUrl` em `src/app.ts` e o ajuste em `test/f01-web.test.ts` | Testes: `/api/partner/tickets/%ZZ` sem chave dá `401`; `/%ZZ` continua `400` em HTML; query malformada não muda |
| 3 | **Listagem.** `GET /events` | Teste: corpo inteiro igual ao esperado; rascunho e cancelado fora; esgotado com 0 |
| 4 | **Compra.** `POST /events/:eventId/purchases` | Testes: `202`; cada caso da seção 4 dá `422` sem criar ingresso; ordem dos erros; compra não aparece em `/meus-ingressos` |
| 5 | **Consulta.** `GET /tickets/:ticketId` | Testes: ingresso da API e da vitrine, cinco status, `checkedIn`, byte nulo, id longo e `%ZZ` |
| 6 | **Erro inesperado e vazamento** | Testes: com `tickets` renomeada, `500` com `internal_error`; JSON quebrado com cartão não deixa dígitos no log nem na resposta. Registre o erro 4xx no log de propósito: o teste falha. Desfaça |
| 7 | **Corridas.** Os dois testes `corrida:` da spec | Passam em 10 eventos cada |
| 8 | **Conferência.** Executar `contract.md`, com o nome e a porta que ele define | Todos os itens com o resultado esperado |

Fora desta feature: cancelamento, check-in, painel e qualquer mudança em `src/purchases/`, `src/gateway/` ou `src/events/`. `docs/state.json`, `AGENTS.md`, `README.md`, `db/`, `src/config.ts` e `test/helpers.ts` não mudam aqui. Em `src/app.ts` e `test/f01-web.test.ts`, só o que a etapa 2 descreve. Se algo mais precisar mudar, pare e reporte.
