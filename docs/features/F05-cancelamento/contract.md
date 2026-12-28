# F05. Cancelamento: contrato de avaliação

Avalie um commit exato. Você precisa deste arquivo, do hash e do `AGENTS.md`. Execute os itens na ordem, porque alguns usam o estado deixado pelos anteriores. Um item só passa se todos os resultados esperados aparecerem.

## Pré-requisitos

- Linux ou macOS com Docker em execução, Docker Compose v2.20 ou mais novo, Git, Node.js LTS, `curl` e internet para baixar imagens e pacotes.
- Não rode `npm install`.
- Um navegador, para F05-C11 a F05-C13. Ele pode já ter cookies de `localhost`, porque outra cópia do produto em outra porta usa o mesmo cookie. Use um perfil ou janela sem cookies. Se não for possível, comece cada item clicando em `Sair`, se o botão aparecer no menu; a sessão está limpa quando o menu mostra `Entrar`. Se outra cópia estiver em uso no mesmo perfil, abra esta por `http://127.0.0.1:4395`, que não divide cookies com `localhost`.
- Uma porta livre. O contrato usa a 4395. Se estiver ocupada, troque na preparação, sem usar 5000, 7000, 5432, 5433 nem 5436.
- Não rode outra carga pesada na máquina durante F05-C06 a F05-C09, que dependem de tempo.

A API de parceiros, o check-in e o painel não fazem parte desta feature. Se já existirem no commit, não os avalie aqui.

## Preparação

Na raiz do repositório, em `bash` ou `zsh`, preenchendo a primeira linha com o hash avaliado:

```sh
HASH='...'
AV="$(mktemp -d "${TMPDIR:-/tmp}/catraca-aval-f05.XXXXXX")"
mkdir "$AV/capturas"
cat > "$AV/env.sh" <<EOF
export HASH="$HASH"
export REPO="$(git rev-parse --path-format=absolute --git-common-dir)"
export AV="$AV"
export CLONE="$AV/clone"
export COMPOSE_PROJECT_NAME=catraca-aval-f05
export WEB_PORT=4395
EOF
cat >> "$AV/env.sh" <<'EOF'
export WEB="http://localhost:$WEB_PORT"
st() { curl -s -o /dev/null -w '%{http_code} %{redirect_url}\n' "$@"; }
dc() { docker compose -f "$CLONE/compose.yml" "$@"; }
sql() { dc exec -T db psql -U catraca -d catraca -Atc "$1" </dev/null; }
pronto() { until curl -sf -o /dev/null "$WEB/health"; do sleep 0.2; done; }
# ate INICIO SEGUNDOS: espera até completar esse tempo desde INICIO
ate() { while [ $(( $(date +%s) - $1 )) -lt "$2" ]; do sleep 0.5; done; }
gestao() { echo "$WEB/organizador/eventos/$1"; }
# resposta ARQUIVO: título, alerta e situação da página recebida
resposta() {
  sed -n -e 's/.*<h1>\(.*\)<\/h1>.*/  título: \1/p' -e 's/.*<p role="alert">\(.*\)<\/p>.*/  alerta: \1/p' \
    -e 's/.*<dt>Situação<\/dt><dd>\(.*\)<\/dd>.*/  situação: \1/p' "$1"
}
# enviar SESSAO URL [opções do curl]: POST; mostra o status com o destino e, se vier página, o resumo dela
enviar() {
  local s="$1" u="$2"; shift 2
  : > "$AV/pagina.html"
  curl -s -X POST -o "$AV/pagina.html" -w '%{http_code} %{redirect_url}\n' -b "$AV/$s" "$@" "$u"
  resposta "$AV/pagina.html"
}
cancelar() { enviar "$1" "$(gestao "$2")/cancelar"; }
publicar() { enviar "$1" "$(gestao "$2")/publicar"; }
comprar() { enviar "$1" "$WEB/eventos/$2/comprar" --data-urlencode "cardNumber=$3"; }
# editar SESSAO URL NOME LOTACAO PRECO
editar() {
  enviar "$1" "$2" --data-urlencode "name=$3" --data-urlencode 'startsAt=2035-06-10T21:00' \
    --data-urlencode 'venue=Bar do Zé' --data-urlencode "capacity=$4" --data-urlencode "price=$5"
}
# rascunho NOME LOTACAO e publicado NOME LOTACAO: criam um evento do Organizador A, a R$ 100,00, e mostram só o id
rascunho() { editar a "$WEB/organizador/eventos/novo" "$1" "$2" '100,00' | sed -n 's/^303 .*\/\(evt_[0-9a-f]*\)$/\1/p'; }
publicado() { local id; id=$(rascunho "$@"); publicar a "$id" > /dev/null; echo "$id"; }
# acoes EVENTO: o que a página de gestão oferece ao Organizador A, com a situação e as vagas
acoes() {
  curl -s -b "$AV/a" "$(gestao "$1")" > "$AV/gestao.html"
  sed -n -e 's/.*<dt>Situação<\/dt><dd>\(.*\)<\/dd>.*/\1/p' -e 's/.*<dt>\(Vagas disponíveis\)<\/dt><dd>\(.*\)<\/dd>.*/\1 \2/p' "$AV/gestao.html"
  grep -oE '<button>[^<]*' "$AV/gestao.html" | sed 's/<button>/botão /' | grep -v Sair
}
# meus SESSAO: uma linha "evento | status" por ingresso da tela
meus() { curl -s -b "$AV/$1" "$WEB/meus-ingressos" | sed -n 's/.*<tr id="tkt_[^"]*"><td>\(.*\)<\/td><td>\(.*\)<\/td><td>.*/\1 | \2/p'; }
# vitrine EVENTO: quantas vezes o evento aparece na vitrine
vitrine() { curl -s "$WEB/" | grep -c "id=\"$1\""; }
# situacao EVENTO: contagem de ingressos por status, no banco
situacao() { sql "SELECT status, count(*) FROM tickets WHERE event_id = '$1' GROUP BY status ORDER BY status" | xargs; }
evento() { sql "SELECT name, venue, starts_at, capacity, price_cents, status FROM events WHERE id = '$1'"; }
# respostas EVENTO: por ingresso, na ordem da compra: resposta do gateway, status e segundos até a entrega dela
respostas() { sql "SELECT outcome, status, round(extract(epoch FROM delivered_at - created_at), 1) FROM tickets JOIN gateway_charges ON ticket_id = id WHERE event_id = '$1' ORDER BY created_at"; }
EOF
: > "$AV/ninguem"
echo "$AV/env.sh"
```

Todo bloco abaixo supõe que esse arquivo foi carregado no mesmo shell, com `. <caminho impresso>/env.sh`. As variáveis criadas em um item são usadas nos seguintes; não troque de shell no meio. As capturas de tela vão para `$AV/capturas`, fora do repositório, com o ID do item no nome.

## Itens

### F05-C01. Ambiente e gates

```sh
git clone -q "$REPO" "$CLONE" && cd "$CLONE" && git checkout -q --detach "$HASH"
git rev-parse HEAD; git status --porcelain --ignored
npm run up; echo "saida=$?"
npm run gates > "$AV/gates.log" 2>&1; echo "gates=$?"
grep -E 'tests [0-9]+|fail [0-9]+|corrida: .*cancelamento' "$AV/gates.log"
dc exec -T app env </dev/null | grep -iE 'gateway|node_env'
```

Esperado: o hash é o avaliado, e o `git status` não imprime nada. `saida=0` e `gates=0`, com `fail 0`. Passam, entre outros, estes cinco testes:

- `corrida: compra e cancelamento, nas duas ordens`
- `corrida: resposta do gateway e cancelamento, nas duas ordens`
- `corrida: edição e cancelamento, nas duas ordens`
- `corrida: dois cancelamentos, só o primeiro vale`
- `corrida: compras e cancelamento simultâneos em 10 eventos`

O último comando não imprime nada: o produto de pé está no modo padrão.

### F05-C02. Contas

Com os e-mails e senhas do `README.md` do clone, para Organizador A, Organizador B e Participante:

```sh
st -c "$AV/a" --data-urlencode 'email=...' --data-urlencode 'password=...' "$WEB/entrar"
st -c "$AV/b" --data-urlencode 'email=...' --data-urlencode 'password=...' "$WEB/entrar"
st -c "$AV/p" --data-urlencode 'email=...' --data-urlencode 'password=...' "$WEB/entrar"
```

```sh
st -c "$AV/ana" -d 'name=Ana&email=ana@example.com&password=ana-1' "$WEB/cadastro"
```

Esperado: `303` nos quatro envios.

### F05-C03. Só evento publicado pode ser cancelado

```sh
EVD=$(rascunho 'Sarau' 5); acoes "$EVD"
cancelar a "$EVD"; evento "$EVD"
publicar a "$EVD"; acoes "$EVD"
sed -n '/<h2>Cancelar evento/,/<\/form>/p' "$AV/gestao.html"
grep -ciE '<script|onclick|onsubmit' "$AV/gestao.html"
```

Esperado:

1. O rascunho oferece `Publicar evento` e `Salvar alterações`, sem `Cancelar evento`.
2. O envio direto dá `409`, com o alerta `Só um evento publicado pode ser cancelado.` e situação `Rascunho`. No banco, o evento continua `draft`.
3. A publicação dá `303`. A página passa a oferecer `Cancelar evento` e `Salvar alterações`.
4. O bloco impresso traz, no mesmo formulário e antes do botão, `Esta ação não pode ser desfeita.` e o efeito sobre os ingressos. A última contagem é 0: não há JavaScript.

### F05-C04. Quem não pode cancelar

```sh
EV1=$(publicado 'Jazz no Porão' 10); comprar ana "$EV1" 4000000000000001; sleep 5
antes="$(evento "$EV1") $(situacao "$EV1")"
for s in b ana p ninguem; do echo "$s"; cancelar $s "$EV1"; grep -c 'Jazz no Porão' "$AV/pagina.html"; done
enviar a "$(gestao "$EV1")/cancelar" -H 'Origin: http://malicioso.example'
st -b "$AV/a" "$(gestao "$EV1")/cancelar"
cancelar a evt_0000000000000000; cancelar a '%00'
depois="$(evento "$EV1") $(situacao "$EV1")"; echo "$antes"; echo "$depois"; vitrine "$EV1"
```

Esperado: Organizador B recebe `404`, igual ao evento inexistente; Ana e Participante, `403`; visitante, `303` para `/entrar`. Nenhuma dessas quatro respostas traz o nome do evento (0). O envio com outra origem dá `403`. Abrir o endereço por GET dá `404`. O id com byte nulo dá `400`. As duas últimas linhas do evento são iguais, com `published` e `confirmed|1`, e a vitrine ainda o mostra (1).

### F05-C05. Cancelar com ingressos em todas as situações

Dois confirmados, um deles com check-in preparado direto no banco, um recusado e dois pendentes. Um segundo evento, vizinho, não pode mudar.

```sh
EVZ=$(publicado 'Vizinho' 5); comprar ana "$EVZ" 4000000000000001
for c in 0001 0002; do comprar ana "$EV1" "400000000000$c"; done; sleep 6
sql "UPDATE tickets SET checked_in_at = now() WHERE id = (SELECT id FROM tickets WHERE event_id = '$EV1' AND status = 'confirmed' ORDER BY created_at LIMIT 1)"
for c in 0003 0004; do comprar ana "$EV1" "400000000000$c"; done
fotografia() { sql "SELECT t.id, t.code, t.buyer_id, t.price_cents, t.checked_in_at, g.outcome, g.respond_at, g.delivered_at FROM tickets t JOIN gateway_charges g ON g.ticket_id = t.id WHERE event_id = '$EV1' ORDER BY t.id"; }
situacao "$EV1"; meus ana; fotografia > "$AV/antes"
curl -s -o /dev/null -w '%{http_code} %{redirect_url} %{time_total}s\n' -b "$AV/a" -X POST "$(gestao "$EV1")/cancelar"
situacao "$EV1"; meus ana; fotografia | cmp - "$AV/antes" && echo 'só o status mudou'
sql "SELECT count(*) FROM tickets WHERE event_id = '$EV1' AND status = 'refunded' AND checked_in_at IS NOT NULL"
acoes "$EV1"; grep -c 'Evento cancelado' "$AV/gestao.html"; vitrine "$EV1"
comprar ana "$EV1" 4000000000000001; situacao "$EV1"
situacao "$EVZ"; evento "$EVZ"; vitrine "$EVZ"
```

Esperado:

1. Antes: `confirmed|2 declined|1 pending|2`. Ana vê `pendente` duas vezes, `recusado` uma e `confirmado` duas em `Jazz no Porão`.
2. O cancelamento dá `303` para a página de gestão em menos de 1 segundo.
3. Logo depois: `cancelled|2 declined|1 refunded|2`. Ana vê `cancelado` duas vezes, `recusado` uma e `estornado` duas, com `Vizinho | confirmado` igual.
4. `só o status mudou`: código, comprador, preço, check-in e cobranças são os mesmos. A contagem do estornado com check-in é 1.
5. A gestão mostra `Cancelado` e `Vagas disponíveis 0`, sem nenhum botão. A frase exata `Evento cancelado` não aparece nela (0). A vitrine não mostra mais o evento (0).
6. A compra de quem já tinha a página aberta dá `404` com `Evento indisponível`, e a contagem não muda.
7. O vizinho segue `confirmed|1`, `published` e na vitrine (1).

### F05-C06. A resposta do gateway chega depois do cancelamento, com e sem reinício

Tempos reais do modo padrão. Dura cerca de 80 segundos. Os dois casos correm juntos: `X09` não passa por reinício; `X09 reinício` tem a aplicação reiniciada entre o cancelamento e a resposta, depois que o primeiro caso já terminou.

```sh
XA=$(publicado 'X09' 3); XB=$(publicado 'X09 reinício' 3)
comprar p "$XA" 4000000000000001; sleep 6
comprar p "$XA" 4000000000000003; comprar p "$XA" 4000000000000004; TA=$(date +%s)
situacao "$XA"; cancelar a "$XA"; situacao "$XA"; respostas "$XA"
ate $TA 19; comprar p "$XB" 4000000000000001; ate $TA 25
comprar p "$XB" 4000000000000003; comprar p "$XB" 4000000000000004; TB=$(date +%s)
situacao "$XB"; cancelar a "$XB"; situacao "$XB"
ate $TA 46; situacao "$XA"; respostas "$XA"
dc restart app; pronto; situacao "$XB"; respostas "$XB"
VOLTA=$(docker inspect -f '{{.State.StartedAt}}' "$(dc ps -q app)")
ate $TB 46; situacao "$XB"; respostas "$XB"
sql "SELECT count(*) FROM tickets JOIN gateway_charges ON ticket_id = id WHERE event_id = '$XB' AND delivered_at > '$VOLTA'"
meus p; acoes "$XA"; acoes "$XB"
```

Esperado, em cada um dos dois eventos:

1. Antes de cancelar: `confirmed|1 pending|2`.
2. O cancelamento dá `303`. Logo depois, portanto em menos de 10 segundos: `cancelled|2 refunded|1`.
3. Antes da resposta, `respostas` mostra a confirmada com `approved|refunded` e tempo de 2,0 a 5,0, e as outras duas com `cancelled` e sem tempo. Em `XB`, isso ainda vale logo após o reinício.
4. Passados 45 segundos das compras, `cancelled|2 refunded|1` outra vez, e `respostas` traz três linhas com tempo: `approved|refunded`, `approved|cancelled` e `declined|cancelled`. As duas últimas têm de 30,0 a 40,0 segundos: a resposta chegou e não mudou nada.

A contagem de `XB` é 2: as duas respostas foram entregues pelo processo que voltou do reinício. O participante vê, em cada evento, `cancelado` duas vezes e `estornado` uma. As duas gestões mostram `Cancelado` e `Vagas disponíveis 0`, sem botões.

### F05-C07. Evento cancelado não aceita editar, publicar nem cancelar

Envio direto, como faria alguém com a página antiga aberta. Usa o evento cancelado em F05-C05.

```sh
antes="$(evento "$EV1") $(situacao "$EV1")"
editar a "$(gestao "$EV1")" 'Voltou' 50 '1,00'; grep -c 'Voltou' "$AV/pagina.html"
publicar a "$EV1"
cancelar a "$EV1"
depois="$(evento "$EV1") $(situacao "$EV1")"; echo "$antes"; echo "$depois"
acoes "$EV1"; vitrine "$EV1"
curl -s -b "$AV/a" "$WEB/organizador" | grep -A2 "$EV1" | grep -c 'Cancelado'
```

Esperado: três respostas `409`, todas com situação `Cancelado` e com estes alertas, na ordem:

- `Este evento foi cancelado e não pode mais ser editado.` O nome enviado não volta na página (0).
- `Este evento foi cancelado e não pode ser publicado.`
- `Este evento já foi cancelado.`

As duas linhas do banco são iguais, com `Jazz no Porão`, lotação 10, preço 10000 e `cancelled`. A gestão segue sem botões, o evento não volta à vitrine (0), e a lista do organizador o mostra como `Cancelado` (1).

### F05-C08. Compras e cancelamento ao mesmo tempo, em 10 eventos

Cada evento recebe 30 compras simultâneas, com o cancelamento no meio delas, em uma posição diferente a cada rodada.

```sh
CORRIDA=''
for i in $(seq 10); do
  e=$(publicado "Corrida $i" 100); CORRIDA="$CORRIDA,'$e'"; k=$((i * 3 - 2))
  for n in $(seq 30); do
    [ "$n" -eq "$k" ] && echo "cancelar $(gestao "$e")/cancelar a"
    echo "comprar $WEB/eventos/$e/comprar ana"
  done | xargs -P 31 -n 3 sh -c 'curl -s -o /dev/null -w "$0 %{http_code}\n" -b "$AV/$2" -d cardNumber=4000000000000001 "$1"' | sort | uniq -c | xargs > "$AV/corrida.txt"
  echo "$(cat "$AV/corrida.txt") | $(situacao "$e")"
done
sleep 6
sql "SELECT e.status, t.status, count(*), count(g.delivered_at) FROM events e JOIN tickets t ON t.event_id = e.id JOIN gateway_charges g ON g.ticket_id = t.id WHERE e.id IN (${CORRIDA#,}) GROUP BY 1, 2"
```

Esperado: em cada evento, `1 cancelar 303`, e as compras com `303` e `404` somam 30, sem nenhum outro status. O número de compras `303` é igual ao de ingressos `cancelled`, e não aparece `pending` nem `confirmed`. Entre os dez eventos há compras aceitas e compras recusadas. A consulta final dá uma única linha, `cancelled|cancelled|N|N`, com N igual ao total de aceitas: todas as respostas chegaram depois e nenhuma mudou o ingresso.

Se todas as compras de todos os eventos tiverem o mesmo resultado, a disputa não ocorreu: repita o bloco antes de julgar.

### F05-C09. Cancelamento no meio das respostas do gateway

Em três eventos, 40 compras simultâneas, metade aprovada e metade recusada, com resposta entre 2 e 5 segundos. O cancelamento chega 3 segundos depois, no meio delas.

```sh
for i in 1 2 3; do
  e=$(publicado "Meio $i" 100)
  for n in $(seq 20); do echo 4000000000000001; echo 4000000000000002; done |
    xargs -P 40 -I{} curl -s -o /dev/null -b "$AV/ana" -d 'cardNumber={}' "$WEB/eventos/$e/comprar"
  sleep 3; cancelar a "$e"; situacao "$e"; sleep 4; situacao "$e"
  sql "SELECT outcome, status, count(*), count(delivered_at) FROM tickets JOIN gateway_charges ON ticket_id = id WHERE event_id = '$e' GROUP BY 1, 2 ORDER BY 1, 2"
  sql "SELECT max(delivered_at) FILTER (WHERE status <> 'cancelled') < min(delivered_at) FILTER (WHERE status = 'cancelled') FROM tickets JOIN gateway_charges ON ticket_id = id WHERE event_id = '$e'"
done
```

Esperado, em cada evento: o cancelamento dá `303`. As duas contagens são iguais e só têm `cancelled`, `declined` e `refunded`, somando 40. Na consulta por resposta, com todas entregues, só existem as combinações `approved|cancelled`, `approved|refunded`, `declined|cancelled` e `declined|declined`. A última consulta dá `t`: toda resposta que mudou o ingresso veio antes de todas as que encontraram o ingresso já cancelado.

Se um evento não tiver respostas dos dois lados do cancelamento, a última consulta sai vazia: repita o bloco antes de julgar.

### F05-C10. Os testes enxergam os defeitos

Três cópias descartáveis, com os gates rodando ao mesmo tempo. Na primeira, a entrega do gateway deixa de exigir ingresso pendente. Na segunda, o cancelamento lê o evento sem travar. Na terceira, a compra lê o evento sem travar.

```sh
for c in 1 2 3; do git clone -q "$REPO" "$AV/controle$c"; git -C "$AV/controle$c" checkout -q --detach "$HASH"; done
sed -i.bak "s/ AND status = 'pending'//" "$AV/controle1/src/gateway/charges.ts"
for d in controle2/src/cancellation controle3/src/purchases; do cat > "$AV/$d/controle.ts" <<'EOF'
import type pg from 'pg'
import { type Event, findEventWithSeats } from '../events/events.ts'

export * from '../events/events.ts'

export function lockEvent(tx: pg.PoolClient, eventId: string): Promise<Event | null> {
  return findEventWithSeats(tx, eventId)
}
EOF
done
sed -i.bak "s#'\.\./events/events\.ts'#'./controle.ts'#" "$AV/controle2/src/cancellation/cancel.ts" "$AV/controle3/src/purchases/purchase.ts"
for c in 1 2 3; do git -C "$AV/controle$c" diff --stat | cat; done
( for c in 1 2 3; do ( cd "$AV/controle$c"; npm run gates > "$AV/controle$c.log" 2>&1; echo "controle$c gates=$?" ) & done; wait )
for c in 1 2 3; do echo "controle$c"; grep -E 'error TS|✖ corrida: .*cancelamento' "$AV/controle$c.log" | sort -u; done
git -C "$CLONE" status --porcelain
```

Esperado: em cada cópia mudou um arquivo existente, em uma linha. As três terminam com `gates` diferente de 0, sem `error TS`. Entre as falhas estão:

| Cópia | Teste que falha |
|---|---|
| `controle1` | `corrida: resposta do gateway e cancelamento, nas duas ordens` |
| `controle2` | `corrida: dois cancelamentos, só o primeiro vale` |
| `controle3` | `corrida: compra e cancelamento, nas duas ordens` |

Outros testes também podem falhar. As três cópias terminam sozinhas em poucos minutos; se uma ficar presa por mais de 10, o item falha. O clone avaliado continua limpo. Em F05-C01, sem as mudanças, todos passaram.

### F05-C11. Navegador: cancelar pela página de gestão

Antes, no terminal: `N1=$(publicado 'Festival do navegador' 3); comprar ana "$N1" 4000000000000001; gestao "$N1"`.

1. Entre como Organizador A. Em `Área do organizador`, abra `Festival do navegador`. O endereço é o impresso no terminal.
2. A página mostra `Publicado`. O aviso `Esta ação não pode ser desfeita.` está junto do botão `Cancelar evento`, visível sem clicar em nada.
3. Clique em `Cancelar evento`. Nenhuma janela de confirmação aparece. A mesma página volta com `Cancelado` e `Vagas disponíveis` 0, sem formulário de edição e sem os botões de publicar, salvar e cancelar.
4. Recarregue: nada muda. Em `Eventos`, `Festival do navegador` não está mais na vitrine.

Esperado: todos os passos como descrito. Guarde captura dos passos 2, 3 e 4.

### F05-C12. Navegador: páginas antigas do organizador

Antes, no terminal: `N2=$(rascunho 'Página antiga' 3); N3=$(publicado 'Clique duplo' 3); gestao "$N2"; gestao "$N3"`.

1. Como Organizador A, abra a gestão de `Página antiga` em três abas. As três mostram `Publicar evento` e o formulário de edição.
2. Na segunda aba, clique em `Publicar evento` e depois em `Cancelar evento`. Ela mostra `Cancelado`.
3. Na primeira aba, sem recarregar, clique em `Publicar evento`: aparece `Este evento foi cancelado e não pode ser publicado.`, com `Cancelado`.
4. Na terceira aba, sem recarregar, mude o nome para `Voltou` e clique em `Salvar alterações`: aparece `Este evento foi cancelado e não pode mais ser editado.`, com o nome original e sem formulário.
5. Abra a gestão de `Clique duplo` e dê um clique duplo em `Cancelar evento`. A página termina com `Cancelado`, com ou sem o aviso `Este evento já foi cancelado.`
6. No terminal, `evento "$N2"; evento "$N3"`: os dois com o nome original e `cancelled`.

Esperado: todos os passos como descrito. Guarde captura dos passos 3, 4 e 5.

### F05-C13. Navegador: o participante com a página aberta

Antes, no terminal: `N4=$(publicado 'Última chamada' 5)`.

1. Saia e entre como Participante. Em `Eventos`, deixe à vista o formulário de `Última chamada`, sem enviar.
2. No terminal: `comprar p "$N4" 4000000000000001; sleep 6; comprar p "$N4" 4000000000000003; T4=$(date +%s); cancelar a "$N4"`.
3. No navegador, sem recarregar, envie o formulário com `4000000000000001`. Aparece `Evento indisponível`.
4. Abra `Meus ingressos`: há exatamente dois ingressos de `Última chamada`, um `estornado` e um `cancelado`, com os códigos.
5. No terminal, `ate $T4 42; respostas "$N4"`. São duas linhas, `approved|refunded` e `approved|cancelled`, as duas com tempo. Recarregue `Meus ingressos`: os dois status são os mesmos.
6. Em `Eventos`, `Última chamada` não aparece.

Esperado: todos os passos como descrito. Guarde captura dos passos 3, 4 e 5.

## Limpeza

Não é item de avaliação. Apaga só o ambiente deste contrato. Copie as capturas citadas no relatório antes de remover `$AV`.

```sh
cd "$CLONE" && docker compose down -v --remove-orphans --rmi local
```

## Cobertura

| Critério | Itens |
|---|---|
| F05-AC1 | F05-C03, F05-C05, F05-C11 |
| F05-AC2 | F05-C05, F05-C11, F05-C13 |
| F05-AC3 | F05-C05, F05-C06 |
| F05-AC4 | F05-C05, F05-C07, F05-C11, F05-C12 |
| F05-AC5 | F05-C06, F05-C13 |
| F05-AC6 | F05-C05, F05-C06, F05-C11 |
| F05-AC7 | F05-C05, F05-C06, F05-C13 |
| F05-AC8 | F05-C04 |
| F05-AC9 | F05-C01, F05-C08, F05-C10 |
| F05-AC10 | F05-C01, F05-C09, F05-C10 |
| X06 | F05-C04, F05-C05, F05-C07, F05-C11 |
| X09 | F05-C06 |
