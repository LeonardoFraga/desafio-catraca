# F04. API de parceiros: contrato de avaliação

Avalie um commit exato. Você precisa deste arquivo, do hash e do `AGENTS.md`. Execute os itens na ordem, porque alguns usam o estado deixado pelos anteriores. Um item só passa se todos os resultados esperados aparecerem.

## Pré-requisitos

- Linux ou macOS com Docker em execução, Docker Compose v2.20 ou mais novo, Git, Node.js LTS, `curl` e internet para baixar imagens e pacotes.
- Não rode `npm install`.
- Uma porta livre. O contrato usa a 4394. Se estiver ocupada, troque na preparação, sem usar 5000, 7000, 5432, 5433 nem 5436.
- Não rode outra carga pesada na máquina durante F04-C08 a F04-C11.
- Um navegador, para F04-C12 a F04-C14. De preferência, uma janela anônima ou um perfil sem cookies de `localhost`: o cookie vale para todas as portas, então outra cópia do produto pode ter deixado uma sessão. Se não puder usar um perfil limpo, abra `$WEB/` e, se o menu mostrar `Sair`, clique nele antes de começar. O menu sem sessão mostra `Entrar` e `Criar conta`.

Duas coisas ainda não existem no produto. O check-in vem na F06, e F04-C03 o prepara direto no banco. A compra de evento cancelado pela API é comprovada na F06, em X13, e não é avaliada aqui.

## Preparação

Na raiz do repositório, preenchendo a primeira linha com o hash avaliado. Para usar outra pasta de trabalho, troque `BASE`.

```sh
HASH='...'
BASE="${TMPDIR:-/tmp}"
AV="$(mktemp -d "${BASE%/}/catraca-f04.XXXXXX")"
mkdir "$AV/capturas"
cat > "$AV/env.sh" <<EOF
export HASH="$HASH"
export REPO="$(git rev-parse --path-format=absolute --git-common-dir)"
export AV="$AV"
EOF
cat >> "$AV/env.sh" <<'EOF'
export CLONE="$AV/clone"
export COMPOSE_PROJECT_NAME=catraca-aval-f04
export WEB_PORT=4394
export WEB="http://localhost:$WEB_PORT"
export API="$WEB/api/partner"
unset PARTNER_API_KEY
# guarda NOME VALOR: define a variável neste shell e nos próximos que carregarem este arquivo
guarda() { export "$1=$2"; echo "export $1='$2'" >> "$AV/env.sh"; }
dc() { docker compose -f "$CLONE/compose.yml" "$@"; }
sql() { dc exec -T db psql -U catraca -d catraca -Atc "$1" </dev/null; }
# sem: requisição sem chave. api: com a chave do README. As duas mostram "corpo <- status tipo"
sem() { curl -s --path-as-is -w ' <- %{http_code} %{content_type}\n' "$@"; }
api() { sem -H "X-Api-Key: $KEY" "$@"; }
corpo() { printf '{ "buyerEmail": "%s", "cardNumber": "%s" }' "$1" "$2"; }
# comprar EVENTO CARTAO [EMAIL]: compra pela API
comprar() { api -H 'Content-Type: application/json' -d "$(corpo "${3:-ana@example.com}" "$2")" "$API/events/$1/purchases"; }
# vender EVENTO CARTAO [EMAIL]: compra pela API e mostra só o id do ingresso
vender() { comprar "$@" | sed -n 's/.*"ticketId":"\([^"]*\)".*<- 202 .*/\1/p'; }
# vagas EVENTO: availableSeats na listagem, ou "ausente"
vagas() { curl -s -H "X-Api-Key: $KEY" "$API/events" | node -e 'const e = JSON.parse(require("fs").readFileSync(0, "utf8")).find((e) => e.id === process.argv[1]); console.log(e ? e.availableSeats : "ausente")' "$1"; }
# entrar ARQUIVO CONTA: abre sessão na vitrine com as credenciais do README
entrar() {
  local linha; linha=$(grep "^| $2 |" "$CLONE/README.md")
  curl -s -o /dev/null -w '%{http_code}\n' -c "$AV/$1" --data-urlencode "email=$(echo "$linha" | cut -d'`' -f2)" --data-urlencode "password=$(echo "$linha" | cut -d'`' -f4)" "$WEB/entrar"
}
# editar URL NOME LOTACAO PRECO: envia o formulário do evento como Organizador A
editar() {
  curl -s -o /dev/null -w '%{http_code} %{redirect_url}\n' -b "$AV/a" --data-urlencode "name=$2" --data-urlencode 'startsAt=2035-06-10T21:00' \
    --data-urlencode 'venue=Bar do Zé' --data-urlencode "capacity=$3" --data-urlencode "price=$4" "$1"
}
publicar() { curl -s -o /dev/null -w '%{http_code}\n' -b "$AV/a" -X POST "$WEB/organizador/eventos/$1/publicar"; }
# rascunho NOME LOTACAO PRECO e publicado NOME LOTACAO PRECO: criam um evento e mostram só o id
rascunho() { editar "$WEB/organizador/eventos/novo" "$@" | sed -n 's/^303 .*\/\(evt_[0-9a-f]*\)$/\1/p'; }
publicado() { local id; id=$(rascunho "$@"); publicar "$id" > /dev/null; echo "$id"; }
# comprar_web EVENTO CARTAO: compra na vitrine como Participante; mostra o status e o título da recusa
comprar_web() { curl -s -w '<- %{http_code}\n' -b "$AV/p" -d "cardNumber=$2" "$WEB/eventos/$1/comprar" | sed -n 's/.*<h1>\(.*\)<\/h1>.*/\1/p; s/.*<- \([0-9]*\)$/\1/p' | xargs; }
# vitrine EVENTO: o texto do evento na vitrine, como Participante, ou "ausente"
vitrine() {
  curl -s -b "$AV/p" "$WEB/" | node -e '
    const page = require("fs").readFileSync(0, "utf8")
    const start = page.indexOf("id=\"" + process.argv[1] + "\"")
    if (start < 0) { console.log("ausente"); process.exit() }
    console.log(page.slice(page.indexOf(">", start) + 1, page.indexOf("</li>", start)).replace(/<[^>]+>/g, " ").replace(/[ \n]+/g, " ").trim())' "$1"
}
# situacao EVENTO: contagem de ingressos por status, no banco
situacao() { sql "SELECT status, count(*) FROM tickets WHERE event_id = '$1' GROUP BY status ORDER BY status" | xargs; }
total() { sql "SELECT count(*) FROM tickets"; }
EOF
cat > "$AV/tempos.mjs" <<'EOF'
// compra cada cartão pela API, em um evento próprio, e consulta até a resposta do gateway
const headers = { 'X-Api-Key': process.env.KEY, 'Content-Type': 'application/json' }
const get = async (path) => (await fetch(process.env.API + path, { headers })).json()
const seats = async (id) => (await get('/events')).find((event) => event.id === id).availableSeats
const watching = []
for (const pair of process.argv.slice(2)) {
  const [ending, id] = pair.split('=')
  const before = await seats(id)
  const start = performance.now()
  const body = JSON.stringify({ buyerEmail: 'ana@example.com', cardNumber: `400000000000${ending}` })
  const response = await fetch(`${process.env.API}/events/${id}/purchases`, { method: 'POST', headers, body })
  const answered = Math.round(performance.now() - start)
  const { ticketId, code, status } = await response.json()
  const during = await seats(id)
  watching.push((async () => {
    let ticket = await get(`/tickets/${ticketId}`)
    const first = ticket.status
    while (ticket.status === 'pending' && performance.now() - start < 60000) {
      await new Promise((resolve) => setTimeout(resolve, 100))
      ticket = await get(`/tickets/${ticketId}`)
    }
    const seconds = ((performance.now() - start) / 1000).toFixed(1)
    const same = ticket.code === code && ticket.eventId === id
    console.log(`${ending}: ${response.status} em ${answered} ms, ${status}, ${first}; ${ticket.status} em ${seconds} s; mesmo ingresso: ${same}; vagas ${before}, ${during}, ${await seats(id)}`)
  })())
}
await Promise.all(watching)
EOF
echo "$AV/env.sh"
```

Todo bloco abaixo supõe que esse arquivo foi carregado, com `. <caminho impresso>`. Pode trocar de shell entre os itens: basta carregar de novo.

## Itens

### F04-C01. Ambiente, gates, chave e contas

```sh
git clone -q "$REPO" "$CLONE" && cd "$CLONE" && git checkout -q --detach "$HASH"
git rev-parse HEAD; git status --porcelain --ignored
npm run up; echo "saida=$?"
npm run gates > "$AV/gates.log" 2>&1; echo "gates=$?"
grep -E 'tests [0-9]+|fail [0-9]+|corrida:' "$AV/gates.log"
guarda KEY "$(sed -n 's/.*`X-Api-Key`: `\([^`]*\)`.*/\1/p' README.md)"; echo "chave: $KEY"
entrar a 'Organizador A'; entrar p 'Participante'
```

Esperado: o hash é o avaliado, e o `git status` não imprime nada. `saida=0` e `gates=0`, com `fail 0`. Entre os testes que passam está `corrida: 30 compras simultâneas pela API em lotação 5`. A chave impressa é a do `README.md`. As duas entradas dão `303`.

### F04-C02. As três rotas, nos formatos do PRD

```sh
guarda EV1 "$(publicado 'Jazz no Porão' 2 '100,00')"; echo "$EV1"
curl -s -i -H "X-Api-Key: $KEY" "$API/events"; echo
curl -s -w '\n%{http_code} %{content_type} %{time_total}s\n' -X POST -H "X-Api-Key: $KEY" -H 'Content-Type: application/json' \
  -d '{ "buyerEmail": "ana@example.com", "cardNumber": "4000000000000001" }' "$API/events/$EV1/purchases" | tee "$AV/compra.txt"
guarda TK1 "$(sed -n 's/.*"ticketId":"\([^"]*\)".*/\1/p' "$AV/compra.txt")"
curl -s -w '\n%{http_code} %{content_type}\n' -H "X-Api-Key: $KEY" "$API/tickets/$TK1"
vagas "$EV1"; sleep 5; api "$API/tickets/$TK1"; vagas "$EV1"
```

Esperado, com `Content-Type` `application/json` em todas as respostas (pode trazer `; charset=utf-8`), os campos abaixo e nenhum outro:

1. Listagem: `200`, com um único evento: `[{"id":"<EV1>","name":"Jazz no Porão","startsAt":"2035-06-10T21:00:00-03:00","priceCents":10000,"availableSeats":2}]`. Os dois números não têm aspas.
2. Compra: `202` em menos de 1 segundo, com `{"ticketId":"tkt_...","code":"<8 caracteres>","status":"pending"}`.
3. Consulta: `200`, com `{"ticketId":"<TK1>","code":"<o mesmo da compra>","eventId":"<EV1>","status":"pending","checkedIn":false}`.
4. Resta 1 vaga. Cinco segundos depois, a consulta mostra `confirmed`, com o mesmo código, e ainda há 1 vaga.

### F04-C03. Consulta de ingresso da vitrine, com e sem check-in

```sh
comprar_web "$EV1" 4000000000000001
TKW=$(sql "SELECT id FROM tickets WHERE event_id = '$EV1' AND buyer_id IS NOT NULL"); api "$API/tickets/$TKW"
sql "SELECT code FROM tickets WHERE id = '$TKW'"
sleep 5; api "$API/tickets/$TKW"
sql "UPDATE tickets SET checked_in_at = now() WHERE id = '$TKW'"; api "$API/tickets/$TKW"; api "$API/tickets/$TK1"
sql "UPDATE tickets SET status = 'refunded' WHERE id = '$TKW'"; api "$API/tickets/$TKW"
```

Esperado: a compra na vitrine dá `303`. A consulta dá `200`, com `eventId` igual a `EV1`, o código do banco, `pending` e `"checkedIn":false`. Cinco segundos depois, `confirmed`. Com o check-in preparado no banco, `confirmed` e `"checkedIn":true`, enquanto o outro ingresso do evento continua `false`. Com o estorno, também preparado, `refunded` e `"checkedIn":true`.

### F04-C04. Sem chave ou com chave errada, sempre 401

```sh
antes=$(total)
tentar() {
  for u in "" / /events "/events?x=%ZZ" /nada /%ZZ "/tickets/$TK1" /tickets/tkt_nada /tickets/%ZZ /tickets/%FF /tickets/%00; do sem "$@" "$API$u"; done
  for m in POST PUT PATCH DELETE OPTIONS; do sem "$@" -X $m "$API/events"; done
  for e in "$EV1" evt_nada %ZZ; do
    for d in "$(corpo ana@example.com 4000000000000001)" '{' '{}'; do sem "$@" -H 'Content-Type: application/json' -d "$d" "$API/events/$e/purchases"; done
    sem "$@" -X POST "$API/events/$e/purchases"
  done
}
{ tentar -H 'Accept: */*'
  for k in chave-errada "${KEY}x" "${KEY%?}" "$(echo "$KEY" | tr a-z A-Z)" 'ção'; do tentar -H "X-Api-Key: $k"; done
  tentar -H 'X-Api-Key;'
  tentar -H "Authorization: Bearer $KEY"
  tentar -H "X-Api-Key: $KEY" -H 'X-Api-Key: chave-errada'
} | sort | uniq -c
sem "$API/events?X-Api-Key=$KEY"
node -e 'process.stdout.write(JSON.stringify({ buyerEmail: "ana@example.com", cardNumber: "4000000000000001", x: "y".repeat(3e6) }))' > "$AV/grande.json"
sem -H 'Content-Type: application/json' --data-binary "@$AV/grande.json" "$API/events/$EV1/purchases"
echo "$antes $(total)"
```

Esperado: uma única linha na contagem, com 252 respostas iguais: `{"error":"unauthorized"} <- 401 application/json` (pode trazer `; charset=utf-8`). São 28 requisições em 9 situações da chave: ausente, cinco erradas, vazia, em outro cabeçalho e repetida. A chave no endereço e o corpo de 3 MB dão a mesma resposta. Os totais são iguais.

### F04-C05. Corpo inválido

```sh
guarda EV5 "$(publicado 'Corpo' 5 '100,00')"; antes=$(total); OK=$(corpo ana@example.com 4000000000000001); U="$API/events/$EV5/purchases"
json() { api -H 'Content-Type: application/json' -d "$1" "$U"; }
{ # JSON quebrado, vazio ou que não é objeto
  json '{'; json "$OK}"; json '{"buyerEmail":"ana@example.com","cardNumber":x4929777788886666}'; json ''; json null; json '[]'; json "[$OK]"; json 1; json '"texto"'; json '{}'
  # campo faltando, de tipo errado ou com outro nome
  json '{"buyerEmail":"ana@example.com"}'; json '{"cardNumber":"4000000000000001"}'
  json '{"buyerEmail":"ana@example.com","cardNumber":4000000000000001}'; json '{"buyerEmail":"ana@example.com","cardNumber":null}'; json '{"buyerEmail":"ana@example.com","cardNumber":["4000000000000001"]}'
  json '{"buyerEmail":1,"cardNumber":"4000000000000001"}'; json '{"buyerEmail":["ana@example.com"],"cardNumber":"4000000000000001"}'; json '{"buyeremail":"ana@example.com","cardnumber":"4000000000000001"}'
  # e-mail e cartão mal formados
  for e in '' ana ana@ @example.com ana@example 'ana @example.com' ana@@example.com 'ana@example.com\u0000' "$(printf 'a%.0s' $(seq 250))@example.com"; do json "{\"buyerEmail\":\"$e\",\"cardNumber\":\"4000000000000001\"}"; done
  for c in '' 400000000000001 40000000000000001 '4000 0000 0000 0001' ' 4000000000000001' '4000000000000001\n' 400000000000000a '٤٠٠٠٠٠٠٠٠٠٠٠٠٠٠١'; do json "$(corpo ana@example.com "$c")"; done
  # corpo certo com Content-Type errado ou ausente, sem corpo e corpo grande demais
  api -d "$OK" "$U"; api -H 'Content-Type:' -d "$OK" "$U"; api -H 'Content-Type: text/plain' -d "$OK" "$U"; api -H 'Content-Type: lixo' -d "$OK" "$U"
  api -X POST "$U"; api -X POST -H 'Content-Type: application/json' "$U"; api -H 'Content-Type: application/json' --data-binary "@$AV/grande.json" "$U"
} | sort | uniq -c
echo "$antes $(total)"; vagas "$EV5"
api -H 'Content-Type: application/json; charset=utf-8' -d '{"cardNumber":"4000000000000001","buyerEmail":" Ana@Example.com ","extra":true}' "$U"
sql "SELECT buyer_email, buyer_id IS NULL, price_cents FROM tickets WHERE event_id = '$EV5'"
```

Esperado: uma única linha na contagem, com 42 respostas iguais: `{"error":"invalid_request"} <- 422 application/json` (pode trazer `; charset=utf-8`). Os totais são iguais e as vagas continuam 5. O último envio dá `202`: campo extra é ignorado, e o e-mail segue a mesma regra do cadastro. No banco, `ana@example.com|t|10000`.

### F04-C06. Evento indisponível, esgotado e a ordem dos erros

```sh
antes=$(total)
guarda EVD "$(rascunho 'Rascunho secreto' 5 '100,00')"; LONGO=$(printf 'x%.0s' $(seq 6000))
for e in "$EVD" evt_0000000000000000 "$LONGO" %00 %ZZ %FF a%2Fb "%27%20OR%201=1"; do comprar "$e" 4000000000000001; done | sort | uniq -c
for e in "$EVD" evt_0000000000000000 %00 %ZZ; do comprar "$e" 123; comprar "$e" 4000000000000001 sem-arroba; done | sort | uniq -c
echo "$antes $(total)"
EVL=$(publicado 'Lotado' 1 '100,00'); vender "$EVL" 4000000000000001
comprar "$EVL" 4000000000000001; comprar "$EVL" 123
sem -H 'X-Api-Key: chave-errada' -H 'Content-Type: application/json' -d "$(corpo ana@example.com 4000000000000001)" "$API/events/$EVL/purchases"
situacao "$EVL"; vagas "$EVL"
```

Esperado: 8 respostas `{"error":"event_not_available"} <- 404`; 8 respostas `{"error":"invalid_request"} <- 422`; totais iguais. No evento lotado, a primeira compra mostra o id do ingresso. Depois: `{"error":"sold_out"} <- 409`, `{"error":"invalid_request"} <- 422` e `{"error":"unauthorized"} <- 401`. O evento fica com um só ingresso e 0 vagas, e continua na listagem.

### F04-C07. Ingresso inexistente, endereços estranhos e erro inesperado

```sh
for t in tkt_0000000000000000 "$EV1" "$(printf 'x%.0s' $(seq 12000))" %00 "${TK1}%00" %ZZ %FF %E0%A4%A a%2Fb "%27%20OR%201=1"; do api "$API/tickets/$t"; done | sort | uniq -c
{ for u in "" / /nada /%ZZ /events/x /tickets/a/b; do api "$API$u"; done
  for m in POST PUT PATCH DELETE OPTIONS; do api -X $m "$API/events"; done
  api -X DELETE -H 'Content-Type: application/json' -d '{' "$API/tickets/$TK1"
} | sort | uniq -c
api "$API/events?x=%ZZ" | cut -c1-8
sql 'ALTER TABLE tickets RENAME TO tickets_fora'
api "$API/events"; api "$API/tickets/$TK1"; comprar "$EV1" 4000000000000001
sql 'ALTER TABLE tickets_fora RENAME TO tickets'; api "$API/tickets/$TK1"
dc logs app | grep -c 'tickets.* does not exist'
```

Esperado: 10 respostas `{"error":"ticket_not_found"} <- 404`. Depois, 12 respostas `{"error":"not_found"} <- 404`, todas `application/json`, sem HTML nem redirecionamento. A listagem com o parâmetro malformado responde normalmente e começa com `[{"id":"`. Com a tabela fora do lugar, três respostas `{"error":"internal_error"} <- 500 application/json`, sem nenhum detalhe. Com a tabela de volta, a consulta dá `200`. O erro real está no log (contagem maior que 0).

### F04-C08. Rajada: 30 compras simultâneas pela API em lotação 5, em 10 eventos

```sh
RAJADA=''; CORPO=$(corpo ana@example.com 4000000000000001)
for i in $(seq 10); do
  e=$(publicado "Rajada $i" 5 '100,00'); RAJADA="$RAJADA,'$e'"
  r=$(seq 30 | xargs -P 30 -I{} curl -s -o /dev/null -w '%{http_code}\n' -X POST -H "X-Api-Key: $KEY" -H 'Content-Type: application/json' -d "$CORPO" "$API/events/$e/purchases" | sort | uniq -c | xargs)
  echo "$r | $(situacao "$e") | $(vagas "$e")"
done
sleep 5
sql "SELECT e.name, e.capacity, count(*), count(*) FILTER (WHERE t.status = 'confirmed'), count(DISTINCT t.code) FROM events e JOIN tickets t ON t.event_id = e.id WHERE e.id IN (${RAJADA#,}) GROUP BY e.id ORDER BY e.created_at"
```

Esperado: nos dez eventos, exatamente `5 202 25 409`, sem nenhum outro status, 5 ingressos no banco (pendentes ou já confirmados) e 0 vagas. Na consulta final, dez linhas terminadas em `5|5|5|5`.

### F04-C09. 30 compras simultâneas divididas entre vitrine e API

```sh
CORPO=$(corpo ana@example.com 4000000000000001)
um() {
  if [ $(($2 % 2)) -eq 0 ]; then echo "api $(curl -s -o /dev/null -w '%{http_code}' -X POST -H "X-Api-Key: $KEY" -H 'Content-Type: application/json' -d "$CORPO" "$API/events/$1/purchases")"
  else echo "vitrine $(curl -s -o /dev/null -w '%{http_code}' -b "$AV/p" -d 'cardNumber=4000000000000001' "$WEB/eventos/$1/comprar")"; fi
}
for i in $(seq 10); do
  e=$(publicado "Dividida $i" 5 '100,00')
  ( for n in $(seq 30); do um "$e" "$n" & done; wait ) > "$AV/dividida.txt"
  echo "aceitas $(grep -cE '202|303' "$AV/dividida.txt"), esgotado $(grep -c 409 "$AV/dividida.txt") | $(sort "$AV/dividida.txt" | uniq -c | xargs) | $(sql "SELECT count(*), count(buyer_id) FROM tickets WHERE event_id = '$e'") | $(vagas "$e")"
done
```

Esperado: em cada um dos dez eventos, `aceitas 5, esgotado 25`. Só aparecem `api 202`, `api 409`, `vitrine 303` e `vitrine 409`, com 15 envios de cada canal. No banco, 5 ingressos, dos quais os com conta são os aceitos na vitrine, e 0 vagas.

### F04-C10. Vitrine e API disputam a mesma vaga

```sh
E=$(publicado 'Mesma vaga' 1 '100,00')
T=$(vender "$E" 4000000000000002); vitrine "$E"; comprar_web "$E" 4000000000000001; comprar "$E" 4000000000000001; vagas "$E"
sleep 5; api "$API/tickets/$T"; vagas "$E"; vitrine "$E"
comprar_web "$E" 4000000000000002; vagas "$E"; comprar "$E" 4000000000000001
sleep 5; vagas "$E"; comprar "$E" 4000000000000001; situacao "$E"
```

Esperado, em ordem:

1. Com a vaga presa por uma compra pendente da API: a vitrine mostra `Vagas disponíveis 0 Ingressos esgotados`; o envio direto na vitrine dá `Ingressos esgotados 409`; a API dá `{"error":"sold_out"} <- 409`; 0 vagas.
2. Depois da recusa: `declined`, 1 vaga, e a vitrine volta a mostrar `Comprar ingresso`.
3. A vaga liberada é vendida pela vitrine (`303`). Com ela pendente, 0 vagas e `409` na API.
4. Depois da nova recusa: 1 vaga, e a API vende (`202`). No banco, `declined|2 pending|1`.

### F04-C11. Tempos do gateway e vagas, pela API

Dura cerca de 40 segundos. Os cartões lentos são usados primeiro.

```sh
set --
for f in 0003 0004 0001 0002 1234; do set -- "$@" "$f=$(publicado "Tempo $f" 1 '100,00')"; done
node "$AV/tempos.mjs" "$@"
```

Esperado: as cinco compras dão `202` em menos de 1000 ms, com `pending` na compra e na primeira consulta, e `mesmo ingresso: true`.

| Final | Status final | Segundos | Vagas antes, durante e depois |
|---|---|---|---|
| `0001` | `confirmed` | 2,0 a 5,0 | 1, 0, 0 |
| `0002` | `declined` | 2,0 a 5,0 | 1, 0, 1 |
| `1234` | `declined` | 2,0 a 5,0 | 1, 0, 1 |
| `0003` | `confirmed` | 30,0 a 40,0 | 1, 0, 0 |
| `0004` | `declined` | 30,0 a 40,0 | 1, 0, 1 |

### F04-C12. Navegador: publicado e editado pela interface, visto pela API

Nos itens de navegador, guarde as capturas em `$AV/capturas/`, com o nome do item e do passo, como `C12-3.png`. Elas não entram no repositório: o relatório transcreve o texto visto.

1. Sem sessão, abra `$WEB/entrar` e entre como Organizador A, com as credenciais do `README.md`.
2. Na área do organizador, crie o evento `Feira da API`, com início em 10/06/2035 às 20:30, local `Praça`, lotação 3 e preço 45,50. Não publique. Guarde o id, que está no fim do endereço da página de gestão: `guarda EVN evt_...`.
3. No terminal: `curl -s -H "X-Api-Key: $KEY" "$API/events" | grep -c "$EVN"; comprar "$EVN" 4000000000000001`.
4. No navegador, publique o evento. No terminal, `api "$API/events" | grep -o "{\"id\":\"$EVN\"[^}]*}"; vender "$EVN" 4000000000000001; vagas "$EVN"`.
5. No navegador, mude a lotação para 5 e o preço para 60,00 e salve. No terminal, repita a listagem do passo 4 e faça mais uma compra. Depois: `sql "SELECT price_cents FROM tickets WHERE event_id = '$EVN' ORDER BY created_at" | xargs`.

Esperado: no passo 3, `0` e `{"error":"event_not_available"} <- 404`. No passo 4, o evento aparece com `"startsAt":"2035-06-10T20:30:00-03:00","priceCents":4550,"availableSeats":3`; a compra mostra o id do ingresso, e restam 2 vagas. No passo 5, a consulta seguinte já mostra `"priceCents":6000,"availableSeats":4`, e os preços pagos são `4550 6000`. Guarde captura dos passos 2, 4 e 5.

### F04-C13. Navegador: a compra da API com o e-mail do participante não aparece para ele

1. No terminal: `E=$(publicado 'Só pela API' 3 '100,00'); vender "$E" 4000000000000001 participante@catraca.test; vender "$E" 4000000000000001 PARTICIPANTE@catraca.test; sql "SELECT buyer_email, buyer_id IS NULL FROM tickets WHERE event_id = '$E'"`.
2. No navegador, saia e entre como Participante. Na vitrine, compre um ingresso de `Corpo` com `4000000000000001`.
3. Em `Meus ingressos`, procure os dois eventos.
4. No terminal: `curl -s -b "$AV/p" "$WEB/meus-ingressos" | grep -cE 'Só pela API|Feira da API|Rajada'`.

Esperado: duas compras aceitas, gravadas como `participante@catraca.test|t`. A tela mostra `Corpo` e não mostra `Só pela API`. A última contagem é 0. Guarde captura do passo 3.

### F04-C14. Navegador: a última vaga vendida pela API

Dura cerca de 40 segundos.

1. No terminal: `guarda EVU "$(publicado 'Última pela API' 1 '100,00')"`.
2. Ainda como Participante, abra a vitrine e deixe o formulário de `Última pela API` à vista.
3. No terminal, ocupe a vaga com o cartão lento: `guarda TKU "$(vender "$EVU" 4000000000000004)"; date`. Os passos 4 e 5 precisam terminar em até 30 segundos.
4. No navegador, sem recarregar, envie o formulário com `4000000000000001`.
5. Volte à vitrine e recarregue.
6. Quarenta segundos depois do passo 3: `api "$API/tickets/$TKU"; vagas "$EVU"`. Recarregue a vitrine.

Esperado: no passo 4, `Ingressos esgotados`. No passo 5, o evento continua na lista, com 0 vagas e `Ingressos esgotados` no lugar do formulário. No passo 6, `declined`, 1 vaga, e o formulário de compra está de volta. Guarde captura dos passos 4, 5 e 6.

### F04-C15. Número do cartão fora do banco e dos logs

Inclui as compras do navegador e os envios de JSON quebrado de F04-C05, um deles com o cartão `4929777788886666`. O texto do erro do Node para esses envios cita dígitos do cartão, e é isso que não pode vazar. O `sed` tira do log os tempos de resposta, cujas casas decimais podem parecer um cartão. Rode antes de F04-C16, que apaga os logs.

```sh
api -H 'Content-Type: application/json' -d '{"cardNumber":x4929777788886666}' "$API/events/$EV5/purchases"
api -H 'Content-Type: application/json' -d 'x4929777788886666' "$API/events/$EV5/purchases"
dc exec -T db pg_dump -U catraca --inserts catraca </dev/null > "$AV/dump.sql"
dc logs --no-color 2>&1 | sed 's/"responseTime":[0-9.]*//' > "$AV/logs.txt"
grep -c 'INSERT INTO public.tickets ' "$AV/dump.sql"; grep -c '/purchases' "$AV/logs.txt"
grep -cE '4000000000|49297777|77778888|88886666|٤٠٠٠' "$AV/dump.sql" "$AV/logs.txt"
```

Esperado: os dois envios dão `{"error":"invalid_request"} <- 422`, sem trecho do corpo. O dump tem ingressos e o log tem compras (contagens maiores que 0). As duas contagens de trechos do cartão são 0.

### F04-C16. A chave vale antes e depois de derrubar e subir

```sh
rotas() {
  for k in "$KEY" chave-errada ''; do
    set -- -H "X-Api-Key: $k"; [ -n "$k" ] || set -- -H 'Accept: */*'
    echo "$(sem "$@" "$API/events" | grep -oE '[0-9]{3} application/json') | $(sem "$@" -H 'Content-Type: application/json' -d "$(corpo ana@example.com 4000000000000002)" "$API/events/$EV5/purchases" | grep -oE '[0-9]{3} application/json') | $(sem "$@" "$API/tickets/$TK1")"
  done
}
cd "$CLONE"; vagas "$EV5"; rotas; api "$API/tickets/$TK1" > "$AV/antes.txt"
npm run down; echo "down=$?"; curl -s -o /dev/null "$WEB/"; echo "curl=$?"
npm run up; echo "up=$?"
sed -n 's/.*`X-Api-Key`: `\([^`]*\)`.*/\1/p' README.md; rotas
api "$API/tickets/$TK1" | cmp - "$AV/antes.txt" && echo 'mesmo ingresso'
```

Esperado: há pelo menos 2 vagas. Antes e depois, as mesmas três linhas: com a chave do README, `200`, `202` e `200` com o ingresso; com outra chave e sem chave, `401` nas três rotas, com `{"error":"unauthorized"}` na consulta. `down=0`, `curl=7` (nada responde na porta) e `up=0`. No fim, `mesmo ingresso`.

## Limpeza

Não é item de avaliação. Apaga só o ambiente deste contrato. A pasta `$AV` guarda as evidências; apague-a quando não precisar mais.

```sh
cd "$CLONE" && docker compose down -v --remove-orphans --rmi local
```

## Cobertura

| Critério | Itens |
|---|---|
| F04-AC1 | F04-C02, F04-C06, F04-C12 |
| F04-AC2 | F04-C02, F04-C11 |
| F04-AC3 | F04-C02, F04-C03, F04-C11 |
| F04-AC4 | F04-C04 |
| F04-AC5 | F04-C05 |
| F04-AC6 | F04-C06, F04-C12 |
| F04-AC7 | F04-C06, F04-C10 |
| F04-AC8 | F04-C04, F04-C06 |
| F04-AC9 | F04-C07 |
| F04-AC10 | F04-C08 |
| F04-AC11 | F04-C11, F04-C14 |
| F04-AC12 | F04-C13 |
| X03 | F04-C04, F04-C16 |
| X05 | F04-C12 |
| X08 | F04-C09, F04-C10, F04-C14 |

F04-C07 também comprova que nenhum erro sob `/api/partner` responde HTML ou expõe detalhe interno. F04-C15 comprova a regra de não gravar o número do cartão.
