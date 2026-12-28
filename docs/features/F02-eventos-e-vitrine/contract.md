# F02. Eventos e vitrine: contrato de avaliação

Avalie um commit exato. Você precisa deste arquivo, do hash e do `AGENTS.md`. Execute os itens na ordem, porque alguns usam o estado deixado pelos anteriores. Um item só passa se todos os resultados esperados aparecerem.

## Pré-requisitos

- Linux ou macOS com Docker em execução, Docker Compose v2.20 ou mais novo, Git, Node.js LTS, `curl` e internet para baixar imagens e pacotes.
- Não rode `npm install`.
- Um navegador, para F02-C15 a F02-C17. Use um perfil sem cookies de `localhost`, porque outra cópia do produto em outra porta usa o mesmo cookie.
- Uma porta livre. O contrato usa a 4392. Se estiver ocupada, troque na preparação, sem usar 5000, 7000, 5432, 5433 nem 5436.

Ainda não existe compra nem cancelamento pela interface. Este contrato prepara ingressos e a situação cancelada direto no banco, com `docker compose exec`.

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
export COMPOSE_PROJECT_NAME=catraca-aval-f02
export WEB_PORT=4392
EOF
cat >> "$AV/env.sh" <<'EOF'
export WEB="http://localhost:$WEB_PORT"
st() { curl -s -o /dev/null -w '%{http_code} %{redirect_url}\n' "$@"; }
sql() { docker compose -f "$CLONE/compose.yml" exec -T db psql -U catraca -d catraca -Atc "$1" </dev/null; }
# enviar SESSAO URL NOME INICIO LOCAL LOTACAO PRECO: mostra o alerta, se houver, e o status com o destino
enviar() {
  curl -s -o "$AV/resposta.html" -w '%{http_code} %{redirect_url}\n' -b "$AV/$1" \
    --data-urlencode "name=$3" --data-urlencode "startsAt=$4" --data-urlencode "venue=$5" \
    --data-urlencode "capacity=$6" --data-urlencode "price=$7" "$2" > "$AV/status.txt"
  sed -n 's/.*<p role="alert">\([^<]*\)<\/p>.*/\1/p' "$AV/resposta.html"
  cat "$AV/status.txt"
}
# criar SESSAO NOME LOTACAO PRECO: cria um evento válido e mostra só o id
criar() { enviar "$1" "$WEB/organizador/eventos/novo" "$2" 2035-06-10T21:00 'Bar do Zé' "$3" "$4" | sed -n 's/^303 .*\/\(evt_[0-9a-f]*\)$/\1/p'; }
evento() { sql "SELECT status, name, venue, starts_at AT TIME ZONE 'UTC', capacity, price_cents FROM events WHERE id = '$1'"; }
# ingressos EVENTO STATUS QUANTIDADE
ingressos() { sql "INSERT INTO tickets (id, code, event_id, buyer_email, price_cents, status) SELECT 'tkt_' || c, c, '$1', 'x@example.com', 10000, '$2' FROM (SELECT upper(substr(md5(random()::text), 1, 8)) AS c FROM generate_series(1, $3)) AS t"; }
# resumo SESSAO EVENTO: os pares de rótulo e valor da página de gestão
resumo() { curl -s -b "$AV/$1" "$WEB/organizador/eventos/$2" | grep -oE '<dt>[^<]*</dt><dd>[^<]*</dd>' | sed -E 's/<\/dt><dd>/: /; s/<[^>]*>//g'; }
# vitrine EVENTO: o texto do evento na vitrine, sem login, ou "ausente"
vitrine() {
  curl -s "$WEB/" | node -e '
    const page = require("fs").readFileSync(0, "utf8")
    const start = page.indexOf("id=\"" + process.argv[1] + "\"")
    if (start < 0) { console.log("ausente"); process.exit() }
    console.log(page.slice(page.indexOf(">", start) + 1, page.indexOf("</li>", start)).replace(/<[^>]+>/g, " ").replace(/[ \n]+/g, " ").trim())' "$1"
}
EOF
echo "$AV/env.sh"
```

Todo bloco abaixo supõe que esse arquivo foi carregado no mesmo shell, com `. <caminho impresso>/env.sh`. As variáveis criadas em um item (`EVA`, `EVB` e outras) são usadas nos seguintes; não troque de shell no meio.

O fuso do produto é o de São Paulo, 3 horas atrás de UTC. `evento` mostra o início em UTC, então `21:00` aparece como `00:00` do dia seguinte.

## Itens

### F02-C01. Ambiente e gates

```sh
git clone -q "$REPO" "$CLONE" && cd "$CLONE" && git checkout -q --detach "$HASH"
git rev-parse HEAD; git status --porcelain --ignored
npm run up; echo "saida=$?"
npm run gates > "$AV/gates.log" 2>&1; echo "gates=$?"
grep -E 'tests [0-9]+|fail [0-9]+|corrida:' "$AV/gates.log"
sql "SELECT count(*) FROM events"
curl -s "$WEB/" | grep 'Nenhum evento à venda.'
```

Esperado: o hash é o avaliado, e o `git status` não imprime nada. `saida=0` e `gates=0`, com `tests` maior que 0, `fail 0` e quatro testes com nome iniciado por `corrida:`, todos passando. Nenhum evento no banco, e a vitrine vazia mostra `Nenhum evento à venda.`

### F02-C02. Contas da seed entram

Com os e-mails e senhas do `README.md` do clone, troque os três pares e execute:

```sh
st -c "$AV/a" --data-urlencode 'email=...' --data-urlencode 'password=...' "$WEB/entrar"
st -c "$AV/b" --data-urlencode 'email=...' --data-urlencode 'password=...' "$WEB/entrar"
st -c "$AV/p" --data-urlencode 'email=...' --data-urlencode 'password=...' "$WEB/entrar"
for s in a b; do curl -s -b "$AV/$s" "$WEB/organizador" | grep -c 'Você ainda não tem eventos.'; done
```

A ordem é Organizador A, Organizador B e Participante. Esperado: `303` para `/organizador` nos dois primeiros e `303` para `/` no terceiro. As duas contagens são 1.

### F02-C03. Cada organizador cria e lista só os próprios eventos

```sh
EVA=$(criar a 'Jazz no Porão' 5 '100,00'); EVB=$(criar b 'Segredo de B' 7 '77,00'); echo "$EVA $EVB"
evento "$EVA"; evento "$EVB"
sql "SELECT e.id, u.email FROM events e JOIN users u ON u.id = e.organizer_id ORDER BY u.email"
curl -s -b "$AV/a" "$WEB/organizador" > "$AV/lista-a"; curl -s -b "$AV/b" "$WEB/organizador" > "$AV/lista-b"
for l in lista-a lista-b; do for e in "$EVA" "$EVB"; do grep -c "$e" "$AV/$l"; done; done
grep -c 'Segredo de B' "$AV/lista-a"
grep -oE 'Rascunho|10/06/2035, 21:00' "$AV/lista-a"
resumo a "$EVA"
```

Esperado: dois ids `evt_...`. As linhas são `draft|Jazz no Porão|Bar do Zé|2035-06-11 00:00:00|5|10000` e `draft|Segredo de B|Bar do Zé|2035-06-11 00:00:00|7|7700`, cada evento com o e-mail do seu organizador. As quatro contagens são 1, 0, 0, 1, e a seguinte é 0. A lista mostra a data e `Rascunho`. O resumo traz `Situação: Rascunho`, `Início: 10/06/2035, 21:00`, `Local: Bar do Zé`, `Lotação: 5`, `Preço: R$ 100,00` e `Vagas disponíveis: 5`.

### F02-C04. Criação inválida não salva

```sh
N="$WEB/organizador/eventos/novo"; F=2035-06-10T21:00
sql "SELECT count(*) FROM events"
enviar a "$N" '  ' $F L 5 100
enviar a "$N" X '' L 5 100
enviar a "$N" X $F '' 5 100
enviar a "$N" X $F L '' 100
enviar a "$N" X $F L 5 ''
st -b "$AV/a" -X POST "$N"
for c in 0 -1 1.5 '2,5' abc; do enviar a "$N" X $F L "$c" 100; done
for p in 0 '0,00' -5 abc '100,999' '1,234.56'; do enviar a "$N" X $F L 5 "$p"; done
for d in 2020-01-01T10:00 "$(TZ=America/Sao_Paulo date +%Y-%m-%dT%H:%M)"; do enviar a "$N" X "$d" L 5 100; done
for d in 2035-02-30T10:00 2035-06-10 amanha; do enviar a "$N" X "$d" L 5 100; done
sql "SELECT count(*) FROM events"
```

Esperado: tudo `422`. As mensagens, na ordem dos grupos:

- cinco vezes `Preencha nome, início, local, lotação e preço.`; o envio sem corpo só mostra `422`;
- cinco vezes `A lotação precisa ser um número inteiro, no mínimo 1.`;
- seis vezes `O preço precisa ser maior que zero, como 100,00 ou 1.234,56.`;
- duas vezes `O início precisa estar no futuro.`;
- três vezes `Data e hora de início inválidas.`

A contagem final é igual à inicial, 2.

### F02-C05. Formatos de preço e limites, sem erro 500

```sh
for p in 100 '100,00' '100,5' 100.00 100.5 '1.234,56' 1.234 'R$ 100,00' '0,01' '21.474.836,47'; do
  id=$(criar b "Preço $p" 2147483647 "$p"); echo "$p => $(sql "SELECT price_cents, capacity FROM events WHERE id = '$id'") $(resumo b "$id" | grep '^Preço')"
done
enviar b "$N" X $F L 5 '21.474.836,48'
enviar b "$N" X $F L 5 99999999999999999999999
enviar b "$N" X $F L 2147483648 100
enviar b "$N" X $F L 99999999999999999999999 100
curl -s -b "$AV/a" "$WEB/organizador/eventos/$EVA" | grep -c 'R\$ 100,00'
```

Esperado, em centavos: 10000, 10000, 10050, 10000, 10050, 123456, 123400, 10000, 1 e 2147483647, todos com lotação 2147483647. O preço na tela corresponde: `R$ 100,00`, `R$ 100,50`, `R$ 1.234,56`, `R$ 1.234,00`, `R$ 0,01` e `R$ 21.474.836,47`. Os quatro envios seguintes dão `422`: dois com `O preço máximo é R$ 21.474.836,47.` e dois com `A lotação máxima é 2.147.483.647.` A última contagem é 1: o espaço depois de `R$` é o comum.

### F02-C06. Só o publicado aparece na vitrine

```sh
vitrine "$EVA"
curl -s "$WEB/" | grep -c 'Jazz no Porão'
st -b "$AV/a" -X POST "$WEB/organizador/eventos/$EVA/publicar"
vitrine "$EVA"
resumo a "$EVA" | grep Situação
curl -s -b "$AV/a" "$WEB/organizador/eventos/$EVA" | grep -c 'Publicar evento'
st -b "$AV/a" -X POST "$WEB/organizador/eventos/$EVA/publicar"; evento "$EVA"
curl -s "$WEB/" > "$AV/tela"; curl -s -b "$AV/a" "$WEB/organizador/eventos/$EVA" >> "$AV/tela"
grep -ciE '<script|confirm\(|text-transform' "$AV/tela"
```

Esperado: `ausente` e 0. A publicação dá `303` para a página de gestão. A vitrine, sem login, mostra `Jazz no Porão Início 10/06/2035, 21:00 Local Bar do Zé Preço R$ 100,00 Vagas disponíveis 5`. Em features posteriores pode haver mais texto no fim. A situação é `Publicado` e o botão de publicar sumiu (0). Publicar de novo dá `303` e o evento continua `published`. A última contagem é 0.

### F02-C07. Edição pela página de gestão

```sh
G="$WEB/organizador/eventos/$EVA"
st -b "$AV/a" "$G"; st -b "$AV/a" "$G"
curl -s -b "$AV/a" "$G" | grep -oE 'name="(name|startsAt|venue|capacity|price)"[^>]*'
enviar a "$G" 'Jazz no Porão' 2035-06-10T21:00 'Bar do Zé' 5 '100,00'; evento "$EVA"
enviar a "$G" 'Jazz & <b>Blues</b>' 2035-07-01T00:30 'Casa "Nova"' 6 '150,00'; evento "$EVA"
curl -s "$WEB/" | grep -c '<b>Blues'
vitrine "$EVA"
```

Esperado: a mesma URL abre duas vezes com `200`. Os campos vêm preenchidos com `Jazz no Porão`, `2035-06-10T21:00`, `Bar do Zé`, `5` e `100,00`. Salvar os mesmos valores dá `303` e não muda nada: `published|Jazz no Porão|Bar do Zé|2035-06-11 00:00:00|5|10000`. A segunda edição dá `303` e a linha passa a `published|Jazz & <b>Blues</b>|Casa "Nova"|2035-07-01 03:30:00|6|15000`. A tag não entra na página (0). A vitrine mostra os valores novos, com `01/07/2035, 00:30`, `R$ 150,00` e 6 vagas.

### F02-C08. Edição inválida não salva nada

```sh
evento "$EVA" > "$AV/antes"
enviar a "$G" '' $F L 9 9
enviar a "$G" Outro $F L 0 9
enviar a "$G" Outro $F L 1.5 9
enviar a "$G" Outro $F L 9 0
enviar a "$G" Outro 2020-01-01T10:00 L 9 9
enviar a "$G" Outro 2035-02-30T10:00 L 9 9
st -b "$AV/a" -d 'name=Outro&price=9' "$G"
grep -oE 'value="(Outro|2035-02-30T10:00|9)"' "$AV/resposta.html"
evento "$EVA" | cmp - "$AV/antes" && echo igual
```

Esperado: sete respostas `422`. As seis primeiras trazem, na ordem, a mensagem de campos por preencher, duas de lotação, a de preço, a de início no futuro e a de data inválida, iguais às de F02-C04. A tela de erro devolve os valores digitados que um campo de texto aceita, ao menos `Outro` e os dois `9`. No fim, `igual`.

### F02-C09. Lotação e vagas ocupadas

```sh
EVV=$(criar a 'Vagas' 10 '100,00'); GV="$WEB/organizador/eventos/$EVV"
st -b "$AV/a" -X POST "$GV/publicar"
ingressos "$EVV" pending 1; ingressos "$EVV" confirmed 2
ingressos "$EVV" declined 1; ingressos "$EVV" cancelled 1; ingressos "$EVV" refunded 1
resumo a "$EVV" | grep Vagas; vitrine "$EVV"
enviar a "$GV" 'Não salvar' 2036-01-01T10:00 'Outro' 2 '999,00'; evento "$EVV"
enviar a "$GV" 'Vagas' $F 'Bar do Zé' 3 '100,00'; evento "$EVV"
resumo a "$EVV" | grep Vagas; vitrine "$EVV"
enviar a "$GV" 'Vagas' $F 'Bar do Zé' 4 '120,00'; evento "$EVV"
resumo a "$EVV" | grep Vagas
```

Esperado: com um ingresso de cada status e um confirmado a mais, `Vagas disponíveis` é 7 na gestão e na vitrine. A redução para 2 dá `409` com `A lotação não pode ficar abaixo das vagas ocupadas (3).`, e a linha continua `published|Vagas|Bar do Zé|2035-06-11 00:00:00|10|10000`. A redução para 3 dá `303`, com 0 vagas, e o evento continua na vitrine com `Vagas disponíveis 0`. O aumento para 4 com preço novo dá `303`, a linha termina em `4|12000`, e há 1 vaga.

### F02-C10. Evento cancelado

```sh
sql "UPDATE events SET status = 'cancelled' WHERE id = '$EVV'"
vitrine "$EVV"
resumo a "$EVV" | grep -E 'Situação|Vagas'
curl -s -b "$AV/a" "$GV" | grep -cE 'name="(name|startsAt|venue|capacity|price)"|Salvar alterações|Publicar evento'
enviar a "$GV" 'Voltei' $F L 50 '1,00'
curl -s -b "$AV/a" -X POST -w '\n%{http_code}\n' "$GV/publicar" | grep -E '^409|não pode ser publicado'
evento "$EVV"
```

Esperado: `ausente`; `Situação: Cancelado` e `Vagas disponíveis: 0`, mesmo com lotação 4 e 3 ocupadas; contagem 0 (nem campos, nem botões). A edição dá `409` com `Este evento foi cancelado e não pode mais ser editado.` A publicação dá `409` com `Este evento foi cancelado e não pode ser publicado.` A linha continua `cancelled|Vagas|Bar do Zé|2035-06-11 00:00:00|4|12000`.

### F02-C11. Evento alheio é igual a evento inexistente

```sh
GB="$WEB/organizador/eventos/$EVB"; GX="$WEB/organizador/eventos/evt_0000000000000000"
CORPO="name=Invadido&startsAt=$F&venue=L&capacity=1&price=1"
ver() { curl -si -b "$AV/a" "$@" | grep -vi '^date:'; }
evento "$EVB" > "$AV/antes"
ver "$GB" > "$AV/r1"; ver "$GX" > "$AV/r2"
ver -d "$CORPO" "$GB" > "$AV/r3"; ver -d "$CORPO" "$GX" > "$AV/r4"
ver -X POST "$GB/publicar" > "$AV/r5"; ver -X POST "$GX/publicar" > "$AV/r6"
for i in 2 3 4 5 6; do cmp "$AV/r1" "$AV/r$i" && echo "r$i igual"; done
head -1 "$AV/r1"; grep -o '<h1>.*</h1>' "$AV/r1"
cat "$AV"/r[1-6] | grep -cE "Segredo de B|77,00|$EVB"
evento "$EVB" | cmp - "$AV/antes" && echo "sem efeito"
```

Esperado: as seis respostas são idênticas, com `404` e `<h1>Página não encontrada</h1>`. Nenhuma traz nome, preço ou id do evento de B (0). No fim, `sem efeito`, e o evento continua `draft`.

### F02-C12. Participante e visitante não acessam

```sh
for u in "$WEB/organizador" "$N" "$GB" "$GX"; do st -b "$AV/p" "$u"; st "$u"; done
for u in "$N" "$GB" "$GB/publicar" "$GX"; do st -b "$AV/p" -d "$CORPO" "$u"; st -d "$CORPO" "$u"; done
for u in "$GB" "$WEB/organizador"; do curl -s -b "$AV/p" "$u"; curl -s "$u"; done | grep -cE 'Segredo de B|77,00'
evento "$EVB" | cmp - "$AV/antes" && echo "sem efeito"
sql "SELECT count(*) FROM events WHERE name = 'Invadido'"
```

Esperado: em cada par, `403` para o participante e `303` para `/entrar` para o visitante, no evento existente e no inexistente. As contagens são 0, com `sem efeito`.

### F02-C13. Corrida: ingresso entra enquanto a edição espera

Uma segunda sessão trava o evento, insere um ingresso e demora 5 segundos para confirmar. A edição chega no meio.

```sh
EVR=$(criar a 'Corrida' 5 '100,00'); GR="$WEB/organizador/eventos/$EVR"
ingressos "$EVR" pending 1
sql "BEGIN; SELECT 1 FROM events WHERE id = '$EVR' FOR UPDATE; INSERT INTO tickets (id, code, event_id, buyer_email, price_cents) VALUES ('tkt_corrida', 'CORRIDA2', '$EVR', 'x@example.com', 10000); SELECT pg_sleep(5); COMMIT" > /dev/null &
sleep 2; date +%s; enviar a "$GR" 'Corrida' $F 'Bar do Zé' 1 '1,00'; date +%s; wait
evento "$EVR"; resumo a "$EVR" | grep Vagas
```

Esperado: a edição espera pela trava (ao menos 1 segundo entre os dois horários) e dá `409` com `A lotação não pode ficar abaixo das vagas ocupadas (2).` A lotação continua 5 e o preço, 10000. `Vagas disponíveis: 3`.

### F02-C14. O teste automatizado da corrida enxerga o defeito

```sh
git clone -q "$REPO" "$AV/controle" && cd "$AV/controle" && git checkout -q --detach "$HASH"
sed -i.bak 's/FOR UPDATE//' src/events/events.ts && rm src/events/events.ts.bak
git diff --stat
npm run gates > "$AV/controle.log" 2>&1; echo "gates=$?"
grep -E '✖ corrida:|fail [0-9]+' "$AV/controle.log"
cd "$CLONE"; git status --porcelain
```

Esperado: só `src/events/events.ts` mudou na cópia, em uma linha. Sem a trava, `gates` é diferente de 0 e ao menos um teste `corrida:` falha. O clone avaliado continua limpo. Em F02-C01, com a trava, os mesmos testes passaram.

### F02-C15. Navegador: criar, publicar e ver na vitrine

1. Entre como Organizador A e, em `Área do organizador`, clique em `Criar evento`.
2. Envie o formulário vazio. Aparece `Preencha nome, início, local, lotação e preço.`
3. Preencha nome `Show do navegador`, um início no futuro, local, lotação `2` e preço `100,00`, e envie. A página de gestão abre com esse título, `Rascunho`, a data e a hora digitadas, `R$ 100,00` e `Vagas disponíveis` 2.
4. Copie a URL. Abra `Eventos` no menu: o evento não aparece.
5. Abra a URL copiada e clique em `Publicar evento`. A situação passa a `Publicado` sem nenhuma janela de confirmação, e o botão some.
6. Em `Eventos`, o evento aparece com data, local, `R$ 100,00` e 2 vagas.

Esperado: todos os passos como descrito. Guarde captura dos passos 2, 3 e 6.

### F02-C16. Navegador: editar

Na página de gestão do evento de F02-C15:

1. O formulário vem preenchido, com o mesmo horário mostrado no resumo.
2. Clique em `Salvar alterações` sem mexer em nada. Data, hora, lotação e preço continuam iguais.
3. Troque o preço para `1.234,56` e a lotação para `3`, e salve. O resumo mostra `R$ 1.234,56` e 3 vagas. A vitrine também.
4. Troque o início para um dia de 2020 e a lotação para `9`, e salve. Aparece `O início precisa estar no futuro.` Abra a URL de novo: a lotação continua 3.

Esperado: todos os passos como descrito. Guarde captura dos passos 3 e 4.

### F02-C17. Navegador: isolamento

Com a URL de gestão copiada em F02-C15:

1. Saia. Abra a URL: o navegador vai para a tela de entrada. A vitrine continua mostrando o evento.
2. Entre como Participante e abra a URL: `Acesso negado`. O menu não tem `Área do organizador`.
3. Saia, entre como Organizador B e abra a URL: `Página não encontrada`, sem o nome do evento na tela nem no título da aba.
4. Na `Área do organizador` de B, `Show do navegador` não aparece.

Esperado: todos os passos como descrito. Guarde captura dos passos 2 e 3.

## Limpeza

Não é item de avaliação. Apaga só o ambiente deste contrato.

```sh
cd "$CLONE" && docker compose down -v --remove-orphans --rmi local
```

## Cobertura

| Critério | Itens |
|---|---|
| F02-AC1 | F02-C03, F02-C05, F02-C15 |
| F02-AC2 | F02-C04, F02-C05, F02-C08, F02-C15 |
| F02-AC3 | F02-C04, F02-C08, F02-C16 |
| F02-AC4 | F02-C06, F02-C15 |
| F02-AC5 | F02-C06, F02-C07, F02-C15, F02-C16 |
| F02-AC6 | F02-C09, F02-C13, F02-C14 |
| F02-AC7 | F02-C09, F02-C10 |
| F02-AC8 | F02-C03, F02-C11, F02-C17 |
| F02-AC9 | F02-C12, F02-C17 |
| X01 | F02-C02, F02-C03, F02-C12, F02-C17 |

F02-C01 comprova o ambiente e os gates. F02-C10 também antecipa o efeito da situação cancelada sobre vitrine, edição e publicação, que X06 repete com o cancelamento real.
