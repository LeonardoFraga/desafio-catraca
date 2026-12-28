# F02. Eventos e vitrine: plano

Siga a ordem. Cada etapa termina com a verificação passando, `npm run gates` com saída 0 e um commit. Decisões e nomes estão em `spec.md`.

Use nome e porta próprios: `export COMPOSE_PROJECT_NAME=catraca-f02 WEB_PORT=4302`.

| # | Etapa | Verificar |
|---|---|---|
| 1 | **Formatos e validação.** `format.ts` e `form.ts` com `test/f02-form.test.ts` | Testes: todas as formas de preço da spec, aceitas e recusadas; limites de lotação e preço; `2035-02-30` recusada; minuto atual recusado; `21:00` volta `21:00` com `process.env.TZ` em outro fuso; `formatReais(35000)` é `R$ 350,00` com espaço comum |
| 2 | **Consultas e acesso.** `events.ts` com tipos, vagas, `lockEvent`, `listEventsOnSale` e criação; `access.ts` | Testes: um ingresso de cada status ocupa 2 vagas; cancelado dá 0; `availableSeats` é `number`; `lockEvent` de id inexistente dá `null` |
| 3 | **Criação, lista e gestão em leitura.** `routes.ts`, `page.ts`, ligação em `src/app.ts`, remoção de `src/web/provisional.ts` | Testes: criação redireciona para a gestão e nasce rascunho; inválida dá 422 sem gravar; A não vê evento de B; alheio e inexistente têm corpo idêntico; visitante 303 e participante 403. Os testes da F01 continuam passando |
| 4 | **Publicação e vitrine.** `publishEvent`, `storefront.ts` | Testes: rascunho e cancelado fora da vitrine; publicado dentro; sem vaga continua, com `Vagas disponíveis` 0; publicar duas vezes não dá erro; cancelado dá 409 |
| 5 | **Edição.** `updateEvent` e formulário na gestão | Testes: lotação igual às ocupadas é aceita; abaixo dá 409 e nome e preço ficam; salvar sem mexer não muda a linha; valores digitados voltam no erro; em cancelado o formulário some e o envio dá 409 |
| 6 | **Corridas.** Os quatro testes `corrida:` da spec | Passam. Retire `FOR UPDATE` de `lockEvent` e rode os gates: o teste de lotação falha. Depois junte trava e contagem em um comando: falha de novo. Desfaça as duas mudanças |
| 7 | **Conferência.** Executar `contract.md` inteiro | Todos os itens com o resultado esperado |

Fora desta feature: compra, `Ingressos esgotados`, cancelar, check-in, painel e API. Não crie arquivos nem funções vazias para elas. `docs/state.json`, `AGENTS.md`, `db/` e `test/helpers.ts` não mudam aqui.
