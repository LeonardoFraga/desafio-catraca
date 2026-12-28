# F03. Compra e gateway: contrato de avaliação

Avalie um commit exato. Você precisa deste arquivo, do hash e do `AGENTS.md`. Execute os itens na ordem, porque alguns usam o estado deixado pelos anteriores. Um item só passa se todos os resultados esperados aparecerem.

## Pré-requisitos

- Linux ou macOS com Docker em execução, Docker Compose v2.20 ou mais novo, Git, Node.js LTS, `curl` e internet para baixar imagens e pacotes.
- Não rode `npm install`.
- Um navegador, para F03-C16 a F03-C18. Use um perfil sem cookies de `localhost`, porque outra cópia do produto em outra porta usa o mesmo cookie.
- Uma porta livre. O contrato usa a 4393. Se estiver ocupada, troque na preparação, sem usar 5000, 7000, 5432, 5433 nem 5436.
- Não rode outra carga pesada na máquina durante F03-C09 a F03-C12, que medem tempo.

Ainda não existe cancelamento pela interface. F03-C06 prepara a situação cancelada direto no banco.

## Preparação

Na raiz do repositório, preenchendo a primeira linha com o hash avaliado:

```sh
HASH='...'
AV="$(mktemp -d)"
cat > "$AV/env.sh" <<EOF
export HASH="$HASH"
export REPO="$(git rev-parse --path-format=absolute --git-common-dir)"
export AV="$AV"
export CLONE="$AV/clone"
export COMPOSE_PROJECT_NAME=catraca-aval-f03
export WEB_PORT=4393
EOF
cat >> "$AV/env.sh" <<'EOF'
export WEB="http://localhost:$WEB_PORT"
st() { curl -s -o /dev/null -w '%{http_code} %{redirect_url}\n' "$@"; }
dc() { docker compose -f "$CLONE/compose.yml" "$@"; }
sql() { dc exec -T db psql -U catraca -d catraca -Atc "$1" </dev/null; }
pronto() { until curl -sf -o /dev/null "$WEB/health"; do sleep 0.2; done; }
# editar SESSAO URL NOME LOTACAO PRECO: envia o formulário do evento; mostra o alerta, se houver, e o status com o destino
editar() {
  curl -s -o "$AV/editar.html" -w '%{http_code} %{redirect_url}\n' -b "$AV/$1" \
    --data-urlencode "name=$3" --data-urlencode 'startsAt=2035-06-10T21:00' --data-urlencode 'venue=Bar do Zé' \
    --data-urlencode "capacity=$4" --data-urlencode "price=$5" "$2" > "$AV/editar.txt"
  sed -n 's/.*<p role="alert">\([^<]*\)<\/p>.*/\1/p' "$AV/editar.html"
  cat "$AV/editar.txt"
}
# rascunho NOME LOTACAO PRECO e publicado NOME LOTACAO PRECO: criam um evento do Organizador A e mostram só o id
rascunho() { editar a "$WEB/organizador/eventos/novo" "$1" "$2" "$3" | sed -n 's/^303 .*\/\(evt_[0-9a-f]*\)$/\1/p'; }
publicado() { local id; id=$(rascunho "$@"); st -b "$AV/a" -X POST "$WEB/organizador/eventos/$id/publicar" > /dev/null; echo "$id"; }
# comprar SESSAO EVENTO CARTAO: mostra status, destino, segundos até a resposta e o título dela
comprar() {
  : > "$AV/compra-$1.html"
  curl -s -o "$AV/compra-$1.html" -w '%{http_code} %{redirect_url} %{time_total}s ' -b "$AV/$1" --data-urlencode "cardNumber=$3" "$WEB/eventos/$2/comprar"
  echo "$(sed -n 's/.*<h1>\(.*\)<\/h1>.*/\1/p' "$AV/compra-$1.html")"
}
# rajada SESSAO EVENTO QUANTIDADE CARTAO: compras simultâneas, com a contagem de cada status HTTP
rajada() { seq "$3" | xargs -P "$3" -I{} curl -s -o /dev/null -w '%{http_code}\n' -b "$AV/$1" -d "cardNumber=$4" "$WEB/eventos/$2/comprar" | sort | uniq -c | xargs; }
# meus SESSAO: uma linha "evento | status | código" por ingresso da tela
meus() { curl -s -b "$AV/$1" "$WEB/meus-ingressos" | sed -n 's/.*<tr id="tkt_[^"]*"><td>\(.*\)<\/td><td>\(.*\)<\/td><td>\(.*\)<\/td><\/tr>.*/\1 | \2 | \3/p'; }
# vitrine EVENTO [SESSAO]: o texto do evento na vitrine, ou "ausente"
vitrine() {
  curl -s -b "$AV/${2:-ninguem}" "$WEB/" | node -e '
    const page = require("fs").readFileSync(0, "utf8")
    const start = page.indexOf("id=\"" + process.argv[1] + "\"")
    if (start < 0) { console.log("ausente"); process.exit() }
    console.log(page.slice(page.indexOf(">", start) + 1, page.indexOf("</li>", start)).replace(/<[^>]+>/g, " ").replace(/[ \n]+/g, " ").trim())' "$1"
}
vagas() { vitrine "$1" | grep -oE 'Vagas disponíveis [0-9]+'; }
# situacao EVENTO: contagem de ingressos por status, no banco
situacao() { sql "SELECT status, count(*) FROM tickets WHERE event_id = '$1' GROUP BY status ORDER BY status" | xargs; }
total() { sql "SELECT count(*) FROM tickets"; }
EOF
: > "$AV/ninguem"
cat > "$AV/tempos.mjs" <<'EOF'
// compra cada cartão em um evento próprio e observa a tela até a resposta do gateway
import { readFileSync } from 'node:fs'
const [jar, ...pairs] = process.argv.slice(2)
const token = readFileSync(jar, 'utf8').split('\n').find((line) => line.includes('catraca_session')).split('\t').at(-1)
const headers = { cookie: `catraca_session=${token.trim()}` }
const web = process.env.WEB
const get = async (path) => (await fetch(web + path, { headers })).text()
const seats = async (id) => Number(/disponíveis<\/dt><dd>(\d+)/.exec((await get('/')).split(`id="${id}"`)[1])[1])
const state = async (ending) => {
  const row = (await get('/meus-ingressos')).split('\n').find((line) => line.includes(`<td>Tempo ${ending}</td>`))
  return /<\/td><td>(\w+)<\/td><td>([A-Z0-9]{8})</.exec(row)
}
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const watching = []
for (const pair of pairs) {
  const [ending, id] = pair.split('=')
  const before = await seats(id)
  const start = performance.now()
  const body = new URLSearchParams({ cardNumber: `400000000000${ending}` })
  const { status } = await fetch(`${web}/eventos/${id}/comprar`, { method: 'POST', redirect: 'manual', headers, body })
  const answered = Math.round(performance.now() - start)
  const [, first, code] = await state(ending)
  const during = await seats(id)
  watching.push((async () => {
    let label = first
    while (label === 'pendente' && performance.now() - start < 60000) {
      await wait(100)
      label = (await state(ending))[1]
    }
    const seconds = ((performance.now() - start) / 1000).toFixed(1)
    console.log(`${ending}: ${status} em ${answered} ms, ${first}, ${code}; ${label} em ${seconds} s; vagas ${before}, ${during}, ${await seats(id)}`)
  })())
}
await Promise.all(watching)
EOF
echo "$AV/env.sh"
```

Todo bloco abaixo supõe que esse arquivo foi carregado no mesmo shell, com `. <caminho impresso>/env.sh`. As variáveis criadas em um item são usadas nos seguintes; não troque de shell no meio.

## Itens

### F03-C01. Ambiente e gates

```sh
git clone -q "$REPO" "$CLONE" && cd "$CLONE" && git checkout -q --detach "$HASH"
git rev-parse HEAD; git status --porcelain --ignored
npm run up; echo "saida=$?"
npm run gates > "$AV/gates.log" 2>&1; echo "gates=$?"
grep -E 'tests [0-9]+|fail [0-9]+|corrida:' "$AV/gates.log"
dc config | grep -iE 'gateway|node_env'
dc exec -T app env </dev/null | grep -iE 'gateway|node_env'
```

Esperado: o hash é o avaliado, e o `git status` não imprime nada. `saida=0` e `gates=0`, com `fail 0`. Entre os testes `corrida:`, todos passando, está `corrida: 30 compras simultâneas em lotação 5`. Os dois últimos comandos não imprimem nada: o produto de pé está no modo padrão, sem configuração nem chave de pagamento.

### F03-C02. Contas: duas da seed e duas criadas pela interface

Com os e-mails e senhas do `README.md` do clone, para Organizador A e Participante:

```sh
st -c "$AV/a" --data-urlencode 'email=...' --data-urlencode 'password=...' "$WEB/entrar"
st -c "$AV/p" --data-urlencode 'email=...' --data-urlencode 'password=...' "$WEB/entrar"
```

```sh
st -c "$AV/ana" -d 'name=Ana&email=ana@example.com&password=ana-1' "$WEB/cadastro"
st -c "$AV/bia" -d 'name=Bia&email=bia@example.com&password=bia-1' "$WEB/cadastro"
curl -s -b "$AV/ana" "$WEB/meus-ingressos" | grep -E '<h1>|Você ainda não comprou'
curl -s -b "$AV/ana" "$WEB/" | grep -c 'href="/meus-ingressos"'
curl -s -b "$AV/a" "$WEB/" | grep -c 'href="/meus-ingressos"'
curl -s "$WEB/" | grep -c 'href="/meus-ingressos"'
```

Esperado: `303` nos quatro envios. `Meus ingressos` abre com `Você ainda não comprou ingressos.` O link aparece no menu da participante (1), e não no do organizador nem no do visitante (0 e 0).

### F03-C03. Compra na vitrine, com conta recém-criada

```sh
EV1=$(publicado 'Jazz no Porão' 3 '100,00')
vitrine "$EV1" ana
comprar ana "$EV1" 4000000000000001; meus ana; vagas "$EV1"
sleep 5; meus ana; vagas "$EV1"
meus bia; meus p
sql "SELECT t.price_cents, t.buyer_email, u.name, t.code FROM tickets t JOIN users u ON u.id = t.buyer_id WHERE event_id = '$EV1'"
```

Esperado: a vitrine mostra `Vagas disponíveis 3`, `Número do cartão` e `Comprar ingresso`. A compra dá `303` para `/meus-ingressos` em menos de 1 segundo. Logo depois, a tela mostra `Jazz no Porão | pendente | <código>`, e a vitrine, 2 vagas. Cinco segundos depois, `confirmado`, com o mesmo código e ainda 2 vagas. `meus bia` e `meus p` não imprimem nada. A linha do banco é `10000|ana@example.com|Ana|<mesmo código>`.

### F03-C04. Cartão fora do formato

```sh
antes=$(total)
for c in '' 400000000000001 40000000000000001 '4000 0000 0000 0001' ' 4000000000000001' '4000000000000001 ' 4000-0000-0000-0001 400000000000000a -400000000000001 '٤٠٠٠٠٠٠٠٠٠٠٠٠٠٠١'; do comprar ana "$EV1" "$c"; done
comprar ana "$EV1" "$(printf '4000000000000001\n.')"
st -b "$AV/ana" -X POST "$WEB/eventos/$EV1/comprar"
st -b "$AV/ana" -d 'cardNumber=4000000000000001&cardNumber=4000000000000001' "$WEB/eventos/$EV1/comprar"
st -b "$AV/ana" -H 'Content-Type: application/json' -d '{"cardNumber":4000000000000001}' "$WEB/eventos/$EV1/comprar"
echo "$antes $(total)"; vagas "$EV1"
curl -s -b "$AV/ana" "$WEB/" | grep -oE '<input name="cardNumber"[^>]*>' | sort -u
```

Esperado: quatorze respostas `422`, as onze primeiras com o título `Cartão inválido`. Os dois totais são iguais e as vagas continuam 2. O campo não tem `maxlength`, `type="number"` nem `pattern`.

### F03-C05. Quem pode comprar

```sh
antes=$(total)
st -d 'cardNumber=4000000000000001' "$WEB/eventos/$EV1/comprar"; st "$WEB/meus-ingressos"
st -b "$AV/a" -d 'cardNumber=4000000000000001' "$WEB/eventos/$EV1/comprar"; st -b "$AV/a" "$WEB/meus-ingressos"
st -b "$AV/ana" -H 'Origin: http://malicioso.example' -d 'cardNumber=4000000000000001' "$WEB/eventos/$EV1/comprar"
vitrine "$EV1"; vitrine "$EV1" a
echo "$antes $(total)"
```

Esperado: o visitante recebe `303` para `/entrar` nas duas rotas. O organizador recebe `403` nas duas. O envio com outra origem dá `403`. Na vitrine, o visitante vê `Entre para comprar` depois das vagas, e o organizador não vê nada depois delas. Nenhum dos dois vê `Comprar ingresso`. Os totais são iguais.

### F03-C06. Evento que não está à venda

```sh
antes=$(total)
EVD=$(rascunho 'Rascunho secreto' 5 '100,00'); EVC=$(publicado 'Encerrado' 5 '100,00')
sql "UPDATE events SET status = 'cancelled' WHERE id = '$EVC'"
for e in "$EVD" "$EVC" evt_0000000000000000 "$(printf 'x%.0s' $(seq 300))" '%00'; do comprar ana "$e" 4000000000000001; done
comprar ana "$EVD" 4000000000000001; grep -c 'Rascunho secreto' "$AV/compra-ana.html"
comprar ana "$EVD" 123
echo "$antes $(total)"
```

Esperado: `404` com `Evento indisponível` no rascunho, no cancelado, no inexistente e no id longo. O id com byte nulo dá `400`, nunca `500`. O nome do rascunho não aparece na recusa (0). O cartão inválido em rascunho dá `422`: o cartão é conferido antes do evento. Os totais são iguais.

### F03-C07. Ingressos esgotados

```sh
EV2=$(publicado 'Lotado' 1 '100,00')
comprar ana "$EV2" 4000000000000002
for s in bia a ninguem; do vitrine "$EV2" $s; done
comprar bia "$EV2" 4000000000000001; comprar bia "$EV2" 123
situacao "$EV2"
sleep 5; situacao "$EV2"; vitrine "$EV2" bia; meus ana | grep Lotado
comprar bia "$EV2" 4000000000000001; situacao "$EV2"
```

Esperado: com a única vaga ocupada por um ingresso pendente, o evento continua na vitrine, com `Vagas disponíveis 0 Ingressos esgotados` e sem compra nem convite para entrar, para participante, organizador e visitante. O envio direto dá `409` com `Ingressos esgotados`; com cartão inválido, `422`. No banco, só `pending|1`. Cinco segundos depois, `declined|1`: a vaga voltou, a compra reaparece na vitrine e Ana vê `Lotado | recusado`. A compra seguinte de Bia dá `303`, e a situação passa a `declined|1 pending|1`.

### F03-C08. Rajada: 30 compras simultâneas em lotação 5, em 10 eventos

```sh
RAJADA=''
for i in $(seq 10); do
  e=$(publicado "Rajada $i" 5 '100,00'); RAJADA="$RAJADA,'$e'"
  echo "$(rajada bia "$e" 30 4000000000000001) | $(situacao "$e") | $(vagas "$e")"
done
sleep 5
sql "SELECT e.name, e.capacity, count(*), count(*) FILTER (WHERE t.status = 'confirmed') FROM events e JOIN tickets t ON t.event_id = e.id WHERE e.id IN (${RAJADA#,}) GROUP BY e.id ORDER BY e.created_at"
```

Esperado: nos dez eventos, exatamente `5 303 25 409`, sem nenhum outro status, 5 ingressos no banco (pendentes ou já confirmados) e 0 vagas. Na consulta final, dez linhas com lotação 5, 5 ingressos e 5 confirmados.

### F03-C09. Fila cheia não trava o resto

Sessenta compras no mesmo evento, com 30 vagas, enquanto outra pessoa compra em outro evento e abre a vitrine.

```sh
EVG=$(publicado 'Fila' 30 '100,00'); EVO=$(publicado 'Outro' 5 '100,00')
rajada bia "$EVG" 60 4000000000000001 > "$AV/fila.txt" &
comprar ana "$EVO" 4000000000000001; curl -s -o /dev/null -w '%{http_code} %{time_total}s\n' "$WEB/"
wait; cat "$AV/fila.txt"
sleep 8; situacao "$EVG"; situacao "$EVO"
sql "SELECT e.name, round(max(extract(epoch FROM g.delivered_at - t.created_at)), 1) FROM gateway_charges g JOIN tickets t ON t.id = g.ticket_id JOIN events e ON e.id = t.event_id WHERE e.id IN ('$EVG', '$EVO') GROUP BY e.name ORDER BY 1"
```

Esperado: a compra no outro evento dá `303` e a vitrine `200`, cada uma em menos de 2 segundos. A fila dá `30 303 30 409`, sem nenhum `500`. Depois da espera, `confirmed|30` e `confirmed|1`. O maior tempo até a confirmação fica em até 5,0 segundos nos dois eventos.

### F03-C10. Tempos reais do modo padrão, com lentos na frente

Os cartões lentos são usados primeiro; os rápidos, logo depois. Dura cerca de 40 segundos.

```sh
set --
for f in 0003 0004 0001 0002 1234; do set -- "$@" "$f=$(publicado "Tempo $f" 1 '100,00')"; done
node "$AV/tempos.mjs" "$AV/p" "$@"
sql "SELECT e.name, t.status, round(extract(epoch FROM g.delivered_at - t.created_at), 1) FROM gateway_charges g JOIN tickets t ON t.id = g.ticket_id JOIN events e ON e.id = t.event_id WHERE e.name LIKE 'Tempo %' ORDER BY e.name"
```

Esperado, na tela: as cinco compras dão `303` em menos de 1000 ms e nascem `pendente`, com código. As três rápidas terminam antes das duas lentas.

| Final | Status final | Segundos | Vagas antes, durante e depois |
|---|---|---|---|
| `0001` | confirmado | 2,0 a 5,0 | 1, 0, 0 |
| `0002` | recusado | 2,0 a 5,0 | 1, 0, 1 |
| `1234` | recusado | 2,0 a 5,0 | 1, 0, 1 |
| `0003` | confirmado | 30,0 a 40,0 | 1, 0, 0 |
| `0004` | recusado | 30,0 a 40,0 | 1, 0, 1 |

Os tempos do banco ficam nas mesmas faixas.

### F03-C11. Reinício com ingresso pendente

Dura cerca de 45 segundos. O bloco usa dois cartões lentos e, enquanto eles esperam, reinicia a aplicação, derruba-a à força com uma compra rápida pendente e reinicia o banco.

```sh
EVL=$(publicado 'Reinício' 3 '100,00'); EVK=$(publicado 'Queda' 1 '100,00')
comprar ana "$EVL" 4000000000000003; comprar ana "$EVL" 4000000000000004; T0=$(date +%s)
prazos() { sql "SELECT outcome, respond_at FROM gateway_charges JOIN tickets ON id = ticket_id WHERE event_id = '$EVL' ORDER BY outcome"; }
prazos > "$AV/prazos"
dc restart app; pronto; situacao "$EVL"; prazos | cmp - "$AV/prazos" && echo 'mesmos prazos'
comprar ana "$EVK" 4000000000000001; dc kill app; situacao "$EVK"
sleep 6; situacao "$EVK"; dc start app; pronto; sleep 2; situacao "$EVK"
inicio() { docker inspect -f '{{.State.StartedAt}} {{.State.Running}}' "$(dc ps -q app)"; }
inicio > "$AV/inicio"; dc restart db; until sql 'SELECT 1' > /dev/null 2>&1; do sleep 0.5; done; sleep 1
inicio | cmp - "$AV/inicio" && echo 'a aplicação não caiu'
comprar bia "$EVL" 4000000000000001; sleep 5; situacao "$EVL"
while [ $(( $(date +%s) - T0 )) -lt 42 ]; do sleep 1; done
situacao "$EVL"; meus ana | grep -E 'Reinício|Queda'
sql "SELECT outcome, status, round(extract(epoch FROM delivered_at - created_at), 1) FROM gateway_charges JOIN tickets ON id = ticket_id WHERE event_id = '$EVL' ORDER BY created_at"
sql "SELECT count(*) FROM tickets JOIN gateway_charges ON id = ticket_id WHERE status = 'pending' AND respond_at < now() - interval '2 seconds'"
```

Esperado, em ordem:

1. Depois do primeiro reinício, `pending|2` e `mesmos prazos`.
2. Em `Queda`, `pending|1` logo após a derrubada e também 6 segundos depois, com o prazo vencido e a aplicação parada. Ao voltar, `confirmed|1`.
3. `a aplicação não caiu`: o processo é o mesmo de antes do reinício do banco.
4. A compra feita em seguida dá `303`. Cinco segundos depois, `confirmed|1 pending|2`.
5. No fim, `confirmed|2 declined|1`. Ana vê `Reinício` uma vez `confirmado` e uma vez `recusado`, e `Queda` `confirmado`.
6. As duas lentas levaram de 30,0 a 40,0 segundos, e a rápida, de 2,0 a 5,0. A última contagem é 0: ninguém ficou pendente para trás.

### F03-C12. Cobrança com erro não bloqueia as outras

Um gatilho temporário no banco faz falhar toda mudança nos ingressos de um evento.

```sh
EVX=$(publicado 'Defeito' 1 '100,00'); EVY=$(publicado 'Saudável' 1 '100,00')
sql 'CREATE FUNCTION defeito() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION $m$defeito proposital$m$; END $$'
sql "CREATE TRIGGER defeito BEFORE UPDATE ON tickets FOR EACH ROW WHEN (OLD.event_id = '$EVX') EXECUTE FUNCTION defeito()"
comprar ana "$EVX" 4000000000000001; sleep 5
comprar ana "$EVY" 4000000000000001; sleep 5
situacao "$EVX"; situacao "$EVY"; st "$WEB/"
dc logs app | grep -c 'defeito proposital'
sql 'DROP TRIGGER defeito ON tickets'; sql 'DROP FUNCTION defeito'; sleep 2; situacao "$EVX"
```

Esperado: com a primeira cobrança vencida e falhando, a segunda compra é confirmada: `pending|1` e depois `confirmed|1`. O produto responde `200`, e o erro está no log (contagem maior que 0). Sem o gatilho, a cobrança que falhava é entregue: `confirmed|1`.

### F03-C13. Preço e lotação vigentes, com compras reais

```sh
EVP=$(publicado 'Preço' 2 '100,00'); GP="$WEB/organizador/eventos/$EVP"
comprar ana "$EVP" 4000000000000001; comprar bia "$EVP" 4000000000000003
editar a "$GP" 'Preço' 1 '999,00'
editar a "$GP" 'Preço' 3 '150,00'; vagas "$EVP"
comprar bia "$EVP" 4000000000000001; vagas "$EVP"
sql "SELECT price_cents FROM tickets WHERE event_id = '$EVP' ORDER BY created_at" | xargs
sql "SELECT capacity, price_cents FROM events WHERE id = '$EVP'"
for i in $(seq 10); do
  e=$(publicado "Disputa $i" 5 '100,00'); rajada ana "$e" 4 4000000000000003 > /dev/null
  ( ( [ $((i % 2)) -eq 0 ] || sleep 0.05; comprar bia "$e" 4000000000000003 > "$AV/d1" ) & editar a "$WEB/organizador/eventos/$e" "Disputa $i" 4 '100,00' > "$AV/d2" & wait )
  echo "$(cut -c1-3 "$AV/d1") $(tail -1 "$AV/d2" | cut -c1-3) $(sql "SELECT capacity, (SELECT count(*) FROM tickets WHERE event_id = events.id AND status IN ('pending', 'confirmed')) FROM events WHERE id = '$e'")"
done
```

Esperado: a redução para 1 dá `409` com `A lotação não pode ficar abaixo das vagas ocupadas (2).` O aumento com preço novo dá `303`, com 1 vaga, e a compra seguinte a ocupa. Os preços pagos são `10000 10000 15000`, e o evento termina em `3|15000`. Em cada uma das dez disputas só um lado vence: `303 409 5|5` (a compra) ou `409 303 4|4` (a redução). Os dois desfechos aparecem, porque nas rodadas ímpares a compra sai um instante depois. As ocupadas nunca passam da lotação.

### F03-C14. O teste da rajada enxerga o defeito

Duas cópias descartáveis, com os gates rodando ao mesmo tempo. A primeira perde a trava. A segunda junta trava e contagem em um só comando.

```sh
for c in 1 2; do git clone -q "$REPO" "$AV/controle$c"; git -C "$AV/controle$c" checkout -q --detach "$HASH"; done
sed -i.bak 's/FOR UPDATE//' "$AV/controle1/src/events/events.ts"
cat > "$AV/controle2/src/purchases/controle.ts" <<'EOF'
import type pg from 'pg'
import * as events from '../events/events.ts'

export * from '../events/events.ts'
const seen = new WeakMap<pg.PoolClient, number>()

export async function lockEvent(tx: pg.PoolClient, eventId: string) {
  const { rows } = await tx.query<{ occupied: number }>(
    `SELECT (SELECT count(*) FROM tickets WHERE tickets.event_id = events.id
       AND tickets.status IN ('pending', 'confirmed')) AS occupied
     FROM events WHERE id = $1 FOR UPDATE`,
    [eventId],
  )
  seen.set(tx, rows[0]?.occupied ?? 0)
  return events.lockEvent(tx, eventId)
}

export async function countOccupiedSeats(tx: pg.PoolClient, _eventId: string): Promise<number> {
  return seen.get(tx) ?? 0
}
EOF
sed -i.bak "s#'\.\./events/events\.ts'#'./controle.ts'#" "$AV/controle2/src/purchases/purchase.ts"
for c in 1 2; do git -C "$AV/controle$c" diff --stat | cat; done
( for c in 1 2; do ( cd "$AV/controle$c"; npm run gates > "$AV/controle$c.log" 2>&1; echo "controle$c gates=$?" ) & done; wait )
for c in 1 2; do echo "controle$c"; grep -E 'error TS|✖ corrida:' "$AV/controle$c.log" | sort -u; done
git -C "$CLONE" status --porcelain
```

Esperado: em cada cópia mudou um arquivo existente, em uma linha. As duas terminam com `gates` diferente de 0, sem `error TS`, e nas duas falha `✖ corrida: 30 compras simultâneas em lotação 5`. O clone avaliado continua limpo. Em F03-C01, sem as mudanças, o mesmo teste passou.

### F03-C15. Códigos únicos, e número do cartão fora do banco e dos logs

```sh
sql "SELECT count(*) > 100, count(*) = count(DISTINCT code), count(DISTINCT event_id) > 20, bool_and(code ~ '^[A-HJKMNP-Y2-9]{8}$') FROM tickets"
dc exec -T db pg_dump -U catraca --inserts catraca </dev/null > "$AV/dump.sql"
dc logs --no-color > "$AV/logs.txt" 2>&1
grep -c 'INSERT INTO public.tickets ' "$AV/dump.sql"; grep -c '/comprar' "$AV/logs.txt"
grep -cE '40000000000000|4000 0000|4000-0000|٤٠٠٠' "$AV/dump.sql" "$AV/logs.txt"
grep -ciE 'card|cartao|cartão' "$AV/dump.sql"
```

Esperado: `t|t|t|t`: mais de 100 ingressos, em mais de 20 eventos, com códigos todos diferentes, de 8 caracteres e sem `Z`, `0`, `O`, `1`, `I` nem `L`. O dump tem os ingressos e o log tem as compras (contagens maiores que 0). As buscas pelo número do cartão dão 0 no dump e 0 nos logs. A última dá 0: não há coluna de cartão.

### F03-C16. Navegador: do cadastro ao ingresso confirmado

Antes, no terminal, crie dois eventos e guarde os ids:

```sh
publicado 'Show do navegador' 2 '100,00'; UV=$(publicado 'Última vaga' 1 '100,00')
```

1. Sem login, abra `/`. Cada evento com vaga traz `Entre para comprar`. `Fila`, de F03-C09, traz `Ingressos esgotados`.
2. Crie uma conta pelo menu, com um e-mail novo. Em `Eventos`, os eventos com vaga passam a mostrar o campo `Número do cartão` e o botão `Comprar ingresso`.
3. Em `Show do navegador`, digite 17 dígitos: `40000000000000001`. O campo aceita todos. Compre: aparece `Cartão inválido`. Volte a `Eventos`: ainda há 2 vagas.
4. Compre com `4000000000000001`. `Meus ingressos` abre na hora, com o evento, `pendente` e o código.
5. Recarregue depois de 5 segundos: `confirmado`, com o mesmo código. Em `Eventos`, resta 1 vaga.

Esperado: todos os passos como descrito. Guarde captura dos passos 1, 3, 4 e 5.

### F03-C17. Navegador: a última vaga some com a página aberta

1. Com a conta de F03-C16, abra `/` e deixe a página parada, com o formulário de `Última vaga` à vista.
2. No terminal, compre essa vaga: `comprar bia "$UV" 4000000000000001`.
3. No navegador, sem recarregar, envie o formulário de `Última vaga` com `4000000000000001`. Aparece `Ingressos esgotados`.
4. Abra `Meus ingressos`: não há ingresso de `Última vaga`. Em `Eventos`, `Última vaga` continua na lista, com `Ingressos esgotados` no lugar do formulário.

Esperado: todos os passos como descrito. Guarde captura dos passos 3 e 4.

### F03-C18. Navegador: isolamento entre contas

1. Na conta de F03-C16, abra `Meus ingressos` e clique em `Sair`. Use o botão voltar do navegador: nenhum ingresso aparece.
2. Abra `/meus-ingressos` direto: vai para a tela de entrada.
3. Entre como `bia@example.com`, senha `bia-1`. `Meus ingressos` mostra os ingressos de Bia e nenhum de `Show do navegador`.
4. Saia e entre como Organizador A. O menu não tem `Meus ingressos`, a vitrine não oferece compra, e abrir `/meus-ingressos` dá `Acesso negado`.

Esperado: todos os passos como descrito. Guarde captura dos passos 1, 3 e 4.

## Limpeza

Não é item de avaliação. Apaga só o ambiente deste contrato.

```sh
cd "$CLONE" && docker compose down -v --remove-orphans --rmi local
```

## Cobertura

| Critério | Itens |
|---|---|
| F03-AC1 | F03-C03, F03-C10 |
| F03-AC2 | F03-C03, F03-C10, F03-C16 |
| F03-AC3 | F03-C07, F03-C10 |
| F03-AC4 | F03-C10 |
| F03-AC5 | F03-C04, F03-C16 |
| F03-AC6 | F03-C07, F03-C16, F03-C17 |
| F03-AC7 | F03-C08, F03-C09, F03-C14 |
| F03-AC8 | F03-C15 |
| F03-AC9 | F03-C02, F03-C03, F03-C05, F03-C18 |
| F03-AC10 | F03-C06 |
| F03-AC11 | F03-C10, F03-C11 |
| F03-AC12 | F03-C11 |
| F03-AC13 | F03-C01, F03-C10 |
| X02 | F03-C02, F03-C03, F03-C16, F03-C18 |
| X04 | F03-C13 |

F03-C12 comprova que uma falha na entrega fica contida. F03-C15 também comprova a regra de não gravar o número do cartão.
