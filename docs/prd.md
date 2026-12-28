# Catraca: PRD do MVP

Este documento define o que o Catraca faz, como o produto se divide em features e como se comprova que elas funcionam sozinhas e juntas. As decisões técnicas ficam na spec de cada feature.

Sumário:

1. [Problema, visão e usuários](#1-problema-visão-e-usuários)
2. [Conceitos e contratos fixos](#2-conceitos-e-contratos-fixos)
3. [Regras do produto](#3-regras-do-produto)
4. [Interpretações adotadas](#4-interpretações-adotadas)
5. [Features](#5-features)
6. [Dependências e waves](#6-dependências-e-waves)
7. [Critérios cross-feature](#7-critérios-cross-feature)
8. [Rastreabilidade das regras](#8-rastreabilidade-das-regras)
9. [Ambiente e entrega](#9-ambiente-e-entrega)
10. [Fora de escopo](#10-fora-de-escopo)

## 1. Problema, visão e usuários

**Problema.** O Catraca vende ingressos para eventos pequenos: shows em bar, workshops, meetups. Uma primeira versão tinha features que funcionavam isoladas e falhavam quando se encontravam. Evento cancelado ainda liberava entrada, o painel contava estorno como receita e um show de 100 lugares vendeu 112 ingressos.

**Visão.** Um organizador publica um evento, vende pela vitrine e por parceiros, controla a entrada e confia nos números. Vitrine, API, check-in, cancelamento e painel sempre contam a mesma história sobre o mesmo ingresso.

**Usuários.**

| Perfil | Como entra | O que faz |
|---|---|---|
| Visitante | Sem login | Vê a vitrine de eventos |
| Participante | Cria a própria conta com nome, e-mail e senha | Entra, sai, compra ingressos e vê os que comprou |
| Organizador | Conta criada só pela seed, nunca pelo produto | Cria e opera os próprios eventos |
| Parceiro | Sistema externo, autenticado por uma chave | Vende ingressos pela API de parceiros |

## 2. Conceitos e contratos fixos

Mensagens, rótulos, valores, rotas, campos e códigos desta seção são literais. Nenhuma feature pode alterá-los.

### 2.1 Situações do evento

- **Rascunho:** acabou de ser criado e ainda não está à venda.
- **Publicado:** está à venda.
- **Cancelado:** foi publicado e depois cancelado, em definitivo.

### 2.2 Status do ingresso

A interface mostra o rótulo. A API usa o valor.

| Rótulo | Valor na API | Quando se aplica |
|---|---|---|
| pendente | `pending` | A compra foi criada e o gateway ainda não respondeu |
| confirmado | `confirmed` | O gateway aprovou |
| recusado | `declined` | O gateway recusou |
| cancelado | `cancelled` | O ingresso estava pendente quando o evento foi cancelado |
| estornado | `refunded` | O ingresso estava confirmado quando o evento foi cancelado |

O check-in não é um status. É uma informação separada, exposta na API pelo campo `checkedIn`.

### 2.3 Gateway de pagamento simulado

O modo padrão do produto usa um gateway simulado. O resultado e o tempo de resposta dependem do final do número do cartão:

| Final do cartão | Resultado | Tempo de resposta |
|---|---|---|
| `0001` | aprovado | entre 2 e 5 segundos |
| `0002` | recusado | entre 2 e 5 segundos |
| `0003` | aprovado | entre 30 e 40 segundos |
| `0004` | recusado | entre 30 e 40 segundos |
| qualquer outro | recusado | entre 2 e 5 segundos |

O número do cartão tem 16 dígitos, como `4000000000000001`. Fora desse formato, a compra é rejeitada antes de criar o ingresso.

### 2.4 API de parceiros

Toda rota exige o cabeçalho `X-Api-Key` com a chave de parceiro documentada no README. Sem ele, ou com chave inválida, a resposta é `401` com `{"error":"unauthorized"}`. Os IDs são strings.

**Eventos à venda.** Lista só os publicados e não cancelados. `availableSeats` é igual às vagas disponíveis de R05.

```
GET /api/partner/events

200
[
  {
    "id": "evt_8f2k",
    "name": "Jazz no Porão",
    "startsAt": "2026-12-05T21:00:00-03:00",
    "priceCents": 10000,
    "availableSeats": 2
  }
]
```

**Compra de um ingresso.**

```
POST /api/partner/events/{eventId}/purchases
Content-Type: application/json

{ "buyerEmail": "ana@example.com", "cardNumber": "4000000000000001" }

202
{ "ticketId": "tkt_51xq", "code": "K7Q2M9XA", "status": "pending" }
```

**Consulta de um ingresso.** Vale para ingressos de qualquer canal de venda.

```
GET /api/partner/tickets/{ticketId}

200
{ "ticketId": "tkt_51xq", "code": "K7Q2M9XA", "eventId": "evt_8f2k", "status": "confirmed", "checkedIn": false }
```

**Erros.** Na compra, as verificações seguem a ordem da tabela, e a primeira que falhar define a resposta.

| Rota | Ordem | Situação | Status HTTP | Corpo |
|---|---|---|---|---|
| Todas | 1 | Chave ausente ou inválida | `401` | `{"error":"unauthorized"}` |
| Compra | 2 | Corpo inválido: campo faltando, e-mail mal formado ou cartão sem 16 dígitos | `422` | `{"error":"invalid_request"}` |
| Compra | 3 | Evento inexistente, em rascunho ou cancelado | `404` | `{"error":"event_not_available"}` |
| Compra | 4 | Sem vaga disponível | `409` | `{"error":"sold_out"}` |
| Consulta de ingresso | 2 | Ingresso inexistente | `404` | `{"error":"ticket_not_found"}` |

As compras pela API não pertencem a nenhuma conta de participante. Mesmo assim, valem para lotação, painel, check-in e cancelamento exatamente como as da vitrine.

## 3. Regras do produto

### Eventos

- **R01. Dados do evento.** Todo evento tem nome, data e hora de início, local, lotação e preço. A lotação é um número inteiro, no mínimo 1. O preço é em reais e maior que zero. Tanto na criação quanto na edição, o início precisa estar no futuro.
- **R02. Publicação.** O evento é criado como rascunho. Só aparece na vitrine e na listagem da API, e só aceita compras, quando está publicado e não foi cancelado.
- **R03. Mudança de lotação e preço.** A lotação nunca pode ficar abaixo das vagas ocupadas, definidas em R05. Um preço novo só vale para compras feitas depois da mudança.
- **R04. Página de gestão.** Cada evento tem uma página de gestão com URL própria. Nela o organizador edita, publica e cancela o evento, faz o check-in e vê o painel.

### Vagas e compra

- **R05. Vagas.** Ocupam vaga os ingressos pendentes e os confirmados. As vagas disponíveis são a lotação menos as ocupadas. Em evento cancelado, são zero.
- **R06. Compra.** Cada compra é de um único ingresso, feita pelo participante na vitrine ou pelo parceiro na API. O ingresso nasce pendente e já ocupa vaga. Quem compra recebe a resposta sem esperar o gateway.
- **R07. Esgotado.** Sem vaga disponível, a compra é recusada. A vitrine exibe `Ingressos esgotados`, no lugar da compra ou como resposta à tentativa, e a API responde `sold_out`. As vagas ocupadas nunca ultrapassam a lotação, mesmo com compras simultâneas.
- **R08. Resposta do gateway.** Se o gateway aprova, o ingresso passa a confirmado. Se recusa, passa a recusado e a vaga volta a ficar disponível.
- **R09. Código do ingresso.** Todo ingresso tem um código único, que é usado no check-in. Em "Meus ingressos", o participante vê o evento, o status e o código de cada ingresso que comprou.

### Check-in

- **R10. Validação na entrada.** O organizador informa o código de um ingresso na página de gestão do evento. As situações são verificadas nesta ordem, e a primeira verdadeira define a mensagem:

| Ordem | Situação | Mensagem |
|---|---|---|
| 1 | O código não existe ou pertence a outro evento | `Ingresso inválido para este evento` |
| 2 | O evento está cancelado | `Evento cancelado` |
| 3 | O ingresso não está confirmado | `Ingresso não confirmado` |
| 4 | O ingresso já passou pelo check-in | `Ingresso já utilizado` |
| 5 | Nenhuma das anteriores | `Entrada liberada` |

Em evento cancelado, a regra permite trocar o campo de check-in pela mensagem `Evento cancelado`. Se o campo continuar disponível, vale a tabela.

### Cancelamento

- **R11. Cancelamento do evento.** O organizador pode cancelar um evento publicado, sem volta. O evento sai da vitrine e da API, para de vender e não pode mais ser editado nem republicado. Em até 10 segundos, os ingressos confirmados ficam estornados e os pendentes ficam cancelados. Uma resposta do gateway que chegue depois não altera nenhum deles.

### Painel

- **R12. Números do evento.** A página de gestão mostra o painel do evento, que soma as vendas da vitrine e da API:

| Rótulo | O que mostra |
|---|---|
| Confirmados | Ingressos confirmados, com ou sem check-in |
| Pendentes | Ingressos pendentes |
| Check-ins | Ingressos confirmados que já passaram pelo check-in |
| Vagas disponíveis | Conforme R05 |
| Receita | Soma do valor pago pelos ingressos confirmados, ao preço vigente no momento de cada compra |
| Estornados | Ingressos estornados |

### Acesso

- **R13. Isolamento.** Na área de organizador, cada um vê e opera apenas os próprios eventos. Isso vale também para quem abre diretamente a URL da página de gestão de um evento alheio. Participantes e visitantes não acessam essa área.

## 4. Interpretações adotadas

As regras acima vêm da fundadora. Os pontos abaixo são leituras do time para o que elas deixam em aberto. Em caso de conflito, a regra vence.

| Ponto | Leitura adotada |
|---|---|
| Evento cuja data já passou | Continua na vitrine e à venda, porque R02 só exclui rascunho e cancelado |
| Publicar rascunho cuja data venceu | É permitido, porque R01 exige data futura ao criar e ao editar |
| Cancelar rascunho | Não é oferecido, porque R11 trata de evento publicado |
| Voltar um evento publicado para rascunho | Não existe |
| Organizador comprando na vitrine | Não é permitido, porque R06 cita participante e parceiro |
| Depois de criar a conta | O participante já fica com a sessão aberta |
| E-mail da conta | Identifica uma única conta, sem diferenciar maiúsculas de minúsculas |
| Preço com centavos | Aceita até duas casas decimais, porque a API informa o preço em centavos inteiros |
| Check-in em evento cancelado | O campo continua disponível e segue a tabela de R10 |
| Ingresso que passou pelo check-in e depois foi estornado | A API mostra `refunded` com `checkedIn` verdadeiro. O painel não o conta em Check-ins |
| Código digitado no check-in | Espaços e diferença entre maiúsculas e minúsculas são ignorados. Por isso, dois códigos nunca diferem só nisso |
| Formato do cartão | São exatamente 16 dígitos. Cartão com espaços é rejeitado. Na API, o valor precisa ser texto, não número |
| Corpo que não é JSON válido na compra pela API | Conta como corpo inválido |
| Edição rejeitada | Nada do que foi enviado é salvo |
| Reinício do produto com ingresso pendente | A resposta do gateway não se perde. Se o prazo venceu com o produto parado, ela é aplicada quando ele volta. Se não venceu, chega no prazo original |
| Derrubar o ambiente | Encerra portas e containers, mas não apaga os dados |
| Eventos na seed | Não há. A seed cria só as três contas |

## 5. Features

Cada critério tem um ID estável. Os parênteses citam as regras que ele comprova. "Envio direto" significa mandar a requisição sem passar pela tela, como faria alguém com um formulário antigo aberto.

| ID | Feature | Consome de | Wave |
|---|---|---|---|
| F01 | Base e contas | nenhuma | 1 |
| F02 | Eventos e vitrine | F01 | 2 |
| F03 | Compra e gateway | F01, F02 | 3 |
| F04 | API de parceiros | F01, F02, F03 | 4 |
| F05 | Cancelamento | F02, F03 | 4 |
| F06 | Check-in e painel | F02, F03, F04, F05 | 5 |

"Consome" lista o comportamento que a feature usa diretamente. O ambiente e a base de dados comum de F01 são o chão de todas e não contam como consumo de F05 e F06.

**Acesso à página de gestão.** F01 provê a sessão e o papel de quem está logado. F02 usa os dois e provê uma única checagem de acesso ao evento: só passa o organizador dono. F05 e F06 usam essa checagem pronta em todas as suas ações e não consultam sessão nem papel por conta própria. Por isso, não consomem F01.

### F01. Base e contas

**Objetivo.** Oferecer um ambiente que sobe sozinho e contas com o papel certo.

**Provê**
- Ambiente: comandos de subir, derrubar e gates.
- Seed com dois organizadores e um participante.
- Cadastro de participante, entrada, saída, sessão e papel da pessoa logada.
- Área de organizador com entrada restrita ao papel de organizador.
- Chave de parceiro válida e documentada.
- Base de dados comum para contas, eventos e ingressos, com os cinco status e a informação de check-in.

**Consome.** Nada de outras features.

**Critérios de aceite**
- **F01-AC1** (ambiente). Em um clone limpo, um único comando deixa o produto acessível e com a seed carregada, sem outro passo e sem chave de pagamento.
- **F01-AC2** (ambiente). O comando de derrubar encerra tudo que a subida iniciou: nenhuma porta do produto responde e nenhum container do projeto continua rodando.
- **F01-AC3** (ambiente). Depois de derrubar, subir de novo funciona sem erro. A seed roda outra vez sem duplicar contas, e as credenciais documentadas continuam funcionando.
- **F01-AC4** (ambiente). O comando de gates executa testes automatizados, termina com sucesso quando tudo passa e com falha quando algum teste falha.
- **F01-AC5** (ambiente). O README informa as credenciais dos dois organizadores e do participante e a chave de parceiro. As três contas entram com essas credenciais, cada uma com o seu papel.
- **F01-AC6** (ambiente). O `AGENTS.md` da raiz traz os comandos de subir, derrubar e gates, as regras do projeto e o mapa dos artefatos. Se houver arquivo específico de uma ferramenta, ele aponta para o `AGENTS.md`.
- **F01-AC7** (perfis de uso). Um visitante cria conta com nome, e-mail e senha e passa a usar o produto como participante, já com a sessão aberta.
- **F01-AC8** (perfis de uso). O participante sai e deixa de acessar as páginas que exigem login. Entra de novo com a senha correta e é recusado com a senha errada.
- **F01-AC9** (perfis de uso). O cadastro não oferece nem aceita, inclusive por envio direto, a criação de conta de organizador.
- **F01-AC10** (R13). O organizador acessa a área de organizador. Participante e visitante não acessam.

### F02. Eventos e vitrine

**Objetivo.** Permitir que o organizador crie, edite e publique os próprios eventos, e que qualquer pessoa veja os que estão à venda.

**Provê**
- Criação, edição e publicação de eventos.
- Lista dos eventos do organizador e página de gestão com URL própria.
- Checagem de acesso ao evento: só o organizador dono passa.
- Situação do evento, com o efeito de cada uma sobre venda, edição e publicação.
- Preço e lotação vigentes.
- Cálculo único de vagas ocupadas e disponíveis.
- Relação de eventos à venda e a vitrine pública.

**Consome**
- De F01: sessão, papel, contas da seed e área de organizador.

**Critérios de aceite**
- **F02-AC1** (R01, R02). O organizador cria um evento com nome, data e hora, local, lotação e preço. Ele nasce como rascunho e aparece na lista do seu organizador.
- **F02-AC2** (R01). Criar ou editar com campo faltando, lotação não inteira ou menor que 1, ou preço igual ou menor que zero é rejeitado e nada é salvo, inclusive por envio direto.
- **F02-AC3** (R01). Criar ou editar com data de início no passado é rejeitado e nada é salvo, inclusive por envio direto.
- **F02-AC4** (R02). Sem login, a vitrine não mostra o rascunho. Depois de publicado, o evento aparece.
- **F02-AC5** (R04). Cada evento tem uma página de gestão com URL própria, que pode ser copiada e reaberta. Nela o organizador edita e publica.
- **F02-AC6** (R03, R05). Reduzir a lotação para menos que as vagas ocupadas é rejeitado, sem salvar nenhum outro campo enviado junto. Reduzir até o número de vagas ocupadas e aumentar são aceitos.
- **F02-AC7** (R05). As vagas disponíveis são a lotação menos os ingressos pendentes e confirmados. Recusados, cancelados e estornados não ocupam vaga. Em evento cancelado, o resultado é zero.
- **F02-AC8** (R13). Um organizador não vê evento de outro na sua lista. Ao abrir a URL de gestão do evento alheio, não recebe nenhum dado dele. Editar ou publicar por envio direto também é recusado, sem efeito.
- **F02-AC9** (R13). Participante e visitante que abrem a URL de gestão não recebem nenhum dado do evento e não conseguem editar nem publicar por envio direto.

F02 é entregue antes de existir compra. Seus testes de vagas usam ingressos preparados como dado de teste. X04 repete a prova com compras reais.

### F03. Compra e gateway

**Objetivo.** Vender um ingresso por vez sem ultrapassar a lotação e levar cada compra até a resposta do gateway.

**Provê**
- Regra única de compra, usada por qualquer canal de venda.
- Compra pela vitrine e a página "Meus ingressos".
- Ingresso com código único e valor pago, com ou sem conta de participante vinculada.
- Gateway simulado e a passagem de pendente para confirmado ou recusado.
- Garantia de que a resposta do gateway só altera ingresso pendente.

**Consome**
- De F01: conta, sessão e papel de participante.
- De F02: eventos à venda, preço e lotação vigentes, cálculo de vagas e vitrine.

**Critérios de aceite**
- **F03-AC1** (R05, R06). A compra pela vitrine é respondida sem esperar o gateway. O ingresso nasce pendente, e as vagas disponíveis caem em 1 na hora.
- **F03-AC2** (R06, R08, R09). Com cartão final `0001`, o ingresso aparece em "Meus ingressos" com evento, código e status pendente. Em até 5 segundos da compra, recarregar a página mostra confirmado.
- **F03-AC3** (R05, R08). Com cartão final `0002`, ou com um final fora da tabela do gateway, o ingresso fica recusado em até 5 segundos e a vaga é liberada.
- **F03-AC4** (R05, R06, R08). Com finais `0003` e `0004`, o ingresso segue pendente e ocupando vaga até a resposta, que chega entre 30 e 40 segundos. O primeiro fica confirmado. O segundo fica recusado e libera a vaga.
- **F03-AC5** (R06). Cartão que não tenha exatamente 16 dígitos é rejeitado, inclusive por envio direto. Nenhum ingresso é criado e nenhuma vaga é ocupada.
- **F03-AC6** (R02, R07). Um evento publicado sem vaga continua na vitrine e exibe `Ingressos esgotados`, no lugar da compra ou como resposta à tentativa. O envio direto também é recusado, sem criar ingresso.
- **F03-AC7** (R07). Em duas rodadas, cada uma em um evento novo com lotação 5, 30 compras simultâneas resultam em exatamente 5 aceitas e 25 recusadas por falta de vaga.
- **F03-AC8** (R09). Cada ingresso recebe um código diferente de todos os outros, inclusive de outros eventos.
- **F03-AC9** (R06, R09). Só participante logado compra na vitrine. Em "Meus ingressos", cada um vê todos os ingressos que comprou e nenhum de outra pessoa.
- **F03-AC10** (R02). A compra de evento em rascunho por envio direto é recusada, sem criar ingresso.
- **F03-AC11** (R08). Uma compra lenta não atrasa as outras. Com um cartão final `0003` ainda pendente, uma compra posterior com final `0001` é confirmada em até 5 segundos.
- **F03-AC12** (R08). Se o produto reinicia com um ingresso pendente, a resposta do gateway ainda chega. O ingresso fica confirmado ou recusado conforme o cartão e não permanece pendente para sempre.
- **F03-AC13** (R06, R08). No modo padrão, sem nenhuma configuração ou chave de pagamento, o produto vende e segue os resultados e tempos da tabela do gateway.

### F04. API de parceiros

**Objetivo.** Permitir que parceiros listem eventos, vendam e consultem ingressos pelo contrato da seção 2.4.

**Provê**
- As três rotas da API de parceiros.
- Vendas sem conta de participante vinculada.
- Consulta do status e do check-in de ingressos de qualquer canal.

**Consome**
- De F01: chave de parceiro.
- De F02: eventos à venda, situação do evento e cálculo de vagas.
- De F03: regra única de compra, ingressos e o ciclo de resposta do gateway.

**Critérios de aceite**
- **F04-AC1** (R02, R05). A listagem responde `200` só com eventos à venda e com os campos do contrato. `priceCents` e `availableSeats` são números inteiros, e `availableSeats` é igual às vagas disponíveis.
- **F04-AC2** (R06, R09). Uma compra válida responde `202` com `ticketId`, `code` e `status` igual a `pending`, sem esperar o gateway.
- **F04-AC3** (R08, R09). A consulta responde `200` com `ticketId`, `code`, `eventId`, `status` e `checkedIn`, para ingresso vendido pela API ou pela vitrine. O status acompanha a resposta do gateway.
- **F04-AC4** (contrato da API). Sem o cabeçalho `X-Api-Key` ou com chave inválida, as três rotas respondem `401` com `{"error":"unauthorized"}`, mesmo que o corpo, o evento ou o ingresso também sejam inválidos.
- **F04-AC5** (contrato da API). Campo faltando, e-mail mal formado, cartão sem 16 dígitos ou JSON inválido responde `422` com `{"error":"invalid_request"}`, sem criar ingresso.
- **F04-AC6** (R02). A compra de evento inexistente ou em rascunho responde `404` com `{"error":"event_not_available"}`.
- **F04-AC7** (R07). A compra sem vaga disponível responde `409` com `{"error":"sold_out"}`, sem criar ingresso.
- **F04-AC8** (contrato da API). Com mais de um erro, a resposta segue a ordem 401, 422, 404, 409. Exemplos: corpo inválido em evento inexistente dá `422`, e corpo inválido em evento esgotado também dá `422`.
- **F04-AC9** (contrato da API). A consulta de ingresso inexistente responde `404` com `{"error":"ticket_not_found"}`.
- **F04-AC10** (R07). Em duas rodadas, cada uma em um evento novo com lotação 5, 30 compras simultâneas pela API dão exatamente 5 respostas `202` e 25 respostas `409`.
- **F04-AC11** (R05, R08). Uma compra com cartão final `0004` reduz `availableSeats` enquanto está pendente. Depois da recusa, o ingresso fica `declined` e `availableSeats` volta ao valor anterior.
- **F04-AC12** (R09). Uma compra pela API com o e-mail de um participante cadastrado não aparece em "Meus ingressos" dele.

A compra de evento cancelado pela API é comprovada em X13, quando F04 e F05 já estão integradas.

### F05. Cancelamento

**Objetivo.** Encerrar um evento publicado em definitivo e acertar o status de todos os ingressos.

**Provê**
- Ação de cancelar na página de gestão.
- Evento na situação cancelado, sem volta.
- Ingressos estornados e cancelados, que não mudam mais.

**Consome**
- De F02: página de gestão, checagem de acesso ao evento, situação do evento e seus efeitos sobre vitrine, edição e publicação.
- De F03: ingressos pendentes e confirmados, e a garantia de que a resposta do gateway só altera ingresso pendente.

**Critérios de aceite**
- **F05-AC1** (R04, R11). O organizador cancela um evento publicado pela página de gestão. Em rascunho, a ação não é oferecida, e o envio direto é recusado sem efeito.
- **F05-AC2** (R02, R11). O evento cancelado sai da vitrine. Uma compra enviada por quem já estava com a página aberta é recusada, sem criar ingresso.
- **F05-AC3** (R11). Em até 10 segundos do cancelamento, todos os confirmados ficam estornados e todos os pendentes ficam cancelados. Os recusados continuam recusados.
- **F05-AC4** (R11). A página de gestão do evento cancelado não permite editar, publicar nem cancelar outra vez. O envio direto dessas ações é recusado, sem efeito.
- **F05-AC5** (R11). Quando a resposta do gateway chega depois do cancelamento, aprovando ou recusando, o ingresso continua cancelado. Isso vale também se o produto reiniciar nesse intervalo.
- **F05-AC6** (R05, R11). As vagas disponíveis do evento cancelado são zero.
- **F05-AC7** (R09, R11). O participante continua vendo em "Meus ingressos" os ingressos do evento cancelado, com o status estornado ou cancelado.
- **F05-AC8** (R13). Outro organizador, participante e visitante não conseguem cancelar o evento, nem por envio direto.
- **F05-AC9** (R06, R11). Com compras e cancelamento ao mesmo tempo, nenhum ingresso do evento termina pendente ou confirmado. Cada compra é aceita e depois cancelada ou estornada, ou é recusada.
- **F05-AC10** (R08, R11). Com cancelamento e resposta do gateway ao mesmo tempo, o ingresso termina em um status coerente com quem veio primeiro: estornado se a aprovação veio antes, recusado se a recusa veio antes, cancelado se o cancelamento veio antes.

### F06. Check-in e painel

**Objetivo.** Controlar a entrada com uma resposta exata para cada código e mostrar números que batem com os ingressos.

**Provê**
- Check-in na página de gestão.
- Informação de que o ingresso já entrou.
- Painel do evento.

**Consome**
- De F02: página de gestão, checagem de acesso ao evento, situação do evento e cálculo de vagas.
- De F03: ingressos com código, status e valor pago.
- De F04: ingressos vendidos pela API e a consulta que expõe `checkedIn`.
- De F05: evento cancelado e ingressos estornados e cancelados.

**Critérios de aceite**
- **F06-AC1** (R04, R10). Na página de gestão, o código de um ingresso confirmado que ainda não entrou resulta em `Entrada liberada`.
- **F06-AC2** (R10). O mesmo código, informado de novo, resulta em `Ingresso já utilizado`.
- **F06-AC3** (R10). O código de um ingresso pendente ou recusado, em evento não cancelado, resulta em `Ingresso não confirmado`.
- **F06-AC4** (R10). Um código que não existe, como `ZZZZZZZZ`, ou que é de outro evento resulta em `Ingresso inválido para este evento`.
- **F06-AC5** (R10). Em evento cancelado, o código de qualquer ingresso do evento resulta em `Evento cancelado`, inclusive se ele foi recusado ou já tinha entrado. Um código inexistente ou de outro evento continua resultando em `Ingresso inválido para este evento`.
- **F06-AC6** (R10). Com o mesmo código informado várias vezes ao mesmo tempo, só uma resposta é `Entrada liberada`. As outras são `Ingresso já utilizado`.
- **F06-AC7** (R04, R12). A página de gestão mostra Confirmados, Pendentes, Check-ins, Vagas disponíveis, Receita e Estornados, com esses rótulos. Cada número bate com os ingressos do evento.
- **F06-AC8** (R12). Um check-in aumenta Check-ins em 1. Não altera Confirmados, Vagas disponíveis nem Receita.
- **F06-AC9** (R03, R12). A receita soma o valor pago em cada ingresso confirmado. Dois ingressos a R$ 100,00 e um comprado depois da mudança para R$ 150,00 somam `R$ 350,00`. Pendentes e recusados não entram na soma.
- **F06-AC10** (R12). Em evento cancelado, Confirmados, Pendentes, Check-ins e Vagas disponíveis são 0 e a Receita é `R$ 0,00`. Estornados mostra os que estavam confirmados, inclusive os que já tinham entrado.
- **F06-AC11** (R13). Outro organizador, participante e visitante não veem o painel e não fazem check-in no evento, nem por envio direto. A tentativa não altera nenhum ingresso.
- **F06-AC12** (R10, R11). Com check-in e cancelamento ao mesmo tempo, a entrada só é liberada se o check-in veio antes. Depois do cancelamento, a resposta é sempre `Evento cancelado`.

## 6. Dependências e waves

Uma wave é um grupo de features sem dependência entre si, que podem ser feitas ao mesmo tempo. Cada wave só começa quando tudo que ela consome já está avaliado e integrado à `main`.

A seta vai de quem provê para quem consome.

```mermaid
flowchart TD
  F01[F01 Base] --> F02[F02 Eventos]
  F01 --> F03[F03 Compra]
  F01 --> F04[F04 API]
  F02 --> F03
  F02 --> F04
  F02 --> F05[F05 Cancelamento]
  F02 --> F06[F06 Check-in e painel]
  F03 --> F04
  F03 --> F05
  F03 --> F06
  F04 --> F06
  F05 --> F06
```

| Wave | Features | Pode começar quando |
|---|---|---|
| 1 | F01 | De imediato |
| 2 | F02 | F01 integrada |
| 3 | F03 | F02 integrada |
| 4 | **F04 e F05, em paralelo** | F03 integrada |
| 5 | F06 | F04 e F05 integradas |

F04 e F05 não consomem nada uma da outra. As duas partem da mesma situação do evento, provida por F02, e dos mesmos ingressos, providos por F03. O encontro das duas é comprovado em X13.

| Provê | Consome | O que passa pela aresta | Critério |
|---|---|---|---|
| F01 | F02 | Sessão, papel, contas da seed e área de organizador | X01 |
| F01 | F03 | Conta, sessão e papel de participante | X02 |
| F01 | F04 | Chave de parceiro | X03 |
| F02 | F03 | Eventos à venda, preço, lotação, vagas e vitrine | X04 |
| F02 | F04 | Eventos à venda, situação do evento e vagas | X05 |
| F02 | F05 | Página de gestão, checagem de acesso e efeitos da situação do evento | X06 |
| F02 | F06 | Página de gestão, checagem de acesso, situação do evento e vagas | X07 |
| F03 | F04 | Regra única de compra, ingressos e resposta do gateway | X08 |
| F03 | F05 | Ingressos pendentes e confirmados, e resposta do gateway só sobre pendentes | X09 |
| F03 | F06 | Código, status e valor pago de cada ingresso | X10 |
| F04 | F06 | Ingressos vendidos pela API e consulta de `checkedIn` | X11 |
| F05 | F06 | Evento cancelado e ingressos estornados e cancelados | X12 |

## 7. Critérios cross-feature

Há um critério para cada aresta do grafo, de X01 a X12. X13 é um critério extra, sem aresta própria. Todos usam o comportamento real das features envolvidas, sem dado preparado no lugar dele.

| ID | Origem e destino | A origem provê | Comprova-se no destino | Contrato |
|---|---|---|---|---|
| **X01** (R13) | F01 → F02 | Contas da seed, sessão e papel | Os organizadores A e B da seed entram, e cada um cria um evento que aparece só na própria lista. O participante da seed e um visitante não acessam a lista, a criação nem a página de gestão | F02 |
| **X02** (R06, R09) | F01 → F03 | Conta de participante criada pela interface e sua sessão | Uma conta recém-criada compra na vitrine e vê o ingresso em "Meus ingressos". Outra conta não o vê. Depois de sair, a página não mostra ingressos | F03 |
| **X03** (contrato da API) | F01 → F04 | Chave de parceiro documentada | A chave do README é aceita nas três rotas, antes e depois de derrubar e subir. Sem ela ou com outra, as três respondem `401` com `unauthorized` | F04 |
| **X04** (R03, R05, R07) | F02 → F03 | Preço e lotação vigentes, vagas e edição do evento | Com 2 vagas ocupadas por compras reais, reduzir a lotação para 1 é rejeitado. Mudar o preço e aumentar a lotação é aceito: a compra seguinte registra o preço novo e as anteriores mantêm o antigo. Com compra e redução de lotação ao mesmo tempo, as vagas ocupadas nunca passam da lotação | F03 |
| **X05** (R02, R05) | F02 → F04 | Eventos à venda e situação do evento | Um rascunho não aparece na listagem, e sua compra dá `404` com `event_not_available`. Publicado pela interface, ele aparece com preço e `availableSeats` corretos e aceita compra. Uma edição de preço ou lotação aparece na consulta seguinte | F04 |
| **X06** (R02, R04, R11, R13) | F02 → F05 | Página de gestão, checagem de acesso e efeitos da situação do evento | O dono cancela pela página de gestão, e o evento some da vitrine. As ações de editar e publicar, inclusive por envio direto, passam a ser recusadas. Outro organizador, participante e visitante não conseguem cancelar | F05 |
| **X07** (R05, R10, R13) | F02 → F06 | Página de gestão, checagem de acesso, situação do evento e vagas | O dono vê painel e check-in, com as mesmas vagas disponíveis usadas na venda. Na mesma URL, outro organizador, participante e visitante não veem nome, números nem ingressos. O código de um evento de B, usado no evento de A, dá `Ingresso inválido para este evento` | F06 |
| **X08** (R05, R06, R07, R08) | F03 → F04 | Regra única de compra e resposta do gateway | Vitrine e API disputam as mesmas vagas: a última, ocupada por uma compra pendente na API, faz a vitrine exibir `Ingressos esgotados` e a API responder `409`. A recusa do gateway libera a vaga para os dois canais. Com 30 compras simultâneas divididas entre vitrine e API, lotação 5, exatamente 5 são aceitas | F04 |
| **X09** (R08, R11) | F03 → F05 | Ingressos reais, pendentes e confirmados, e resposta do gateway | Com uma compra confirmada, uma `0003` e uma `0004` pendentes, o evento é cancelado. Em até 10 segundos ficam estornada, cancelada e cancelada. Passados 45 segundos das compras, nada mudou | F05 |
| **X10** (R03, R08, R10, R12) | F03 → F06 | Código, status e valor pago | Um ingresso comprado na vitrine dá `Ingresso não confirmado` enquanto pendente e `Entrada liberada` depois de confirmado. O painel acompanha a passagem de Pendentes para Confirmados. Após uma mudança de preço, a receita soma o valor pago em cada compra | F06 |
| **X11** (R10, R12) | F04 → F06 | Vendas pela API e consulta de ingresso | Um ingresso vendido pela API entra em Confirmados e na Receita e passa no check-in com `Entrada liberada`. A consulta passa a mostrar `checkedIn` verdadeiro, com status `confirmed`. Até 10 segundos após 30 compras simultâneas em evento com lotação 5, o painel mostra Confirmados 5 e Vagas disponíveis 0 | F06 |
| **X12** (R10, R11, R12) | F05 → F06 | Evento cancelado e status finais dos ingressos | Depois do cancelamento de um evento com um ingresso confirmado e um pendente, o código do confirmado dá `Evento cancelado`. O painel mostra Confirmados 0, Pendentes 0, Check-ins 0, Vagas disponíveis 0, Receita `R$ 0,00` e Estornados 1, e continua assim após a resposta do gateway | F06 |
| **X13** (R02, R11) | F04 com F05 | F04: as rotas da API. F05: o cancelamento | O evento cancelado some da listagem da API, e a compra dá `404` com `event_not_available`. Em até 10 segundos, a consulta mostra `refunded` para o ingresso que estava confirmado e `cancelled` para o que estava pendente. O segundo continua `cancelled` após a resposta do gateway | F06 |

X13 fica no contrato de F06 porque F04 e F05 são feitas em paralelo. F06 é a primeira feature que parte de uma `main` com as duas.

## 8. Rastreabilidade das regras

| Regra | Critérios de feature | Critérios cross-feature |
|---|---|---|
| R01 | F02-AC1, F02-AC2, F02-AC3 | nenhum |
| R02 | F02-AC1, F02-AC4, F03-AC6, F03-AC10, F04-AC1, F04-AC6, F05-AC2 | X05, X06, X13 |
| R03 | F02-AC6, F06-AC9 | X04, X10 |
| R04 | F02-AC5, F05-AC1, F06-AC1, F06-AC7 | X06 |
| R05 | F02-AC6, F02-AC7, F03-AC1, F03-AC3, F03-AC4, F04-AC1, F04-AC11, F05-AC6 | X04, X05, X07, X08 |
| R06 | F03-AC1, F03-AC2, F03-AC4, F03-AC5, F03-AC9, F03-AC13, F04-AC2, F05-AC9 | X02, X08 |
| R07 | F03-AC6, F03-AC7, F04-AC7, F04-AC10 | X04, X08 |
| R08 | F03-AC2, F03-AC3, F03-AC4, F03-AC11, F03-AC12, F03-AC13, F04-AC3, F04-AC11, F05-AC10 | X08, X09, X10 |
| R09 | F03-AC2, F03-AC8, F03-AC9, F04-AC2, F04-AC3, F04-AC12, F05-AC7 | X02 |
| R10 | F06-AC1, F06-AC2, F06-AC3, F06-AC4, F06-AC5, F06-AC6, F06-AC12 | X07, X10, X11, X12 |
| R11 | F05-AC1, F05-AC2, F05-AC3, F05-AC4, F05-AC5, F05-AC6, F05-AC7, F05-AC9, F05-AC10, F06-AC12 | X06, X09, X12, X13 |
| R12 | F06-AC7, F06-AC8, F06-AC9, F06-AC10 | X10, X11, X12 |
| R13 | F01-AC10, F02-AC8, F02-AC9, F05-AC8, F06-AC11 | X01, X06, X07 |

Os critérios de ambiente (F01-AC1 a F01-AC6), de perfis de uso (F01-AC7 a F01-AC9) e do contrato da API (F04-AC4, F04-AC5, F04-AC8, F04-AC9 e X03) não aparecem na tabela, porque comprovam exigências sem regra numerada.

## 9. Ambiente e entrega

### Ambiente

- **Máquina de quem avalia.** Linux ou macOS com apenas Docker, Git e Node.js LTS. Qualquer outro runtime roda em container.
- **Subir.** Um comando, a partir de um clone limpo, deixa tudo no ar com a seed carregada.
- **Derrubar.** Um comando encerra tudo que a subida iniciou.
- **Gates.** Um comando roda as verificações do projeto, com os testes automatizados, e passa na `main`. Cada feature acrescenta os próprios testes.
- **Seed.** Cria dois organizadores e um participante e pode rodar de novo sem erro.
- **Gateway.** O simulado é o padrão e não exige chave. O atraso só pode ser configurado em ambiente de teste. Sem configuração, vale a tabela da seção 2.3.
- **Agentes em paralelo.** O ambiente de uma feature não pode impedir o de outra de rodar ao mesmo tempo na mesma máquina.

### Entrega de cada feature

- Tem spec, plano e contrato. O contrato lista os pré-requisitos de ambiente e itens verificáveis por comando ou efeito observável.
- O contrato liga cada critério da feature, e cada critério cross-feature atribuído a ela na seção 7, a pelo menos um item.
- É avaliada contra o contrato por um agente de contexto separado de quem a implementou.
- Cada avaliação gera um relatório novo, com data, commit avaliado, ferramenta, modelo e veredito de cada item com evidência. O relatório não muda depois de commitado.
- Um item reprovado volta para correção e nova avaliação. A feature só termina quando o relatório mais recente aprova tudo.

### Entrega do projeto

- F04 e F05 são feitas ao mesmo tempo, em branches separadas, e integradas à `main` por PRs. O primeiro commit de cada PR é anterior ao último commit do outro.
- O arquivo de estado traz, para cada feature, o status e o caminho do relatório mais recente, e bate com a realidade.
- O README traz como rodar, endereços do produto e da API, credenciais e chave, mapa dos artefatos com os links dos PRs da wave paralela, e as decisões tomadas.
- Depois do último merge, o produto inteiro é verificado na `main`, a partir de um clone limpo. Todos os critérios deste PRD precisam valer juntos.

## 10. Fora de escopo

- Deploy e qualquer ambiente além do local.
- Gateway de pagamento real, e-mail e notificações.
- App mobile e qualidade visual.
- Cadastro de organizador pelo produto.
- Mais de um ingresso por compra e mapa de assentos.
- Cancelamento ou transferência de ingresso pelo participante.
- Atualização em tempo real. Recarregar a página para ver o status novo basta.
- Tratamento de diferentes fusos horários. O produto usa um único fuso, definido na spec.
- Voltar um evento publicado para rascunho e cancelar um rascunho.
