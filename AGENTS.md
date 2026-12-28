# Catraca: guia dos agentes

O Catraca vende ingressos para eventos pequenos, pela vitrine e por uma API de parceiros. O organizador publica eventos, controla a entrada e acompanha os números em um painel.

Leia este arquivo antes de qualquer tarefa. Depois, veja em `docs/state.json` em que ponto o projeto está.

## Stack

- TypeScript em Node 24 LTS, executado direto, sem etapa de build.
- Fastify em um processo só: telas, API e gateway simulado.
- HTML gerado no servidor, com formulários comuns e sem JavaScript no cliente.
- PostgreSQL 17, com `pg` e SQL escrito à mão.
- Testes com `node:test`. Senhas com `scrypt`. Sessão em tabela, com cookie.
- Dois containers: aplicação e banco.

Dependências permitidas:

- Execução: `fastify`, `@fastify/cookie`, `@fastify/formbody`, `pg`.
- Desenvolvimento: `typescript`, `@types/node`, `@types/pg`.

## Comandos

| Ação | Comando | O que faz |
|---|---|---|
| Subir | `npm run up` | Constrói e sobe aplicação e banco, aplica migrações e seed, e só termina com tudo pronto |
| Derrubar | `npm run down` | Remove containers e rede. Preserva os dados no volume |
| Gates | `npm run gates` | Roda checagem de tipos e testes em ambiente próprio e descartável, e falha se algo falhar |

- A máquina precisa só de Docker, Git e Node.js LTS. Não rode `npm install` nela: tudo roda em container.
- O endereço padrão do produto e da API é `http://localhost:4300`.
- Os gates não dependem do produto de pé e podem rodar em vários worktrees ao mesmo tempo.

Em worktrees paralelos, use nome de projeto e porta próprios. Repita as mesmas variáveis ao derrubar:

```sh
COMPOSE_PROJECT_NAME=catraca-f04 WEB_PORT=4304 npm run up
COMPOSE_PROJECT_NAME=catraca-f04 WEB_PORT=4304 npm run down
```

## Regras do projeto

1. **O PRD é a fonte da verdade.** Se spec, plano, contrato ou código divergirem de `docs/prd.md`, vale o PRD.
2. **Textos fixos são literais.** Copie mensagens, rótulos, rotas, campos e códigos exatamente como estão no PRD.
3. **Não invente comportamento visível.** Se o PRD não responde, pare e reporte.
4. **Trava do evento primeiro.** Toda transação que muda um evento ou os ingressos dele começa com `SELECT ... FROM events WHERE id = $1 FOR UPDATE`. Vale para edição, publicação, compra, resposta do gateway, cancelamento e check-in.
5. **Contagem em comando separado, depois da trava.** Juntar as duas no mesmo comando permite vender acima da lotação. Não guarde contador de vagas: conte sempre os ingressos.
6. **Dependência fora da lista:** pare e reporte. Não instale.
7. **Número de cartão nunca é gravado**, nem no banco nem em log.
8. **Comentários quase zero no código.** Só comente um porquê que o código não consegue mostrar.
9. **Cada feature mexe só nas próprias pastas.** Se precisar mudar arquivo de outro dono, pare e reporte.

### Donos das pastas

As pastas de código surgem com as features.

| Dono | Pastas e arquivos |
|---|---|
| F01 | `compose.yml`, `Dockerfile`, `package.json`, `scripts/`, `db/`, `src/app.ts`, `src/server.ts`, `src/config.ts`, `src/auth/`, `src/web/`, `tsconfig.json`, `package-lock.json`, `.dockerignore`, `test/helpers.ts`, criação do `README.md` |
| F02 | `src/events/` |
| F03 | `src/purchases/`, `src/gateway/` |
| F04 | `src/partner/` |
| F05 | `src/cancellation/` |
| F06 | `src/checkin/`, `src/panel/` |
| Cada feature | `test/fNN-*.test.ts` e a própria pasta em `docs/features/` |
| Orquestrador, só na `main` | `docs/state.json` e o `README.md` depois da F01 |

- O orquestrador é o agente que coordena as features, faz os merges e atualiza o estado.
- O esquema do banco nasce completo na F01. As features paralelas, F04 e F05, não criam migração.
- Exceção prevista: F02, F03 e F06 podem registrar as próprias rotas em `src/app.ts` e ligar os próprios módulos às páginas de `src/events/`. Só a ligação, nada além dela. Fazem parte da ligação: a F02 apagar `src/web/provisional.ts`, a F03 incluir "Meus ingressos" no menu e a F06 trocar o resumo de vagas da gestão pelo painel.
- Exceção prevista: a F03 deixa encaixes vazios e já registrados em `src/partner/` e `src/cancellation/`. F04 e F05 os preenchem sem tocar em arquivo comum. Única ressalva: a F04 pode ajustar em `src/app.ts` a resposta a endereço malformado sob `/api/partner`, para que a chave seja verificada antes.

## Processo por feature

1. **Spec, plano e contrato**, commitados antes do código. O contrato traz os pré-requisitos de ambiente e itens verificáveis por comando ou efeito observável. Cada critério da feature no PRD, inclusive os cross-feature atribuídos a ela, aponta para pelo menos um item.
2. **Implementação**, com testes próprios e gates passando.
3. **Revisão de código** por outro agente. Quem implementou corrige os achados.
4. **Avaliação** por um agente de contexto vazio, em worktree próprio, parado no commit avaliado. Ele recebe só o contrato, o hash e este arquivo. Não recebe conversa nem resumo de quem implementou.
5. **Merge** do PR, só quando o relatório mais recente aprovar todos os itens.

Item reprovado volta para correção e gera uma nova avaliação. O avaliador não corrige código.

## Relatório de avaliação

Cada rodada gera um arquivo novo em `docs/features/FNN-nome/reports/`: `r1.md`, depois `r2.md`, e assim por diante. Ele registra:

- data;
- commit avaliado, com o hash completo;
- ferramenta e modelo usados;
- veredito de cada item do contrato, com evidência: saída de comando, resposta HTTP ou captura de tela.

O relatório entra sozinho em um commit próprio, na branch da feature, logo depois do commit avaliado. Depois disso, nunca é editado, renomeado nem reformatado.

## Git

- Uma branch por feature, com PR para a `main`.
- Só merge commit. Sem squash, rebase, amend ou force push: eles trocam os hashes citados nos relatórios.
- Para atualizar uma branch, faça merge da `main` nela e rode os gates. Se houver conflito em código, avalie de novo.
- F04 e F05 andam ao mesmo tempo, em worktrees separados. O primeiro commit de cada PR precisa ser anterior ao último commit do outro. Só faça o primeiro merge quando os dois PRs tiverem código commitado.

## Estado

`docs/state.json` só muda na `main`, pelo orquestrador, depois de um merge. PRs de feature não tocam nele.

| Status | Significado |
|---|---|
| `pending` | Sem início registrado |
| `in_progress` | Em andamento, ainda não integrada |
| `done` | Integrada à `main`, com o relatório mais recente aprovando tudo |

Depois de um merge, a feature integrada passa a `done` e as que começam em seguida passam a `in_progress`. `latestReport` é o caminho do relatório mais recente a partir da raiz, ou `null` se não houver relatório na `main`.

## Mapa dos artefatos

| Artefato | Caminho | Situação |
|---|---|---|
| Guia dos agentes | `AGENTS.md` | Existe. `CLAUDE.md` aponta para ele |
| PRD | `docs/prd.md` | Existe |
| Estado | `docs/state.json` | Existe |
| Spec, plano e contrato | `docs/features/FNN-nome/spec.md`, `plan.md` e `contract.md` | Criados no início de cada feature |
| Relatórios | `docs/features/FNN-nome/reports/rN.md` | Criados a cada avaliação |
| README | `README.md` | Existe: como rodar, endereços, credenciais, mapa com os PRs e decisões |

O nome exato da pasta de cada feature está em `docs/state.json`.
