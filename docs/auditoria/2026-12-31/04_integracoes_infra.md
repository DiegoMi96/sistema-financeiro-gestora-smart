# Auditoria — Integrações e Infraestrutura
**Data:** 31/12/2026 | **Escopo:** Asaas · Itaú · WhatsApp/Umbler · Google Sheets · Docker/Infra

---

## 1. Resumo Executivo

A camada de integrações está bem estruturada — sem credenciais hardcoded, com sandbox/produção separados e rate-limiting implementado. Os riscos principais são: **SECRET_KEY e DB_PASSWORD com valores padrão conhecidos** (risco de segurança se o .env não for criado em produção), **cache em memória não compartilhado entre workers** (dados desatualizados por até 30 min no painel), e **chamadas síncronas ao Umbler/Google Sheets bloqueando o event loop** do FastAPI (não derruba, mas atrasa outras requisições durante picos).

---

## 2. Asaas (`asaas_client.py`)

### ✅ O que está correto
- Separação sandbox/produção por `get_asaas_creation_client` — a chave de produção nunca é usada em modo sandbox
- Rate limiting com retry exponencial no método `_req` (5 tentativas, respeita `Retry-After`)
- Cache de 30 minutos para `get_month_payments` (evita hammering da API)
- Idempotência na criação por `externalReference` (`<id_smart>|<AAAA-MM>`)
- Semáforo (5 workers) no fetch paginado paralelo de pagamentos

### ⚠️ Riscos identificados

**[MÉDIO] Cache não compartilhado entre os 2 workers do Uvicorn**
- **Problema:** `_cache: dict = {}` é variável de módulo, logo é local ao processo. Com 2 workers, Worker A cacheia pagamentos do mês; Worker B não sabe disso e faz nova chamada à API — ou vice-versa. Mais grave: invalidar o cache em um worker não invalida no outro.
- **Impacto:** Painel pode mostrar status desatualizado por até 30 min após um pagamento ser recebido.
- **Solução sem risco:** Reduzir o TTL de 1800s para 300s (5 min); ou migrar para Redis (mas é mais complexo). Reduzir o TTL não quebra nada — só aumenta chamadas à API do Asaas, que tem limite de 5 req/s.
- **Antes de ajustar:** confirmar quantas chamadas/mês o Asaas cobra pela conta de produção.

**[BAIXO] `sync_boletos` usa janela do mês do ciclo, não do vencimento real**
- O endpoint `POST /asaas/cycles/{id}/sync-boletos` filtra boletos por `dueDate` do mês do ciclo. Para o ciclo rolante (vencimento em janeiro = ciclo dezembro), os boletos não são encontrados.
- **Impacto:** Sincronização de status no painel do ciclo de dezembro não funciona corretamente.
- **Solução:** Passar a janela como `mês do ciclo + 1 mês`. Exemplo: ciclo `2026-12` → `dueDate` de `2026-12-01` a `2027-01-31`.
- **Risco da correção:** Baixo — apenas amplia a janela de busca.

---

## 3. WhatsApp — Umbler (`umbler.py`)

### ✅ O que está correto
- Token nunca aparece em logs (removido por `_limpa` antes de qualquer mensagem de erro)
- Templates aprovados pela Umbler (sem mensagens livres que contornem políticas)
- `interpretar_resposta` trata opt-out de múltiplas formas ("sair", "parar", "nao", "stop", etc.)
- `estado_canal` detecta estados problemáticos (AccountViolation, Disabled, etc.) e pausa automaticamente

### ⚠️ Riscos identificados

**[MÉDIO] Chamadas HTTP síncronas em contexto async**
- **Problema:** `umbler.py` usa `httpx.request(...)` (síncrono), não `httpx.AsyncClient`. Como é chamado de dentro de rotas FastAPI assíncronas (`async def`), o event loop fica **bloqueado** durante cada chamada à Umbler (~TIMEOUT = 20s no pior caso).
- **Impacto:** Enquanto uma mensagem de WhatsApp está sendo enviada, nenhuma outra requisição HTTP ao backend é processada por aquele worker. Com picos de cobrança (aprovação de fila com centenas de itens), a lentidão pode ser perceptível.
- **Solução:** Converter `_req` para `async def` usando `async with httpx.AsyncClient()`. É cirúrgico — só o arquivo `umbler.py` muda, e os chamadores em `cobranca.py` que já são `async` passam a usar `await`.
- **Risco da correção:** Baixo — mudança de I/O, sem lógica de negócio alterada.

**[BAIXO] Sem retry em falha de rede no Umbler**
- `_req` lança `UmblerErro` imediatamente na primeira falha de rede (timeout, conexão recusada).
- O `cobranca.py` trata isso marcando o envio como "falhou", o que é correto. Mas uma falha transitória de 1s faz o item falhar sem nova tentativa.
- **Solução opcional:** Adicionar 1 retry com 2s de espera (apenas para `httpx.TimeoutException`). Não é urgente.

---

## 4. Google Sheets (`google_sheets.py`)

### ✅ O que está correto
- Credencial (service account JSON) lida de `system_settings` no banco — nunca hardcoded
- Leitura robusta com fallback gracioso por aba (`try/except` com `logger.warning`)
- `read_tab_csv` replica fielmente o comportamento do server.js legado (incluindo `UNFORMATTED_VALUE` e remoção de trailing empties)

### ⚠️ Riscos identificados

**[MÉDIO] Chamadas síncronas bloqueiam o event loop**
- `gspread` é síncrono. As funções `read_month`, `write_values`, `read_tab_csv` são todas síncronas e chamadas diretamente de rotas FastAPI async.
- **Impacto:** Uma leitura de planilha grande (como `read_tab_csv` de 2000+ linhas) pode bloquear o worker por vários segundos.
- **Solução:** Envolver em `asyncio.to_thread(funcao_sincrona, ...)` nos pontos de chamada (os routers que chamam essas funções). Não muda a lógica, apenas move o bloqueio para uma thread separada.
- **Risco da correção:** Baixo — isolado aos routers de `/sheets/`.

**[BAIXO] Sem handling de quota do Google Sheets (HTTP 429)**
- Se a planilha for lida/escrita muitas vezes em sequência (ex: vários usuários abrindo a Controladoria ao mesmo tempo), a API retorna 429 sem tratamento. gspread não tem retry automático por padrão.
- **Solução:** Usar `tenacity` com `wait_exponential` em volta das chamadas de gspread, ou verificar se a versão instalada do gspread já tem backoff.

---

## 5. Infraestrutura (`docker-compose.yml`)

### ✅ O que está correto
- PostgreSQL e Backend escutam apenas em `127.0.0.1` — não expostos à internet (proteção contra bypass do ufw pelo Docker)
- Healthcheck no Postgres (`pg_isready`) com retry — backend só sobe depois que o banco está pronto
- Limites de CPU/memória por serviço (evita que um serviço derrube o droplet)
- SECRET_KEY do Guardião/Estoque reusa `${SECRET_KEY}` do backend (login unificado sem duplicar segredo)
- Volume `postgres_data` persiste o banco entre restarts

### ⚠️ Riscos identificados

**[ALTO] SECRET_KEY com valor padrão conhecido**
- **Problema:** `SECRET_KEY:-TROQUE-EM-PRODUCAO-USE-OPENSSL-RAND-HEX-32` — se o arquivo `.env` não existir no servidor, o Docker Compose usa este fallback literal. Um atacante que conheça o padrão pode forjar JWTs válidos e logar como qualquer usuário (incluindo admin).
- **Como verificar:** Rodar `docker compose config | grep SECRET_KEY` no servidor — se mostrar o texto literal `TROQUE-EM-PRODUCAO`, o risco está ativo.
- **Solução sem risco:** Remover o default e deixar `SECRET_KEY:` sem fallback. O Compose falhará em subir se a variável não estiver definida — uma falha explícita é melhor que um segredo comprometido. Atualizar o `.env` no servidor com um valor real (`openssl rand -hex 32`).
- **Atenção:** Trocar o SECRET_KEY invalida TODOS os JWTs ativos — todos os usuários precisam logar novamente.

**[ALTO] DB_PASSWORD com valor padrão conhecido**
- **Problema:** `DB_PASSWORD:-gestora2024` — se o `.env` não definir `DB_PASSWORD`, o banco sobe com senha `gestora2024` (um padrão documentado neste repositório).
- **Como verificar:** `docker compose config | grep DB_PASSWORD` no servidor.
- **Solução:** Mesmo padrão — remover o default, forçar definição explícita no `.env`.
- **Atenção:** Trocar a senha do Postgres exige: 1) alterar no banco (`ALTER USER postgres PASSWORD '...'`), 2) atualizar o `.env`, 3) restartar os containers.

**[MÉDIO] Sem configuração de backup automático do PostgreSQL**
- O volume `postgres_data` persiste os dados, mas não há nenhuma configuração de backup periódico no compose.
- **Impacto:** Uma falha de disco ou exclusão acidental do volume apaga todos os dados irreversivelmente.
- **Solução recomendada:** Script de `pg_dump` diário (cron no host) com upload para um bucket S3 ou similar. Exemplo: `pg_dump -U postgres gestora_smart | gzip > backup_$(date +%Y%m%d).sql.gz`.
- **Sem quebrar nada** — é uma adição, não uma mudança.

**[BAIXO] Versão do compose (`version: "3.9"`) obsoleta**
- A especificação `version:` é ignorada nas versões modernas do Docker Compose (v2+), mas gera warning. Pode causar incompatibilidade com builds CI mais antigos.
- **Solução:** Remover a linha `version: "3.9"`. Sem risco.

---

## 6. Resumo de Prioridades

| Prioridade | Item | Arquivo | Impacto se explorado |
|---|---|---|---|
| 🔴 Alta | SECRET_KEY com default conhecido | `docker-compose.yml` | Qualquer pessoa pode forjar JWT de admin |
| 🔴 Alta | DB_PASSWORD com default conhecido | `docker-compose.yml` | Acesso ao banco se porta acessível |
| 🟡 Média | Cache Asaas não compartilhado (workers) | `asaas_client.py` | Status de pagamento desatualizado 30 min |
| 🟡 Média | Umbler síncrono bloqueia event loop | `umbler.py` | Lentidão durante picos de cobrança |
| 🟡 Média | Google Sheets síncrono bloqueia event loop | `google_sheets.py` | Lentidão ao abrir Controladoria |
| 🟡 Média | Sem backup automático do PostgreSQL | `docker-compose.yml` | Perda de dados em falha de disco |
| 🟢 Baixa | sync_boletos janela errada (ciclo rolante) | `asaas_client.py` | Sync de dez aparece vazio |
| 🟢 Baixa | Sem retry no Umbler | `umbler.py` | Falhas transitórias não são reprocessadas |
| 🟢 Baixa | Sem quota handling no Google Sheets | `google_sheets.py` | Erro 429 propagado ao usuário |

---

## 7. O que NÃO é risco (checado e está correto)

- Credenciais do Asaas, Umbler, Google Sheets e SMTP não estão hardcoded — todas em `system_settings` no banco
- `ANTHROPIC_API_KEY` é `Optional[str] = None` — sistema funciona sem ela
- Porta 5432 do Postgres só em `127.0.0.1` — não acessível pela internet
- Separação real de sandbox/produção no Asaas — chave de prod nunca usada em sandbox
- Token da Umbler não aparece em logs ou mensagens de erro
