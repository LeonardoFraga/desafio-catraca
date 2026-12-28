# F06. Check-in e painel: contrato de avaliação

Avalie um commit exato. Você precisa deste arquivo, do hash e do `AGENTS.md`. Execute os itens na ordem, porque alguns usam o estado deixado pelos anteriores. Um item só passa se todos os resultados esperados aparecerem.

## Pré-requisitos

- Linux ou macOS com Docker em execução, Docker Compose v2.20 ou mais novo, Git, Node.js LTS, `curl` e internet para baixar imagens e pacotes.
- Não rode `npm install`.
- Uma porta livre. O contrato usa a 4396. Se estiver ocupada, troque na preparação, sem usar 5000, 7000, 5432, 5433 nem 5436.
- Não rode outra carga pesada na máquina durante F06-C04 a F06-C12, que dependem de tempo.
- Um navegador, para F06-C14 a F06-C16. Ele pode já ter cookies: o cookie de `localhost` vale para todas as portas, então outra cópia do produto pode ter deixado uma sessão. Use um perfil ou janela sem cookies. Se não for possível, abra o produto por `http://127.0.0.1:4396`, que não divide cookies com `localhost`, e clique em `Sair` se o botão aparecer. A sessão está limpa quando o menu mostra `Entrar`.

Todos os ingressos deste contrato vêm de compras reais, na vitrine ou na API. O banco só é lido.

## Preparação

Na raiz do repositório, em `bash` ou `zsh`, preenchendo a primeira linha com o hash avaliado:

```sh
HASH='...'
AV="$(mktemp -d "${TMPDIR:-/tmp}/catraca-aval-f06.XXXXXX")"
mkdir "$AV/capturas"
cat > "$AV/env.sh" <<EOF
export HASH="$HASH"
export REPO="$(git rev-parse --path-format=absolute --git-common-dir)"
export AV="$AV"
export CLONE="$AV/clone"
export COMPOSE_PROJECT_NAME=catraca-aval-f06
export WEB_PORT=4396
EOF
cat >> "$AV/env.sh" <<'EOF'
export WEB="http://localhost:$WEB_PORT"
export API="$WEB/api/partner"
unset PARTNER_API_KEY
# guarda NOME VALOR: define a variável neste shell e nos próximos que carregarem este arquivo
guarda() { export "$1=$2"; echo "export $1='$2'" >> "$AV/env.sh"; }
dc() { docker compose -f "$CLONE/compose.yml" "$@"; }
sql() { dc exec -T db psql -U catraca -d catraca -Atc "$1" </dev/null; }
# ate INICIO SEGUNDOS: espera até completar esse tempo desde INICIO
ate() { while [ $(( $(date +%s) - $1 )) -lt "$2" ]; do sleep 0.5; done; }
gestao() { echo "$WEB/organizador/eventos/$1"; }
# entrar ARQUIVO CONTA: abre sessão com as credenciais do README
entrar() {
  local linha; linha=$(grep "^| $2 |" "$CLONE/README.md")
  curl -s -o /dev/null -w '%{http_code}\n' -c "$AV/$1" --data-urlencode "email=$(echo "$linha" | cut -d'`' -f2)" --data-urlencode "password=$(echo "$linha" | cut -d'`' -f4)" "$WEB/entrar"
}
# editar SESSAO URL NOME LOTACAO PRECO: envia o formulário do evento
editar() {
  curl -s -o /dev/null -w '%{http_code} %{redirect_url}\n' -b "$AV/$1" --data-urlencode "name=$3" --data-urlencode 'startsAt=2035-06-10T21:00' \
    --data-urlencode 'venue=Bar do Zé' --data-urlencode "capacity=$4" --data-urlencode "price=$5" "$2"
}
acao() { curl -s -o /dev/null -w '%{http_code} %{redirect_url}\n' -b "$AV/$1" -X POST "$(gestao "$2")/$3"; }
# rascunho e publicado SESSAO NOME LOTACAO PRECO: criam um evento e mostram só o id
rascunho() { editar "$1" "$WEB/organizador/eventos/novo" "$2" "$3" "$4" | sed -n 's/^303 .*\/\(evt_[0-9a-f]*\)$/\1/p'; }
publicado() { local id; id=$(rascunho "$@"); acao "$1" "$id" publicar > /dev/null; echo "$id"; }
# web SESSAO EVENTO CARTAO: compra na vitrine e mostra o id do ingresso, lido em "Meus ingressos"
web() {
  [ "$(curl -s -o /dev/null -w '%{http_code}' -b "$AV/$1" -d "cardNumber=$3" "$WEB/eventos/$2/comprar")" = 303 ] || { echo recusada; return; }
  curl -s -b "$AV/$1" "$WEB/meus-ingressos" | sed -n 's/.*<tr id="\(tkt_[^"]*\)".*/\1/p' | head -1
}
api() { curl -s -w ' <- %{http_code}\n' -H "X-Api-Key: $KEY" "$@"; }
comprar() { api -H 'Content-Type: application/json' -d "{\"buyerEmail\":\"ana@example.com\",\"cardNumber\":\"$2\"}" "$API/events/$1/purchases"; }
# vender EVENTO CARTAO: compra pela API e mostra o id do ingresso
vender() { comprar "$@" | sed -n 's/.*"ticketId":"\([^"]*\)".*<- 202$/\1/p'; }
consulta() { api "$API/tickets/$1" | sed 's/.*"status"/"status"/'; }
# cod INGRESSO: o código, pela consulta da API
cod() { api "$API/tickets/$1" | sed 's/.*"code":"\([^"]*\)".*/\1/'; }
# checkin SESSAO EVENTO CODIGO: envia o formulário, segue o redirecionamento e mostra "status final | mensagem"
checkin() { curl -s -L -w '\n<- %{http_code}\n' -b "$AV/$1" --data-urlencode "code=$3" "$(gestao "$2")/check-in" | sh "$AV/mensagem.sh"; }
# painel EVENTO: os rótulos e números do painel, como Organizador A
painel() { curl -s -b "$AV/a" "$(gestao "$1")" | sed -nE '/<h2>Painel/,/<\/dl>/ s/.*<dt>(.*)<\/dt><dd>(.*)<\/dd>.*/\1 \2/p' | paste -s -d '|' -; }
# vagas EVENTO: as vagas na gestão, na vitrine e na API
vagas() {
  echo "gestão $(painel "$1" | sed 's/.*Vagas disponíveis \([0-9]*\).*/\1/')," \
    "vitrine $(curl -s "$WEB/" | sed -n "/id=\"$1\"/,/<\/li>/ s/.*Vagas disponíveis<\/dt><dd>\([0-9]*\).*/\1/p")," \
    "API $(curl -s -H "X-Api-Key: $KEY" "$API/events" | node -e 'const e = JSON.parse(require("fs").readFileSync(0, "utf8")).find((e) => e.id === process.argv[1]); console.log(e ? e.availableSeats : "")' "$1")"
}
# foto EVENTO: evento e ingressos no banco
foto() { sql "SELECT * FROM events WHERE id = '$1'"; sql "SELECT * FROM tickets WHERE event_id = '$1' ORDER BY id"; }
EOF
cat > "$AV/mensagem.sh" <<'EOF'
# lê uma página e mostra "status | mensagem"; sem mensagem, mostra o título
awk '
  /<h1>/ { titulo = $0; gsub(/<[^>]*>/, "", titulo) }
  /<p role="(status|alert)">/ { mensagem = $0; gsub(/<[^>]*>/, "", mensagem) }
  /^<- [0-9]+$/ { codigo = $2 }
  END { print codigo " | " (mensagem != "" ? mensagem : "título: " titulo) }'
EOF
: > "$AV/ninguem"
echo "$AV/env.sh"
```

Todo bloco abaixo supõe que esse arquivo foi carregado, com `. <caminho impresso>`. As variáveis criadas em um item são usadas nos seguintes: não troque de shell no meio ou salve-as com `guarda`. As capturas de tela vão para `$AV/capturas`, fora do repositório, com o item e o passo no nome, como `C14-3.png`.

## Itens

### F06-C01. Ambiente e gates

```sh
git clone -q "$REPO" "$CLONE" && cd "$CLONE" && git checkout -q --detach "$HASH"
git rev-parse HEAD; git status --porcelain --ignored
npm run up; echo "saida=$?"
npm run gates > "$AV/gates.log" 2>&1; echo "gates=$?"
grep -E 'tests [0-9]+|fail [0-9]+|F06-|corrida: (o mesmo código|check-in)' "$AV/gates.log"
dc exec -T app env </dev/null | grep -iE 'gateway|node_env'
```

Esperado: o hash é o avaliado, e o `git status` não imprime nada. `saida=0` e `gates=0`, com `fail 0`. Passam, entre outros, estes testes:

- `F06-AC2: o mesmo código de novo dá Ingresso já utilizado`
- `F06-AC4 e X07: código inexistente ou de outro evento não vale`
- `F06-AC9: a receita soma o valor pago em cada compra`
- `corrida: o mesmo código várias vezes ao mesmo tempo, uma só entrada liberada`
- `corrida: check-in e cancelamento, nas duas ordens`

O último comando não imprime nada: o produto de pé está no modo padrão.

### F06-C02. Contas e chave

```sh
entrar a 'Organizador A'; entrar b 'Organizador B'; entrar p 'Participante'
curl -s -o /dev/null -w '%{http_code}\n' -c "$AV/ana" -d 'name=Ana&email=ana@example.com&password=ana-1' "$WEB/cadastro"
guarda KEY "$(sed -n 's/.*`X-Api-Key`: `\([^`]*\)`.*/\1/p' README.md)"; echo "chave: $KEY"
```

Esperado: `303` quatro vezes e a chave do `README.md`.

### F06-C03. Painel e check-in na página de gestão, sem vendas e com receita alta

```sh
ED=$(rascunho a 'Sarau' 5 '100,00'); painel "$ED"; checkin a "$ED" ZZZZZZZZ
acao a "$ED" publicar; painel "$ED"; vagas "$ED"
curl -s -b "$AV/a" "$(gestao "$ED")" > "$AV/gestao.html"
for r in Confirmados Pendentes Check-ins 'Vagas disponíveis' Receita Estornados; do echo "$r $(grep -c "<dt>$r</dt>" "$AV/gestao.html")"; done
sed -n '/<h2>Check-in/,/<\/form>/p' "$AV/gestao.html"; grep -ciE '<script|onclick|onsubmit' "$AV/gestao.html"
EG=$(publicado a 'Camarote' 3 '21.474.836,47'); for i in 1 2 3; do vender "$EG" 4000000000000001; done; sleep 6; painel "$EG"
```

Esperado:

1. No rascunho e depois de publicado, a mesma linha: `Confirmados 0|Pendentes 0|Check-ins 0|Vagas disponíveis 5|Receita R$ 0,00|Estornados 0`.
2. O check-in no rascunho dá `200 | Ingresso inválido para este evento`.
3. As vagas são 5 nos três lugares. Cada rótulo aparece uma única vez na página.
4. O formulário de check-in tem um campo `code` e um botão. A contagem de JavaScript é 0.
5. O último painel mostra `Confirmados 3`, `Vagas disponíveis 0` e `Receita R$ 64.424.509,41`.

### F06-C04. Os números do evento, com vendas da vitrine e da API

Dura cerca de 15 segundos. Rode o bloco inteiro de uma vez: `API4` precisa ainda estar pendente no último check-in.

```sh
E=$(publicado a 'Jazz no Porão' 10 '100,00')
V1=$(web ana "$E" 4000000000000001); checkin a "$E" "$(cod "$V1")"; consulta "$V1"
API4=$(vender "$E" 4000000000000004); T4=$(date +%s)
A2=$(vender "$E" 4000000000000001); VR=$(web ana "$E" 4000000000000002)
painel "$E"; vagas "$E"
sleep 6; painel "$E"; vagas "$E"
editar a "$(gestao "$E")" 'Jazz no Porão' 10 '150,00'; painel "$E"
V3=$(web p "$E" 4000000000000001); sleep 6; painel "$E"
echo '--- check-ins'
checkin a "$E" "$(cod "$V1")"; painel "$E"
checkin a "$E" "$(cod "$V1")"; painel "$E"
consulta "$A2"; checkin a "$E" "$(cod "$A2")"; consulta "$A2"; painel "$E"
checkin a "$E" "$(cod "$VR")"; checkin a "$E" "$(cod "$API4")"; checkin a "$E" ZZZZZZZZ
consulta "$VR"; consulta "$API4"; painel "$E"
sql "SELECT price_cents, status, checked_in_at IS NOT NULL, buyer_id IS NULL FROM tickets WHERE event_id = '$E' ORDER BY created_at"
```

Esperado, em ordem:

1. Logo após a compra na vitrine, `200 | Ingresso não confirmado`, e a consulta mostra `"status":"pending","checkedIn":false`. Se aparecer `confirmed`, a máquina demorou mais que o gateway: repita o bloco.
2. Com as quatro compras pendentes: `Confirmados 0|Pendentes 4|Check-ins 0|Vagas disponíveis 6|Receita R$ 0,00|Estornados 0`, e 6 vagas nos três lugares. Se alguma já tiver sido respondida, repita o bloco.
3. Seis segundos depois: `Confirmados 2|Pendentes 1|Check-ins 0|Vagas disponíveis 7|Receita R$ 200,00|Estornados 0`, e 7 vagas nos três lugares.
4. A edição do preço dá `303`, e o painel não muda.
5. Com a terceira venda, a R$ 150,00: `Confirmados 3|Pendentes 1|Check-ins 0|Vagas disponíveis 6|Receita R$ 350,00|Estornados 0`.
6. `V1` dá `200 | Entrada liberada`. No painel, só `Check-ins` muda, para 1. Repetido, dá `200 | Ingresso já utilizado`, e nada muda.
7. `A2`, vendido pela API, tem `"status":"confirmed","checkedIn":false`. Dá `200 | Entrada liberada`, e a consulta passa a `"status":"confirmed","checkedIn":true`. No painel, só `Check-ins` muda, para 2.
8. O recusado e o pendente dão `200 | Ingresso não confirmado`; `ZZZZZZZZ` dá `200 | Ingresso inválido para este evento`. As consultas mostram `declined` e `pending`, com `"checkedIn":false`.
9. Painel final: `Confirmados 3|Pendentes 1|Check-ins 2|Vagas disponíveis 6|Receita R$ 350,00|Estornados 0`.
10. No banco, na ordem das compras: `10000|confirmed|t|f`, `10000|pending|f|t`, `10000|confirmed|t|t`, `10000|declined|f|f` e `15000|confirmed|f|f`.

### F06-C05. Evento cancelado com ingressos em todas as situações

Dois eventos. `Festival` tem um confirmado, um confirmado que já entrou, um recusado e um pendente. `Curto` tem só um confirmado e um pendente.

```sh
C=$(publicado a 'Festival' 5 '100,00'); X=$(publicado a 'Curto' 5 '100,00')
C1=$(web ana "$C" 4000000000000001); C2=$(vender "$C" 4000000000000001); CR=$(vender "$C" 4000000000000002)
X1=$(web ana "$X" 4000000000000001); sleep 6
CP=$(vender "$C" 4000000000000003); XP=$(vender "$X" 4000000000000004); T5=$(date +%s)
checkin a "$C" "$(cod "$C2")"; painel "$C"; painel "$X"; vagas "$C"
echo '--- cancelar'
acao a "$C" cancelar; acao a "$X" cancelar
curl -s -b "$AV/a" "$(gestao "$C")" | grep -c 'Evento cancelado'
depois() {
  for t in "$C1" "$C2" "$CR" "$CP"; do echo "$(consulta "$t") $(checkin a "$C" "$(cod "$t")")"; done
  for t in "$X1" "$XP"; do echo "$(consulta "$t") $(checkin a "$X" "$(cod "$t")")"; done
  checkin a "$C" ZZZZZZZZ; checkin a "$C" "$(cod "$V3")"; checkin a "$C" "$(cod "$X1")"
  painel "$C"; painel "$X"
  curl -s -H "X-Api-Key: $KEY" "$API/events" | grep -cE "$C|$X"
  comprar "$C" 4000000000000001; comprar "$X" 4000000000000001
}
depois | tee "$AV/depois1.txt"; echo "$(( $(date +%s) - T5 )) s desde as compras"
foto "$C" > "$AV/foto1"; foto "$X" >> "$AV/foto1"
```

Esperado:

1. Antes: `C2` dá `200 | Entrada liberada`. `Festival` mostra `Confirmados 2|Pendentes 1|Check-ins 1|Vagas disponíveis 2|Receita R$ 200,00|Estornados 0`, e `Curto`, `Confirmados 1|Pendentes 1|Check-ins 0|Vagas disponíveis 3|Receita R$ 100,00|Estornados 0`. As vagas do `Festival` são 2 nos três lugares.
2. Os cancelamentos dão `303`. A frase `Evento cancelado` ainda não aparece na gestão (0).
3. Os seis ingressos dão `200 | Evento cancelado`. As consultas, na ordem: `refunded` com `"checkedIn":false`; `refunded` com `"checkedIn":true`; `declined`, `cancelled`, `refunded` e `cancelled`, com `false`.
4. `ZZZZZZZZ` e os dois códigos de outros eventos dão `200 | Ingresso inválido para este evento`.
5. Os painéis: `Confirmados 0|Pendentes 0|Check-ins 0|Vagas disponíveis 0|Receita R$ 0,00|Estornados 2` e o mesmo com `Estornados 1`.
6. Nenhum dos dois está na listagem da API (0). As duas compras dão `{"error":"event_not_available"} <- 404`.
7. O tempo impresso é menor que 25 segundos: tudo isso valeu antes da resposta do gateway aos pendentes, e em menos de 10 segundos do cancelamento.

### F06-C06. Código como a pessoa digita e código que não existe

Usa `V3`, confirmado em F06-C04 e ainda sem entrada.

```sh
K=$(cod "$V3"); m=$(echo "$K" | tr A-Z a-z)
checkin a "$E" "  $(echo "$m" | cut -c1-4) $(echo "$m" | cut -c5-8) "
for c in "$K" "$m" "$(printf '\t%s\n' "$K")" "$(echo "$K" | sed 's/./& /g')"; do checkin a "$E" "$c"; done | sort | uniq -c
bruto() { curl -s -L -w '\n<- %{http_code}\n' -b "$AV/a" "$@" "$(gestao "$E")/check-in" | sh "$AV/mensagem.sh"; }
LONGO=$(printf 'A%.0s' $(seq 50000))
{ for c in '' '   ' ZZZZZZZZ "$(echo "$K" | cut -c1-7)" "${K}A" "$K$K" "$LONGO" "$K'" "' OR 1=1 --" '%' '<b>oi</b>' 'ação' '🎫🎫🎫🎫' "$V3"; do checkin a "$E" "$c"; done
  bruto -d 'code=%00'; bruto -d "code=$K%00"; bruto -d "code=%00$K"; bruto -d 'code=%FF%FE'; bruto -d "code=$K&code=$K"; bruto -d "codigo=$K"; bruto -d ''
} | sort | uniq -c
painel "$E"; dc logs app | grep -c '"statusCode":500'
```

Esperado: o primeiro dá `200 | Entrada liberada`. Os quatro seguintes, `200 | Ingresso já utilizado`. Depois, uma única linha na contagem: `200 | Ingresso inválido para este evento`. O painel mostra `Check-ins 3`, com os demais números como no fim de F06-C04 (`Pendentes` pode já ser 0, com 7 vagas). Não há resposta 500 no log (0).

### F06-C07. Recarregar não repete a entrada

```sh
R=$(publicado a 'Recarregar' 5 '100,00'); R1=$(vender "$R" 4000000000000001); sleep 6
curl -s -o /dev/null -w '%{http_code} %{redirect_url}\n' -b "$AV/a" --data-urlencode "code=$(cod "$R1")" "$(gestao "$R")/check-in" | tee "$AV/redir.txt"
URL=$(cut -d' ' -f2 "$AV/redir.txt"); foto "$R" > "$AV/antes"
for i in 1 2 3; do curl -s -w '\n<- %{http_code}\n' -b "$AV/a" "$URL" | sh "$AV/mensagem.sh"; done
curl -s -b "$AV/a" "$URL" | grep -A1 'role="status"'; painel "$R"
foto "$R" | cmp - "$AV/antes" && echo 'nada mudou'
curl -s -w '\n<- %{http_code}\n' -b "$AV/a" "$(gestao "$R")" | sh "$AV/mensagem.sh"
for q in 'checkin=__proto__' 'checkin=qualquer' 'checkin=entrada-liberada&checkin=invalido' 'checkin=%00' 'codigo=%3Cscript%3E'; do curl -s -w '\n<- %{http_code}\n' -b "$AV/a" "$(gestao "$R")?$q" | sh "$AV/mensagem.sh"; done
curl -s -b "$AV/a" "$(gestao "$R")?checkin=invalido&codigo=%3Cb%3Eoi%3C%2Fb%3E" | grep -c 'oi'
```

Esperado: o envio dá `303` para a própria página de gestão. As três aberturas mostram `200 | Entrada liberada`. A página traz também o código informado, e o painel, `Check-ins 1`. `nada mudou` aparece. A gestão sem os parâmetros não tem mensagem: `200 | título: Recarregar`. O mesmo vale para os cinco endereços alterados. A última contagem é 0: texto que não é um código não aparece na página.

### F06-C08. Quem não é dono não vê o painel nem faz check-in

```sh
I=$(publicado a 'Noite Fechada' 5 '100,00'); I1=$(web ana "$I" 4000000000000001)
B=$(publicado b 'Show do B' 5 '100,00'); B1=$(vender "$B" 4000000000000001); sleep 6
KI=$(cod "$I1"); foto "$I" > "$AV/antes"
for s in b p ana ninguem; do
  for u in "$(gestao "$I")" "$(gestao "$I")?checkin=entrada-liberada&codigo=$KI"; do
    curl -s -o "$AV/pagina.html" -w "$s abrir %{http_code} %{redirect_url} " -b "$AV/$s" "$u"
    grep -cE "Noite Fechada|Confirmados|Receita|R\\$|$KI|Entrada liberada" "$AV/pagina.html"
  done
  curl -s -o "$AV/pagina.html" -w "$s check-in %{http_code} %{redirect_url} " -b "$AV/$s" --data-urlencode "code=$KI" "$(gestao "$I")/check-in"
  grep -cE "Noite Fechada|Confirmados|Receita|R\\$|$KI|Entrada liberada|Ingresso" "$AV/pagina.html"
done
curl -s -o /dev/null -w 'outra origem %{http_code}\n' -b "$AV/a" -H 'Origin: http://malicioso.example' --data-urlencode "code=$KI" "$(gestao "$I")/check-in"
curl -s -o /dev/null -w 'GET %{http_code}\n' -b "$AV/a" "$(gestao "$I")/check-in"
curl -s -o /dev/null -w 'inexistente %{http_code}\n' -b "$AV/b" --data-urlencode "code=$KI" "$(gestao evt_0000000000000000)/check-in"
foto "$I" | cmp - "$AV/antes" && echo 'nada mudou'
echo '--- cada um no seu evento'
checkin a "$I" "$(cod "$B1")"; checkin b "$B" "$KI"; vagas "$I"; painel "$I"
checkin b "$B" "$(cod "$B1")"; checkin a "$I" "$KI"
```

Esperado: Organizador B recebe `404`; Participante e Ana, que comprou o ingresso, `403`; visitante, `303` para `/entrar`. Todas as contagens são 0. Outra origem dá `403`, e GET e evento inexistente, `404`. `nada mudou` aparece. O código do evento de B no de A, e o de A no de B, dão `200 | Ingresso inválido para este evento`. As vagas são 4 nos três lugares, e o painel mostra `Confirmados 1` e `Check-ins 0`. No próprio evento, cada código dá `200 | Entrada liberada`.

### F06-C09. Rajada: 30 compras simultâneas pela API em lotação 5

```sh
L=$(publicado a 'Rajada' 5 '100,00')
seq 30 | xargs -P 30 -I{} curl -s -o /dev/null -w '%{http_code}\n' -X POST -H "X-Api-Key: $KEY" -H 'Content-Type: application/json' -d '{"buyerEmail":"ana@example.com","cardNumber":"4000000000000001"}' "$API/events/$L/purchases" | sort | uniq -c
T=$(date +%s); painel "$L"
until painel "$L" | grep -q 'Confirmados 5|' || [ $(( $(date +%s) - T )) -ge 10 ]; do sleep 0.5; done
echo "$(( $(date +%s) - T )) s"; painel "$L"; vagas "$L"
```

Esperado: 5 respostas `202` e 25 `409`. Em menos de 10 segundos, `Confirmados 5|Pendentes 0|Check-ins 0|Vagas disponíveis 0|Receita R$ 500,00|Estornados 0`, e 0 vagas nos três lugares. Na primeira leitura, confirmados e pendentes já somam 5.

### F06-C10. O mesmo código 20 vezes ao mesmo tempo, em 10 eventos

O começo do bloco também compra os ingressos de F06-C11.

```sh
: > "$AV/mesmo.txt"; : > "$AV/disputa.txt"
for i in $(seq 10); do e=$(publicado a "Mesmo $i" 1 '100,00'); echo "$e $(vender "$e" 4000000000000001)" >> "$AV/mesmo.txt"; done
for i in $(seq 10); do
  e=$(publicado a "Disputa $i" 10 '100,00'); echo "$e" >> "$AV/disputa.txt"
  seq 10 | xargs -P 10 -I{} curl -s -X POST -H "X-Api-Key: $KEY" -H 'Content-Type: application/json' -d '{"buyerEmail":"ana@example.com","cardNumber":"4000000000000001"}' "$API/events/$e/purchases" | grep -oE '"code":"[A-Z0-9]*"' | cut -d'"' -f4 > "$AV/codigos-$e"
done
sleep 6
while read -r e t; do
  k=$(cod "$t")
  seq 20 | xargs -P 20 -I{} sh -c 'curl -s -L -w "\n<- %{http_code}\n" -b "$AV/a" -d "code=$1" "$2/check-in" | sh "$AV/mensagem.sh"' _ "$k" "$(gestao "$e")" | sort | uniq -c | xargs
  painel "$e"
done < "$AV/mesmo.txt"
```

Esperado: nos dez eventos, exatamente `1 200 | Entrada liberada 19 200 | Ingresso já utilizado`, e o painel com `Confirmados 1` e `Check-ins 1`.

### F06-C11. Check-ins e cancelamento ao mesmo tempo, em 10 eventos

Cada evento tem 10 ingressos confirmados. Os 10 check-ins saem juntos, com o cancelamento em uma posição diferente a cada rodada.

```sh
i=0
while read -r e; do
  i=$((i + 1)); n=0
  while read -r k; do n=$((n + 1)); [ "$n" -eq "$i" ] && echo cancelar; echo "$k"; done < "$AV/codigos-$e" |
    xargs -P 11 -I{} sh -c 'if [ "$1" = cancelar ]; then curl -s -o /dev/null -w "cancelar %{http_code}\n" -b "$AV/a" -X POST "$2/cancelar"
      else curl -s -L -w "\n<- %{http_code}\n" -b "$AV/a" -d "code=$1" "$2/check-in" | sh "$AV/mensagem.sh"; fi' _ {} "$(gestao "$e")" | sort | uniq -c | xargs
  echo "  entraram: $(sql "SELECT count(checked_in_at) FROM tickets WHERE event_id = '$e'") | $(painel "$e")"
  while read -r k; do checkin a "$e" "$k"; done < "$AV/codigos-$e" | sort | uniq -c | xargs
done < "$AV/disputa.txt"
```

Esperado, em cada evento: `cancelar 303` uma vez. Os 10 check-ins só dão `Entrada liberada` ou `Evento cancelado`, e o número de liberadas é igual ao de `entraram`. O painel mostra tudo zerado e `Estornados 10`. Repetidos depois do cancelamento, os 10 códigos dão `200 | Evento cancelado`.

Entre os dez eventos há entradas liberadas e recusadas. Se todas tiverem o mesmo resultado, a disputa não ocorreu: repita F06-C10 e F06-C11 antes de julgar.

### F06-C12. Quarenta e cinco segundos depois das compras

Confere F06-C04 e F06-C05 depois da resposta do gateway aos cartões lentos.

```sh
ate "$T4" 45; ate "$T5" 45
painel "$E"; vagas "$E"; consulta "$API4"; checkin a "$E" "$(cod "$API4")"
depois > "$AV/depois2.txt"; cmp "$AV/depois1.txt" "$AV/depois2.txt" && echo 'tudo igual'; cat "$AV/depois2.txt"
{ foto "$C"; foto "$X"; } | cmp - "$AV/foto1" && echo 'nada mudou no banco'
sql "SELECT outcome, status, delivered_at IS NOT NULL FROM tickets JOIN gateway_charges ON ticket_id = id WHERE id IN ('$CP', '$XP') ORDER BY 1"
```

Esperado:

1. O pendente de F06-C04 foi recusado: `Confirmados 3|Pendentes 0|Check-ins 3|Vagas disponíveis 7|Receita R$ 350,00|Estornados 0`, com 7 vagas nos três lugares. A consulta mostra `declined`, e o código, `200 | Ingresso não confirmado`.
2. Nos eventos cancelados, `tudo igual` e `nada mudou no banco`: mensagens, consultas, painéis, listagem e compra são os de F06-C05.
3. A última consulta dá `approved|cancelled|t` e `declined|cancelled|t`: as respostas chegaram e não mudaram nada.

### F06-C13. Os testes enxergam os defeitos

Quatro cópias descartáveis, com os gates rodando ao mesmo tempo. Na primeira, o check-in lê o evento sem travar. Na segunda, não confere se o ingresso já entrou. Na terceira, busca o código sem olhar o evento. Na quarta, a receita usa o preço atual do evento.

```sh
for c in 1 2 3 4; do git clone -q "$REPO" "$AV/controle$c"; git -C "$AV/controle$c" checkout -q --detach "$HASH"; done
cat > "$AV/controle1/src/checkin/controle.ts" <<'EOF'
import type pg from 'pg'
import { type Event, findEventWithSeats } from '../events/events.ts'

export function lockEvent(tx: pg.PoolClient, eventId: string): Promise<Event | null> {
  return findEventWithSeats(tx, eventId)
}
EOF
sed -i.bak "s#'\.\./events/events\.ts'#'./controle.ts'#" "$AV/controle1/src/checkin/checkin.ts"
sed -i.bak "/return 'ja-utilizado'/d" "$AV/controle2/src/checkin/checkin.ts"
sed -i.bak 's/ AND event_id = \$2/ AND $2::text IS NOT NULL/' "$AV/controle3/src/checkin/checkin.ts"
sed -i.bak 's/sum(tickets\.price_cents)/sum(events.price_cents)/' "$AV/controle4/src/panel/panel.ts"
for c in 1 2 3 4; do git -C "$AV/controle$c" diff --stat | cat; done
( for c in 1 2 3 4; do ( cd "$AV/controle$c"; npm run gates > "$AV/controle$c.log" 2>&1; echo "controle$c gates=$?" ) & done; wait )
for c in 1 2 3 4; do echo "controle$c"; grep -E 'error TS|✖ (F06-|corrida: (o mesmo código|check-in))' "$AV/controle$c.log" | sort -u; done
git -C "$CLONE" status --porcelain
```

Esperado: em cada cópia mudou um arquivo existente, em uma linha. As quatro terminam com `gates` diferente de 0, sem `error TS`. Entre as falhas estão:

| Cópia | Teste que falha |
|---|---|
| `controle1` | `corrida: o mesmo código várias vezes ao mesmo tempo, uma só entrada liberada` |
| `controle2` | `F06-AC2: o mesmo código de novo dá Ingresso já utilizado` |
| `controle3` | `F06-AC4 e X07: código inexistente ou de outro evento não vale` |
| `controle4` | `F06-AC9: a receita soma o valor pago em cada compra` |

Outros testes também podem falhar. As cópias terminam sozinhas em poucos minutos; se uma ficar presa por mais de 10, o item falha. O clone avaliado continua limpo. Em F06-C01, sem as mudanças, todos passaram.

### F06-C14. Navegador: a entrada do evento

Antes, no terminal: `N1=$(publicado a 'Festa na portaria' 5 '100,00'); NW=$(web ana "$N1" 4000000000000001); NA=$(vender "$N1" 4000000000000001); NR=$(vender "$N1" 4000000000000002); sleep 6; echo "$(cod "$NW") $(cod "$NA") $(cod "$NR")"; gestao "$N1"`.

1. Entre como Organizador A, com as credenciais do `README.md`. Em `Área do organizador`, abra `Festa na portaria`. A página tem `Check-in`, com um campo e um botão, e `Painel`, com os seis rótulos: 2, 0, 0, 3, `R$ 200,00` e 0.
2. Digite o primeiro código em minúsculas, com um espaço no meio, e envie. `Entrada liberada` aparece logo abaixo do título, visível sem rolar a página, com o código informado. `Check-ins` passa a 1, e os outros números não mudam.
3. Recarregue. O navegador não pede para reenviar o formulário. A mensagem continua `Entrada liberada`, e `Check-ins` continua 1.
4. Envie o mesmo código outra vez: `Ingresso já utilizado`, no mesmo lugar.
5. Envie o segundo código, vendido pela API: `Entrada liberada`, e `Check-ins` 2.
6. Envie o terceiro: `Ingresso não confirmado`. Envie `ZZZZZZZZ`: `Ingresso inválido para este evento`. Envie o campo vazio: a mesma mensagem.
7. Abra `Eventos`: `Festa na portaria` mostra as mesmas 3 vagas do painel.

Esperado: todos os passos como descrito. Guarde captura dos passos 1 a 6.

### F06-C15. Navegador: check-in em evento cancelado

Antes, no terminal: `N2=$(publicado a 'Noite cancelada' 5 '100,00'); N2W=$(web ana "$N2" 4000000000000001); sleep 6; N2P=$(vender "$N2" 4000000000000003); T15=$(date +%s); echo "$(cod "$N2W") $(cod "$N2P")"; gestao "$N2"`.

1. Como Organizador A, abra a gestão de `Noite cancelada` em duas abas. O painel mostra 1, 1, 0, 3, `R$ 100,00` e 0.
2. Na segunda aba, clique em `Cancelar evento`. A página mostra `Cancelado`, o campo de check-in continua disponível, e o painel mostra 0, 0, 0, 0, `R$ 0,00` e 1. A frase `Evento cancelado` não aparece.
3. Na primeira aba, sem recarregar, envie o primeiro código: `Evento cancelado`.
4. Envie o segundo código: `Evento cancelado`. Envie `ZZZZZZZZ`: `Ingresso inválido para este evento`.
5. No terminal, `ate "$T15" 45`. Recarregue a segunda aba: os números são os do passo 2.

Esperado: todos os passos como descrito. Guarde captura dos passos 2 a 5.

### F06-C16. Navegador: a mesma URL para quem não é dono

Use o endereço de gestão de `Festa na portaria`, de F06-C14.

1. Saia e entre como Organizador B. Abra o endereço: `Página não encontrada`.
2. Saia e entre como Participante. Abra o endereço: `Acesso negado`.
3. Saia. Abra o endereço: a página de entrada.

Esperado: em nenhum passo aparecem o nome do evento, os números do painel ou o campo de check-in. Guarde captura dos três.

## Limpeza

Não é item de avaliação. Apaga só o ambiente deste contrato. Copie as capturas citadas no relatório antes de remover `$AV`.

```sh
cd "$CLONE" && docker compose down -v --remove-orphans --rmi local
```

## Cobertura

| Critério | Itens |
|---|---|
| F06-AC1 | F06-C04, F06-C06, F06-C14 |
| F06-AC2 | F06-C04, F06-C06, F06-C14 |
| F06-AC3 | F06-C04, F06-C12, F06-C14 |
| F06-AC4 | F06-C04, F06-C06, F06-C08, F06-C14 |
| F06-AC5 | F06-C05, F06-C12, F06-C15 |
| F06-AC6 | F06-C01, F06-C10, F06-C13 |
| F06-AC7 | F06-C03, F06-C04, F06-C14 |
| F06-AC8 | F06-C04, F06-C14 |
| F06-AC9 | F06-C04, F06-C13 |
| F06-AC10 | F06-C05, F06-C12, F06-C15 |
| F06-AC11 | F06-C08, F06-C16 |
| F06-AC12 | F06-C01, F06-C05, F06-C11, F06-C15 |
| X07 | F06-C03, F06-C04, F06-C08, F06-C16 |
| X10 | F06-C04 |
| X11 | F06-C04, F06-C09 |
| X12 | F06-C05, F06-C12, F06-C15 |
| X13 | F06-C05, F06-C12 |

F06-C07 comprova que recarregar a página não repete o check-in nem troca a mensagem.
