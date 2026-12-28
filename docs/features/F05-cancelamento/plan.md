# F05. Cancelamento: plano

Siga a ordem. Cada etapa termina com a verificação passando, `npm run gates` com saída 0 e um commit. Decisões, nomes e textos estão em `spec.md`.

Use nome e porta próprios: `export COMPOSE_PROJECT_NAME=catraca-f05 WEB_PORT=4305`.

| # | Etapa | Verificar |
|---|---|---|
| 1 | **Transação.** `cancelEvent` em `src/cancellation/cancel.ts` | Testes: `confirmed` vira `refunded`, `pending` vira `cancelled` e `declined` fica; `checked_in_at` e `gateway_charges` não mudam; outro evento não muda; rascunho e já cancelado devolvem a mensagem e não gravam nada |
| 2 | **Rota.** `src/cancellation/routes.ts` | Testes: dono `303`; rascunho e segundo envio `409` com o alerta; outro organizador `404`, participante `403`, visitante `303` para `/entrar` e outra origem `403`, todos sem efeito |
| 3 | **Tela.** `src/cancellation/section.ts` | Testes: bloco só em publicado, com o aviso no mesmo formulário e sem JavaScript; cancelado sem formulários e sem a frase `Evento cancelado` |
| 4 | **Efeitos depois do cancelamento** | Testes: fora da vitrine, vagas em zero, compra `404`, editar e publicar `409` sem efeito no banco, `Meus ingressos` com `estornado` e `cancelado` |
| 5 | **Resposta tardia.** Teste de X09 pelo laço real, com e sem `restart()` | `delivered_at` preenchido e status iguais aos de logo após o cancelamento |
| 6 | **Corridas.** Os cinco testes `corrida:` da seção 7 da spec | Passam. Introduza cada defeito da tabela da seção 7, como em F05-C10, confirme a falha e desfaça |
| 7 | **Conferência.** Executar `contract.md`, com o nome e a porta que ele define | Todos os itens com o resultado esperado |

Fora desta feature: API de parceiros, check-in e painel. Só mudam `src/cancellation/`, `test/f05-*.test.ts` e esta pasta. Se outro arquivo precisar mudar, pare e reporte.
