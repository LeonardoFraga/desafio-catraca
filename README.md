# Catraca

Venda de ingressos para eventos pequenos, pela vitrine e por uma API de parceiros.

## Como rodar

A máquina precisa de Docker em execução (com Docker Compose v2.20 ou mais novo), Git e Node.js LTS. Não é preciso rodar `npm install`: tudo roda em container, sem chave de pagamento.

| Ação | Comando |
|---|---|
| Subir | `npm run up` |
| Derrubar | `npm run down` |
| Gates (tipos e testes) | `npm run gates` |

`npm run up` só termina com o produto pronto. `npm run down` remove os containers e preserva os dados. Os gates usam ambiente próprio e não dependem do produto de pé.

## Endereços

| O quê | Endereço |
|---|---|
| Produto (`$WEB`) | `http://localhost:4300` |
| API de parceiros (`$API`) | `http://localhost:4300` |

As rotas da API ficam sob `$API/api/partner`, por exemplo `$API/api/partner/events`.

Para usar outra porta ou manter dois ambientes na mesma máquina, defina `WEB_PORT` e `COMPOSE_PROJECT_NAME`, com os mesmos valores ao subir e ao derrubar:

```sh
COMPOSE_PROJECT_NAME=catraca-2 WEB_PORT=4310 npm run up
COMPOSE_PROJECT_NAME=catraca-2 WEB_PORT=4310 npm run down
```

Ambientes em portas diferentes dividem o mesmo cookie no navegador: entrar em um encerra a sessão do outro. Use perfis separados.

## Credenciais

| Conta | E-mail | Senha |
|---|---|---|
| Organizador A | `org.a@catraca.test` | `organizador-a` |
| Organizador B | `org.b@catraca.test` | `organizador-b` |
| Participante | `participante@catraca.test` | `participante-1` |

Chave de parceiro, enviada no cabeçalho `X-Api-Key`: `catraca-parceiro-dev`. Para trocá-la, defina `PARTNER_API_KEY` ao subir.

## Mapa dos artefatos

- [`docs/prd.md`](docs/prd.md): o que o produto faz, as regras (R01 em diante) e os critérios de cada feature.
- [`docs/state.json`](docs/state.json): situação e relatório mais recente de cada feature.
- [`AGENTS.md`](AGENTS.md): stack, regras do projeto, processo e donos das pastas.

| Feature | Spec | Plano | Contrato | Relatório mais recente | PR |
|---|---|---|---|---|---|
| F01 Base e contas | [spec](docs/features/F01-base-e-contas/spec.md) | [plano](docs/features/F01-base-e-contas/plan.md) | [contrato](docs/features/F01-base-e-contas/contract.md) | [r1](docs/features/F01-base-e-contas/reports/r1.md) | [#1](https://github.com/LeonardoFraga/desafio-catraca/pull/1) |
| F02 Eventos e vitrine | [spec](docs/features/F02-eventos-e-vitrine/spec.md) | [plano](docs/features/F02-eventos-e-vitrine/plan.md) | [contrato](docs/features/F02-eventos-e-vitrine/contract.md) | [r1](docs/features/F02-eventos-e-vitrine/reports/r1.md) | [#2](https://github.com/LeonardoFraga/desafio-catraca/pull/2) |
| F03 Compra e gateway | [spec](docs/features/F03-compra-e-gateway/spec.md) | [plano](docs/features/F03-compra-e-gateway/plan.md) | [contrato](docs/features/F03-compra-e-gateway/contract.md) | [r1](docs/features/F03-compra-e-gateway/reports/r1.md) | [#3](https://github.com/LeonardoFraga/desafio-catraca/pull/3) |
| F04 API de parceiros | [spec](docs/features/F04-api-parceiros/spec.md) | [plano](docs/features/F04-api-parceiros/plan.md) | [contrato](docs/features/F04-api-parceiros/contract.md) | [r1](docs/features/F04-api-parceiros/reports/r1.md) | [#4](https://github.com/LeonardoFraga/desafio-catraca/pull/4) |
| F05 Cancelamento | [spec](docs/features/F05-cancelamento/spec.md) | [plano](docs/features/F05-cancelamento/plan.md) | [contrato](docs/features/F05-cancelamento/contract.md) | [r1](docs/features/F05-cancelamento/reports/r1.md) | [#5](https://github.com/LeonardoFraga/desafio-catraca/pull/5) |
| F06 Check-in e painel | [spec](docs/features/F06-checkin-e-painel/spec.md) | [plano](docs/features/F06-checkin-e-painel/plan.md) | [contrato](docs/features/F06-checkin-e-painel/contract.md) | [r1](docs/features/F06-checkin-e-painel/reports/r1.md) | [#7](https://github.com/LeonardoFraga/desafio-catraca/pull/7) |

O PR [#6](https://github.com/LeonardoFraga/desafio-catraca/pull/6) só corrigiu testes da F03, que dependiam da velocidade da máquina.

### Wave paralela: F04 e F05

**PRs: [#4, API de parceiros](https://github.com/LeonardoFraga/desafio-catraca/pull/4) e [#5, Cancelamento](https://github.com/LeonardoFraga/desafio-catraca/pull/5).** As duas features foram feitas ao mesmo tempo, em branches separadas. Horários de 28/12/2026, em UTC:

| Marco | F04, PR #4 | F05, PR #5 |
|---|---|---|
| Primeiro commit (spec, plano e contrato) | 16:29:25, [`d144909`](https://github.com/LeonardoFraga/desafio-catraca/commit/d144909) | 16:36:01, [`a79b5c5`](https://github.com/LeonardoFraga/desafio-catraca/commit/a79b5c5) |
| Último commit de código ou teste | 16:36:54, [`e29e878`](https://github.com/LeonardoFraga/desafio-catraca/commit/e29e878) | 16:53:51, [`e293407`](https://github.com/LeonardoFraga/desafio-catraca/commit/e293407) |
| Último commit (relatório) | 16:52:09, [`1d02776`](https://github.com/LeonardoFraga/desafio-catraca/commit/1d02776) | 17:07:16, [`df1b644`](https://github.com/LeonardoFraga/desafio-catraca/commit/df1b644) |
| Merge do PR | 16:52:26 | 17:07:31 |

O primeiro commit de cada PR é anterior ao último do outro. Quando o #4 entrou na `main`, a F05 já tinha código e testes commitados, de 16:38:10 a 16:41:39.

## Decisões

### Stack

A lista completa está em [`AGENTS.md`](AGENTS.md#stack). O que cada escolha resolve:

- **TypeScript em Node 24, sem build.** O Node executa os arquivos `.ts` direto. A checagem de tipos roda nos gates.
- **PostgreSQL com SQL à mão.** A garantia de lotação depende de uma trava de linha e da ordem dos comandos. No SQL, as duas ficam visíveis.
- **Fastify em um processo só.** Telas, API e gateway simulado usam as mesmas funções e o mesmo banco. Não há fila nem serviço extra para subir.
- **HTML no servidor, sem JavaScript no cliente.** Recarregar a página basta para ver um status novo, como o PRD define.
- **Dois containers, aplicação e banco.** A máquina não precisa de PostgreSQL nem de dependências instaladas.

### Lotação sob compras simultâneas (R07)

Vitrine e API vendem pela mesma função, `purchaseTicket`, em [`src/purchases/purchase.ts`](src/purchases/purchase.ts). Ela faz tudo em uma transação:

1. Trava a linha do evento com `SELECT ... FOR UPDATE`. Outra compra do mesmo evento espera aqui.
2. Recusa se o evento não está publicado.
3. Em **outro comando**, conta os ingressos pendentes e confirmados.
4. Recusa se não há vaga. Se há, grava o ingresso e a cobrança.

A contagem é separada por causa do isolamento padrão do PostgreSQL, `READ COMMITTED`: cada comando enxerga o que já estava confirmado quando ele começou. Se a contagem estivesse no comando que espera a trava, poderia ignorar o ingresso gravado durante a espera.

Não há contador de vagas guardado. A contagem sai sempre dos ingressos, então uma recusa libera a vaga sem nenhum ajuste. Edição, publicação, resposta do gateway, cancelamento e check-in começam pela mesma trava.

**Como foi provado.** Os testes rodam nos gates, com PostgreSQL real e requisições HTTP:

| Teste | O que faz |
|---|---|
| [`f03-purchases`](test/f03-purchases.test.ts), rajada | 30 compras simultâneas na vitrine, lotação 5, em 10 eventos. Exige 5 aceitas, 25 esgotadas e 5 ingressos no banco em cada um |
| [`f04-partner`](test/f04-partner.test.ts), rajadas | O mesmo pela API e, em outro teste, com 15 compras por canal |
| `f03-purchases`, compra e redução de lotação | As duas ao mesmo tempo, em 10 eventos. Só uma pode vencer |
| `f03-purchases`, última vaga | O teste segura a trava, espera a compra parar nela, ocupa a última vaga e solta. A compra precisa dar esgotado |

O avaliador também conferiu se os testes enxergam o defeito. Em cópias descartáveis, tirou a trava em uma e juntou trava e contagem na outra. A rajada falhou nas duas: item F03-C14 do [relatório da F03](docs/features/F03-compra-e-gateway/reports/r1.md). As rajadas contra o produto de pé estão em F03-C08 e, pela API e com os dois canais, em F04-C08 e F04-C09 do [relatório da F04](docs/features/F04-api-parceiros/reports/r1.md).

### Resposta assíncrona do gateway

- **Agendar.** O final do cartão define o resultado e a faixa de tempo. A compra grava os dois na tabela `gateway_charges`, com o prazo já sorteado, na mesma transação do ingresso. Não existe ingresso vendido sem resposta agendada. O comprador é respondido na hora, com o ingresso pendente.
- **Entregar.** Um laço dentro do processo da aplicação, em [`src/gateway/worker.ts`](src/gateway/worker.ts), busca as cobranças vencidas, entrega uma a uma e espera 250 ms até a próxima rodada. Uma compra lenta não atrasa as outras, porque só as vencidas entram na rodada.
- **Reiniciar.** O prazo está no banco, não na memória. Ao voltar, a aplicação entrega o que venceu enquanto estava parada e mantém o prazo das demais.
- **Não desfazer um cancelamento.** Cada entrega trava o evento e só altera ingresso que ainda está pendente. Se o evento foi cancelado antes, a cobrança é marcada como entregue e o ingresso não muda.
- **Falhar.** O erro em uma cobrança vai para o log e não impede as outras. Ela é tentada de novo na rodada seguinte.

O reinício, a falha e a resposta tardia são testados em [`test/f03-gateway.test.ts`](test/f03-gateway.test.ts). O cancelamento, com e sem reinício e nas duas ordens de chegada, em [`test/f05-cancellation.test.ts`](test/f05-cancellation.test.ts).

### Avaliação isolada de quem implementou

- **Contexto.** Pelo [processo](AGENTS.md#processo-por-feature), a avaliação é de outro agente, que começa sem contexto. Ele recebe só o contrato, o hash do commit e o `AGENTS.md`, sem conversa nem resumo da implementação, e não corrige código.
- **Contrato antes do código.** Spec, plano e contrato são o primeiro commit de cada PR de feature.
- **Ambiente.** O contrato manda clonar o repositório em pasta temporária, parar no commit avaliado e usar nome de projeto e porta próprios.
- **Rastro.** O relatório traz o hash avaliado e a evidência de cada item. Ele entra sozinho em um commit, logo depois do commit avaliado.

As seis features foram aprovadas na primeira rodada.
