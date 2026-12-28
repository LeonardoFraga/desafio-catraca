# F01. Base e contas: plano

Siga a ordem. Cada etapa termina com a verificação passando e um commit. Decisões e nomes estão em `spec.md`.

Use nome e porta próprios: `export COMPOSE_PROJECT_NAME=catraca-f01 WEB_PORT=4301`.

| # | Etapa | Verificar |
|---|---|---|
| 1 | **Projeto e gates.** `package.json`, lockfile gerado em container, `tsconfig.json`, `.dockerignore`, `Dockerfile`, `scripts/compose.gates.yml`, `scripts/gates.sh`, `src/config.ts` com teste | `npm run gates` termina com 0. Com um teste que falha, e depois com um erro de tipo, termina diferente de 0. Nos três casos não sobra container, volume, rede ou imagem `catraca-gates-*` |
| 2 | **Banco.** `db/pool.ts`, `db/migrate.ts`, `001_schema.sql`, `src/auth/password.ts`, `db/seed.ts` | Testes: migrar e semear duas vezes deixa 3 contas; senha trocada volta à documentada; status fora da lista é rejeitado; `count(*)` chega como número |
| 3 | **App e ambiente.** `src/web/`, `src/app.ts`, `src/server.ts`, `compose.yml`, `test/helpers.ts`, páginas provisórias | `npm run up` devolve o terminal com `GET /` em 200. Teste de escape de `<script>` e aspas. Rota inexistente dá 404 em HTML |
| 4 | **Sessão e contas.** `src/auth/` completo, `/cadastro`, `/entrar`, `/sair`, `/conta`, checagem de origem | Testes: cadastro abre sessão; campo vazio, e-mail inválido e e-mail repetido com outra caixa são rejeitados; `role=organizer` cria participante; cookie antigo não vale depois de sair |
| 5 | **Papéis.** `requireRole` em `/organizador` e `/conta` | Testes: visitante recebe 303, participante 403, organizador 200. Com `Origin` de outra porta, 403; sem `Origin`, passa |
| 6 | **README.** Pré-requisitos, três comandos, endereço do produto e da API, `WEB_PORT` e `COMPOSE_PROJECT_NAME`, credenciais das três contas, chave de parceiro e links para `AGENTS.md`, PRD e estado | Credenciais e chave copiadas do README funcionam |
| 7 | **Conferência.** Executar `contract.md` inteiro | Todos os itens com o resultado esperado |

Fora desta feature: qualquer regra de evento, compra, API, cancelamento, check-in ou painel. Não crie arquivos vazios para elas. `docs/state.json` e `AGENTS.md` não mudam aqui.
