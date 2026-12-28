# F06. Check-in e painel: plano

Siga a ordem. Cada etapa termina com a verificação passando, `npm run gates` com saída 0 e um commit. Decisões, nomes e textos estão em `spec.md`.

Use nome e porta próprios: `export COMPOSE_PROJECT_NAME=catraca-f06 WEB_PORT=4306`.

| # | Etapa | Verificar |
|---|---|---|
| 1 | **Consulta do painel.** `readPanel` em `src/panel/panel.ts` | Testes: os cinco status com e sem `checked_in_at`; vizinho não conta; evento vazio; receita com dois preços; soma acima de 2.147.483.647; cancelado |
| 2 | **Painel na gestão.** `src/panel/section.ts` e a ligação em `src/events/page.ts`, com a saída de `Vagas disponíveis` do resumo. Ajuste a única expectativa da F02 listada na seção 7 da spec | Testes: os seis rótulos, uma vez cada, em rascunho, publicado e cancelado; `R$ 350,00` e `R$ 0,00` com espaço comum. Os demais testes passam sem mudança |
| 3 | **Código e transação.** `parseCode` e `checkIn` em `src/checkin/checkin.ts` | Testes: tabela de códigos; as cinco situações na ordem; em cancelado, os cinco status; só a entrada liberada grava |
| 4 | **Rota, formulário e resposta.** `src/checkin/routes.ts`, `src/checkin/section.ts` e a ligação em `src/app.ts` e `src/events/page.ts` | Testes: `303` com o endereço; mensagem abaixo do título; recarga sem efeito e com a mesma mensagem; endereço alterado sem mensagem; byte nulo, vazio, longo e repetido sem 500; acesso sem dado nem efeito. O teste da F05 sobre a frase `Evento cancelado` continua passando |
| 5 | **Canais juntos.** Compras reais pela vitrine e pela API | Testes: os dois entram em `Confirmados` e `Receita` e passam no check-in; `checkedIn` muda na consulta; depois do cancelamento, `refunded` com `checkedIn` verdadeiro |
| 6 | **Corridas.** Os dois testes `corrida:` da seção 9 da spec | Passam. Introduza cada defeito da última tabela da spec, como em F06-C13, confirme a falha e desfaça |
| 7 | **Conferência.** Executar `contract.md`, com o nome e a porta que ele define | Todos os itens com o resultado esperado |

Só mudam `src/checkin/`, `src/panel/`, `test/f06-*.test.ts`, esta pasta e a ligação da seção 1 da spec. Se outro arquivo precisar mudar, pare e reporte.
