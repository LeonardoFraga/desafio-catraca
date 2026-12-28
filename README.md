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

## Mapa

- [`AGENTS.md`](AGENTS.md): guia dos agentes, com regras do projeto e mapa dos artefatos.
- [`docs/prd.md`](docs/prd.md): o que o produto faz.
- [`docs/state.json`](docs/state.json): situação de cada feature.
