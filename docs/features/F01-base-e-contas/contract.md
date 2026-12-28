# F01. Base e contas: contrato de avaliação

Avalie um commit exato. Você precisa deste arquivo, do hash e do `AGENTS.md`. Execute os itens na ordem, porque alguns usam o estado deixado pelos anteriores. Um item só passa se todos os resultados esperados aparecerem.

## Pré-requisitos

- Linux ou macOS com Docker em execução, Docker Compose v2.20 ou mais novo, Git, Node.js LTS, `curl` e internet para baixar imagens e pacotes.
- Não rode `npm install`.
- Um navegador, para F01-C14 e F01-C15. Use um perfil sem cookies de `localhost`, porque outra cópia do produto em outra porta usa o mesmo cookie.
- Uma porta livre. O contrato usa a 4391. Se estiver ocupada, troque na preparação, sem usar 5000, 7000, 5432, 5433 nem 5436.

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
export COMPOSE_PROJECT_NAME=catraca-aval-f01
export WEB_PORT=4391
EOF
cat >> "$AV/env.sh" <<'EOF'
export WEB="http://localhost:$WEB_PORT"
st() { curl -s -o /dev/null -w '%{http_code} %{redirect_url}\n' "$@"; }
sql() { docker compose -f "$CLONE/compose.yml" exec -T db psql -U catraca -d catraca -Atc "$1" </dev/null; }
EOF
echo "$AV/env.sh"
```

Todo bloco abaixo supõe que esse arquivo foi carregado no mesmo shell, com `. <caminho impresso>/env.sh`. `st` imprime o status HTTP e, se houver, o destino do redirecionamento. `sql` consulta o banco do ambiente avaliado.

## Itens

### F01-C01. Clone limpo sobe com um comando

```sh
docker ps -aq --filter "label=com.docker.compose.project=$COMPOSE_PROJECT_NAME" | wc -l
docker volume ls -q --filter "label=com.docker.compose.project=$COMPOSE_PROJECT_NAME" | wc -l
git clone -q "$REPO" "$CLONE" && cd "$CLONE" && git checkout -q --detach "$HASH"
git rev-parse HEAD; git status --porcelain --ignored
npm run up; echo "saida=$?"
st "$WEB/"
sql "SELECT role, count(*) FROM users GROUP BY role ORDER BY role"
```

Esperado: os dois primeiros números são 0. O hash é o avaliado e o `git status` não imprime nada. `saida=0`. Logo em seguida, sem espera, `200`. A consulta mostra `organizer|2` e `participant|1`. Nenhuma chave de pagamento foi pedida.

### F01-C02. Endereço padrão, portas e versões

```sh
cd "$CLONE"
env -u COMPOSE_PROJECT_NAME -u WEB_PORT docker compose config | grep -E '^name:|published:|image:'
docker compose ps --format '{{.Service}} {{.Ports}}'
grep -n '^FROM' Dockerfile
docker compose exec -T app node --version
```

Esperado: `name: catraca`, uma única linha `published`, com `4300`, e `image: postgres:17.12-alpine3.25`. No ambiente de pé, só `app` tem porta publicada (`4391->3000`); `db` mostra no máximo `5432/tcp`, sem `->`. O `Dockerfile` parte de `node:24.24.0-alpine3.25`, e a versão é `v24.24.0`.

### F01-C03. Gates passam, isolados do produto

```sh
cd "$CLONE"
npm run gates > "$AV/gates-ok.log" 2>&1; echo "saida=$?"
grep -E 'tests [0-9]+|pass [0-9]+|fail [0-9]+' "$AV/gates-ok.log"
docker ps -a --format '{{.Names}}' | grep catraca-gates
docker volume ls -q | grep catraca-gates
st "$WEB/"
```

Esperado: `saida=0`, `tests` maior que 0 e `fail 0`. Os dois `grep catraca-gates` não imprimem nada (se outro agente estiver rodando gates nesta máquina, repita depois). O produto continua respondendo `200`.

### F01-C04. Gates falham quando um teste falha

```sh
cd "$CLONE"
cat > test/zz-falha.test.ts <<'EOF'
import { test } from 'node:test'
import assert from 'node:assert/strict'
test('falha proposital', () => { assert.equal(1, 2) })
EOF
npm run gates > "$AV/gates-teste.log" 2>&1; echo "saida-teste=$?"
grep -E 'falha proposital|fail [0-9]+' "$AV/gates-teste.log" | head -5

echo "export const x: number = 'texto'" > test/zz-falha.test.ts
npm run gates > "$AV/gates-tipo.log" 2>&1; echo "saida-tipo=$?"
grep 'TS2322' "$AV/gates-tipo.log"

rm test/zz-falha.test.ts; git status --porcelain
docker ps -a --format '{{.Names}}' | grep catraca-gates
```

Esperado: `saida-teste` diferente de 0, com `falha proposital` e `fail 1`. `saida-tipo` diferente de 0, com o erro `TS2322`. No fim, o `git status` e a lista de containers saem vazios.

### F01-C05. README traz credenciais e chave, e elas valem

Leia o `README.md` do clone e anote os e-mails e senhas dos dois organizadores e do participante e a chave de parceiro. Para cada conta, com os valores **do README**:

```sh
EMAIL='...'; SENHA='...'; rm -f "$AV/c05"
st -c "$AV/c05" --data-urlencode "email=$EMAIL" --data-urlencode "password=$SENHA" "$WEB/entrar"
curl -s -b "$AV/c05" "$WEB/conta" | grep -oE 'Organizador|Participante' | sort | uniq -c
st -b "$AV/c05" "$WEB/organizador"
```

Depois, a chave:

```sh
cd "$CLONE"
docker compose exec -T app node -e "import('./src/config.ts').then(m => console.log(m.loadConfig(process.env)))"
```

Esperado: o README também traz os três comandos e o endereço `http://localhost:4300`. Os dois organizadores recebem `303` para `/organizador`, veem `Organizador` em `/conta` e recebem `200` na área. O participante recebe `303` para `/`, vê `Participante` como papel e recebe `403` na área. O nome da conta também pode conter essas palavras; confira na página qual é o papel. `partnerApiKey` é igual à chave do README, `gatewayFastMs` é `[ 2000, 4000 ]` e `gatewaySlowMs` é `[ 31000, 38000 ]`.

### F01-C06. AGENTS.md

```sh
cd "$CLONE"
grep -nE 'npm run (up|down|gates)|^## (Regras do projeto|Mapa dos artefatos)' AGENTS.md
cat CLAUDE.md
```

Esperado: os três comandos, a seção de regras com regras escritas e a seção de mapa com caminhos. O `CLAUDE.md` só aponta para o `AGENTS.md`.

### F01-C07. Visitante cria conta e já entra como participante

```sh
rm -f "$AV/ana"
st -c "$AV/ana" --data-urlencode 'name=Ana <b>"Teste"</b>' -d 'email=Ana.F01@Example.com&password=segredo-ana' "$WEB/cadastro"
curl -s -b "$AV/ana" "$WEB/conta" | grep -E 'Ana|ana\.f01|Participante'
sql "SELECT email, role FROM users WHERE email ILIKE 'ana.f01%'"
```

Esperado: `303` para `/`. Sem passar pela entrada, `/conta` mostra o nome, `ana.f01@example.com` e `Participante`. O nome aparece escapado (`&lt;b&gt;`), sem a tag `<b>`. A consulta mostra uma linha: `ana.f01@example.com|participant`.

### F01-C08. Cadastro inválido não cria conta

```sh
sql "SELECT count(*) FROM users"
curl -s -w '\n%{http_code}\n' -d 'name=&email=x1@example.com&password=a' "$WEB/cadastro" | grep -E '^422|Preencha nome'
curl -s -w '\n%{http_code}\n' -d 'name=X&email=x2@example.com' "$WEB/cadastro" | grep -E '^422|Preencha nome'
curl -s -w '\n%{http_code}\n' -d 'name=X&email=sem-arroba&password=a' "$WEB/cadastro" | grep -E '^422|inválido'
curl -s -w '\n%{http_code}\n' -d 'name=X&email=ANA.F01@example.COM&password=a' "$WEB/cadastro" | grep -E '^409|Já existe'
sql "SELECT count(*) FROM users"
```

Esperado: `422` com `Preencha nome, e-mail e senha.` nas duas primeiras; `422` com `E-mail inválido.`; `409` com `Já existe uma conta com este e-mail.`. A contagem final é igual à inicial.

### F01-C09. Sair encerra o acesso; entrar exige a senha certa

```sh
cp "$AV/ana" "$AV/ana-antiga"
st -b "$AV/ana" "$WEB/conta"
st -b "$AV/ana" -c "$AV/ana" -X POST "$WEB/sair"
st -b "$AV/ana" "$WEB/conta"
st -b "$AV/ana-antiga" "$WEB/conta"
curl -s -c "$AV/errada" -w '\n%{http_code}\n' -d 'email=ana.f01@example.com&password=errada' "$WEB/entrar" | grep -E '^401|incorretos'
st -b "$AV/errada" "$WEB/conta"
st -c "$AV/ana" -d 'email=ana.f01@example.com&password=segredo-ana' "$WEB/entrar"
st -b "$AV/ana" "$WEB/conta"
```

Esperado, na ordem: `200`; `303` para `/`; `303` para `/entrar`; `303` para `/entrar` também com o cookie copiado antes da saída; `401` com `E-mail ou senha incorretos.`; `303` para `/entrar`; `303` para `/`; `200`.

### F01-C10. Não há como criar organizador

```sh
curl -s "$WEB/cadastro" | grep -oE '<(input|select)[^>]*>'
st -c "$AV/falso" -d 'name=Falso&email=falso.f01@example.com&password=a&role=organizer&papel=organizador&isOrganizer=true' "$WEB/cadastro"
st -b "$AV/falso" "$WEB/organizador"
st -c "$AV/falso2" -H 'Content-Type: application/json' -d '{"name":"Falso","email":"falso2.f01@example.com","password":"a","role":"organizer"}' "$WEB/cadastro"
st -b "$AV/falso2" "$WEB/organizador"
sql "SELECT count(*) FROM users WHERE role = 'organizer'"
```

Esperado: o formulário só tem os campos `name`, `email` e `password`. As contas podem ser criadas ou recusadas, mas nenhuma acessa a área: `403` se a sessão foi aberta, `303` para `/entrar` se não. A contagem de organizadores continua 2.

### F01-C11. Área do organizador só para organizador

Com o e-mail e a senha de um organizador do README:

```sh
st -c "$AV/org" --data-urlencode 'email=...' --data-urlencode 'password=...' "$WEB/entrar"
curl -s -w '\n%{http_code}\n' -b "$AV/org" "$WEB/organizador" | grep -E '^200|Área do organizador'
curl -s -w '\n%{http_code}\n' -b "$AV/ana" "$WEB/organizador" | grep -E '^403|Acesso negado'
curl -s -b "$AV/ana" "$WEB/organizador" | grep -c 'Você ainda não tem eventos'
st "$WEB/organizador"
curl -sI -b "$AV/org" "$WEB/organizador" | grep -i '^cache-control'
```

Esperado: organizador entra e recebe `200` com `Área do organizador`. Participante recebe `403` com `Acesso negado`, e a contagem do texto da área é 0. Visitante recebe `303` para `/entrar`. O cabeçalho é `no-store`.

### F01-C12. Envio de outro site é recusado; entradas estranhas não derrubam

```sh
st -H 'Origin: http://malicioso.example' -d 'name=M&email=m1.f01@example.com&password=a' "$WEB/cadastro"
st -H 'Origin: http://localhost:4999' -d 'name=M&email=m2.f01@example.com&password=a' "$WEB/cadastro"
st -H 'Origin: null' -d 'name=M&email=m3.f01@example.com&password=a' "$WEB/cadastro"
sql "SELECT count(*) FROM users WHERE email LIKE 'm%.f01@example.com'"
st -H "Origin: $WEB" -d 'name=M&email=ok.f01@example.com&password=a' "$WEB/cadastro"
st -d 'name=a%00b&email=nulo.f01@example.com&password=a' "$WEB/cadastro"
st -d 'name=a&name=b&email=dup.f01@example.com&password=a' "$WEB/cadastro"
st "$WEB/nao-existe"
st "$WEB/health"
```

Esperado: `403` três vezes e contagem 0. Com a própria origem, `303` para `/`. Byte nulo e campo repetido dão `422`. Rota inexistente dá `404`. `/health` dá `200`.

### F01-C13. Base comum e segredos

```sh
sql "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' ORDER BY 1"
sql "INSERT INTO events (id, organizer_id, name, venue, starts_at, capacity, price_cents) SELECT 'evt_f01', min(id), 'E', 'L', now(), 5, 100 FROM users WHERE role = 'organizer'"
sql "INSERT INTO tickets (id, code, event_id, buyer_email, price_cents, status, checked_in_at) SELECT 'tkt_f01_' || n, 'F01TEST' || n, 'evt_f01', 'x@example.com', 100, s, now() FROM unnest(ARRAY['pending','confirmed','declined','cancelled','refunded']) WITH ORDINALITY AS t(s, n)"
sql "UPDATE tickets SET status = 'outro' WHERE id = 'tkt_f01_1'"
sql "UPDATE tickets SET code = 'F01TEST2' WHERE id = 'tkt_f01_1'"
sql "DELETE FROM tickets WHERE event_id = 'evt_f01'"; sql "DELETE FROM events WHERE id = 'evt_f01'"
sql "SELECT count(*) FROM users WHERE password_hash LIKE '%segredo-ana%'"
sql "SELECT count(*) FROM sessions WHERE token_hash = '$(awk '$6 == "catraca_session" { print $7 }' "$AV/ana")'"
docker compose -f "$CLONE/compose.yml" logs app | grep -c 'segredo-ana'
```

Esperado: tabelas `events`, `gateway_charges`, `schema_migrations`, `sessions`, `tickets` e `users`. Inserções `INSERT 0 1` e `INSERT 0 5`. O status `outro` e o código repetido são rejeitados com erro de restrição. Remoções `DELETE 5` e `DELETE 1`. As três contagens finais são 0: nem senha nem token ficam em claro no banco, e a senha não vai para o log.

### F01-C14. Navegador: conta de participante

Abra `$WEB` sem sessão.

1. O menu mostra `Eventos`, `Entrar` e `Criar conta`, e não mostra `Área do organizador`.
2. Em `Criar conta`, envie o formulário vazio. Aparece `Preencha nome, e-mail e senha.`
3. Preencha nome, um e-mail novo e senha, e envie. A sessão já está aberta: o menu mostra `Minha conta` e `Sair`.
4. Em `Minha conta` aparecem o nome, o e-mail e `Participante`.
5. Clique em `Sair`. O menu volta ao de visitante. Use o botão voltar do navegador: os dados da conta não aparecem.
6. Abra `$WEB/conta`. O navegador vai para a tela de entrada.
7. Entre com a senha errada: `E-mail ou senha incorretos.` Entre com a senha certa: a sessão abre.
8. Abra `$WEB/organizador`: `Acesso negado`.

Esperado: todos os passos como descrito. Guarde captura dos passos 4, 7 e 8.

### F01-C15. Navegador: organizador

1. Saia da conta anterior e entre com um organizador do README. A tela `Área do organizador` abre, com `Você ainda não tem eventos.`
2. Em `Minha conta` aparece `Organizador`.
3. Saia e abra `$WEB/organizador`. O navegador vai para a tela de entrada.

Esperado: todos os passos como descrito. Guarde captura do passo 1.

### F01-C16. Derrubar encerra tudo

```sh
cd "$CLONE"
sql "SELECT count(*) FROM users" | tee "$AV/contas"
npm run down; echo "saida=$?"
curl -s -o /dev/null "$WEB/"; echo "curl=$?"
docker ps -aq --filter "label=com.docker.compose.project=$COMPOSE_PROJECT_NAME" | wc -l
docker network ls -q --filter "label=com.docker.compose.project=$COMPOSE_PROJECT_NAME" | wc -l
```

Esperado: `saida=0`, `curl=7` (conexão recusada) e 0 nas duas contagens.

### F01-C17. Subir de novo preserva dados e credenciais

```sh
cd "$CLONE"
npm run up; echo "saida=$?"
sql "SELECT count(*) FROM users"; cat "$AV/contas"
sql "SELECT role, count(*) FROM users WHERE email LIKE '%@catraca.test' GROUP BY role ORDER BY role"
st -d 'email=ana.f01@example.com&password=segredo-ana' "$WEB/entrar"
```

Repita os comandos de entrada de F01-C05 com as três contas do README.

Esperado: `saida=0`. A contagem é igual à de antes de derrubar. As contas da seed são `organizer|2` e `participant|1`. A conta criada em F01-C07 entra (`303` para `/`), e as três do README também, cada uma com o seu papel.

## Limpeza

Não é item de avaliação. Apaga só o ambiente deste contrato.

```sh
cd "$CLONE" && docker compose down -v --remove-orphans --rmi local
```

## Cobertura

| Critério | Itens |
|---|---|
| F01-AC1 | F01-C01, F01-C02 |
| F01-AC2 | F01-C16 |
| F01-AC3 | F01-C17 |
| F01-AC4 | F01-C03, F01-C04 |
| F01-AC5 | F01-C05, F01-C15 |
| F01-AC6 | F01-C06 |
| F01-AC7 | F01-C07, F01-C08, F01-C14 |
| F01-AC8 | F01-C09, F01-C14 |
| F01-AC9 | F01-C10 |
| F01-AC10 | F01-C11, F01-C14, F01-C15 |

F01-C12 e F01-C13 não têm critério próprio no PRD. Cobrem a defesa contra envio de outro site, a base comum que a F01 provê e a guarda de segredos.
