# Auditoria — Segurança Geral (Cross-cutting)

**Data:** 2026-12-31  
**Escopo:** `main.py`, `config.py`, `docker-compose.yml`, `requirements.txt`, todos os routers públicos, SQL com f-strings

---

## RESUMO EXECUTIVO

| Severidade | Qtd |
|---|---|
| Alta | 1 |
| Média | 2 |
| Baixa | 3 |
| Info / Melhoria | 2 |

**Top 3 mais críticos:**
1. **SECRET_KEY e DB_PASSWORD têm valores default fracos** — se `.env` não for criado em produção, o sistema roda com chave JWT conhecida
2. **Sem headers de segurança HTTP** (X-Content-Type-Options, X-Frame-Options, CSP) — vulnerável a clickjacking e sniffing
3. **python-jose 3.3.0 tem CVE conhecida** (ECDSA key confusion) — mitigada no contexto atual por usar HS256, mas convém atualizar

---

## Achados Detalhados

---

### [ALTA] 1. SECRET_KEY e DB_PASSWORD com valores default fracos

**Arquivos:** `backend/app/config.py:14`, `docker-compose.yml`

**O que foi encontrado:**

Em `config.py`:
```python
SECRET_KEY: str = "TROQUE-ESTA-CHAVE-EM-PRODUCAO"
```

Em `docker-compose.yml`:
```yaml
POSTGRES_PASSWORD: ${DB_PASSWORD:-gestora2024}
SECRET_KEY: ${SECRET_KEY:-TROQUE-EM-PRODUCAO-USE-OPENSSL-RAND-HEX-32}
```

**Risco:** Se o arquivo `.env` não existir no servidor de produção, o sistema inicia com uma chave JWT conhecida (`TROQUE-EM-PRODUCAO-USE-OPENSSL-RAND-HEX-32`). Um atacante que conheça esse default pode forjar tokens JWT válidos e logar como qualquer usuário, incluindo admin.

A senha padrão do banco `gestora2024` é fraca e conhecida.

**Como verificar se está vulnerável em produção:**
```bash
# No servidor:
docker exec gestora_smart_backend env | grep SECRET_KEY
# Se retornar o default, está exposto
```

**Proposta de correção:**
1. Verificar que o `.env` de produção existe e tem `SECRET_KEY` e `DB_PASSWORD` com valores únicos e aleatórios
2. Adicionar validação no startup da aplicação — se `SECRET_KEY` for igual ao default, recusar iniciar:

```python
# em main.py, no startup_event ou lifespan:
if settings.SECRET_KEY in ("TROQUE-ESTA-CHAVE-EM-PRODUCAO", "TROQUE-EM-PRODUCAO-USE-OPENSSL-RAND-HEX-32"):
    raise RuntimeError("SECRET_KEY precisa ser configurada antes do deploy")
```

**Risco de quebrar:** Nenhum — só bloqueia start com valor inválido. Testar localmente: colocar uma chave real no `.env` antes de aplicar.

---

### [MÉDIA] 2. Sem headers de segurança HTTP

**Arquivo:** `backend/app/main.py`

**O que foi encontrado:**
O backend não adiciona headers de segurança padrão. O `apresentacao.py` (endpoint público) adiciona headers manualmente — mas o restante do sistema não:

```python
# apresentacao.py tem manualmente:
_HDR = {"Cache-Control": "no-store", "X-Robots-Tag": "noindex", "X-Content-Type-Options": "nosniff", ...}

# Mas main.py não adiciona headers globais:
# Ausentes: X-Content-Type-Options, X-Frame-Options, CSP, Strict-Transport-Security
```

**Risco:**
- Sem `X-Frame-Options: DENY`: o sistema pode ser embutido em um iframe em outro site (clickjacking)
- Sem `X-Content-Type-Options: nosniff`: o browser pode interpretar respostas como HTML/JS, abrindo XSS
- Sem `Strict-Transport-Security`: o browser pode cair em downgrade de HTTPS para HTTP

**Proposta de correção:**
Adicionar middleware de headers em `main.py`:

```python
from fastapi import Request

@app.middleware("http")
async def security_headers(request: Request, call_next):
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    return response
```

**Risco de quebrar:** Baixo. `X-Frame-Options: DENY` impede iframes — verificar se alguma parte do sistema usa iframe de si mesmo (a Controladoria usa iframe do sistema SMT, mas isso é domínio diferente e não seria afetado por esse header no backend da API). Testar após aplicar.

---

### [MÉDIA] 3. python-jose 3.3.0 tem CVE-2022-29217

**Arquivo:** `backend/requirements.txt`

**O que foi encontrado:**
```
python-jose[cryptography]==3.3.0
```

CVE-2022-29217: vulnerabilidade de key confusion em algoritmos ECDSA. Um atacante pode forjar tokens JWT se o servidor aceitar `ES256` ao invés de `HS256`.

**Mitigação atual:** O sistema usa `HS256` (simétrico) definido em `settings.ALGORITHM`. O `decode_token` em `security.py:29` passa `algorithms=[settings.ALGORITHM]` explicitamente, o que impede aceitar outros algoritmos.

**Risco real:** Baixo no contexto atual. Mas é boa prática manter a biblioteca atualizada.

**Proposta de correção:**
Verificar se existe versão mais recente:
```bash
pip index versions python-jose
```

Ou migrar para `PyJWT` (alternativa mais mantida):
```bash
pip install PyJWT
```

Atualizar em `requirements.txt` e `security.py` (mudança mínima na assinatura/verificação).

**Risco de quebrar:** Médio — mudança de biblioteca JWT invalida tokens existentes (sessões ativas são deslogadas). Planejar manutenção fora do horário de pico.

---

### [BAIXA] 4. Senha padrão do PostgreSQL em docker-compose

**Arquivo:** `docker-compose.yml`

**O que foi encontrado:**
```yaml
POSTGRES_PASSWORD: ${DB_PASSWORD:-gestora2024}
```

**Risco:** Se `.env` não definir `DB_PASSWORD`, o banco inicia com `gestora2024`. A porta está protegida (`127.0.0.1:5432:5432` — não exposta à internet, corretamente configurado). O risco é interno: alguém com acesso SSH ao servidor pode conectar ao banco com senha conhecida.

**Proposta de correção:**
Verificar que `.env` de produção tem `DB_PASSWORD` com senha forte. Adicionar à checklist de deploy.

---

### [BAIXA] 5. Endpoint público de cadastro de parceiros — sem CAPTCHA

**Arquivo:** `backend/app/routers/cadastro_publico.py`

**O que foi encontrado:**
O endpoint `POST /public/cadastro-parceiros` aceita cadastros sem login. Tem rate limit por IP (8/hora) e campo honeypot para bots, mas não tem CAPTCHA.

**O que está bem implementado:**
- `MAX_BODY_BYTES = 20_000` (limite de tamanho)
- Rate limit por IP (`MAX_POR_IP_POR_HORA = 8`)
- Sanitização HTML (remove `<`, `>`, chars de controle)
- Honeypot field para bots
- Validações de formato (CPF/CNPJ/e-mail com regex)

**Risco:** Um bot sofisticado (que trate o honeypot) pode cadastrar até 8 entradas/hora por IP. Baixo impacto porque os dados só são visíveis para usuários logados.

**Proposta (opcional):** Adicionar reCAPTCHA v3 (invisible) se houver abuso. Não urgente dado o contexto de uso interno.

---

### [BAIXA] 6. SQL com f-strings — análise completa

**Arquivos:** `billing.py`, `analyst.py`, `cobranca.py`, `previsibilidade.py`, `contestation.py`, `analyst_commission.py`

**O que foi encontrado:**
21 ocorrências de `text(f"...")` no backend. Análise de cada padrão:

**Padrão seguro (todos os casos encontrados):** As f-strings são usadas para compor a ESTRUTURA da query (JOINs, CTEs, colunas calculadas), não para interpolar valores do usuário. Valores do usuário sempre vão como bind params (`:param`).

Exemplos verificados:
- `billing.py:1130`: `search_filter` vai como `:search` nos params, nunca na f-string
- `analyst.py:815`: `_eff_due` é resultado de `effective_due_date_sql("due_date")` (função interna, não input externo)
- `auth.py:374`: `table` e `col` vêm de `_NULLABLE_USER_REFS` (lista hardcoded, não user input)

**Conclusão:** Nenhum SQL injection encontrado. O padrão está correto.

---

### [INFO] 7. Endpoints públicos bem implementados

**Arquivos:** `apresentacao.py`, `cadastro_publico.py`, `organograma_public_router`

**O que foi encontrado:**
- `apresentacao.py`: token com `secrets.compare_digest` (tempo constante, sem timing attack), whitelist de abas, cache 5min, headers de segurança manuais
- `cadastro_publico.py`: rate limit, sanitização, honeypot, validações
- `organograma_public_router`: só serve arquivos de imagem — sem exposição de dados

**Avaliação:** Implementação consciente de segurança nesses endpoints públicos.

---

### [INFO] 8. Sem passlib bcrypt pepper

**Arquivo:** `backend/app/core/security.py`

**O que foi encontrado:**
```python
pwd_context = CryptContext(schemes=["bcrypt"], deprecated="auto")
```

Bcrypt puro sem pepper (chave adicional secreta). Um vazamento do banco (dump de hashes) permite ataque de força bruta offline.

**Avaliação:** Aceitável para o contexto. Bcrypt com work factor padrão já é robusto. Adicionar pepper exigiria rotação de todas as senhas e mais complexidade operacional. Prioridade baixa.

---

## O que foi verificado e está OK

| Ponto | Status |
|---|---|
| PostgreSQL não exposto à internet (`127.0.0.1:5432`) | ✅ |
| Backend não exposto à internet (`127.0.0.1:8000`) | ✅ |
| CORS restrito a origens conhecidas | ✅ |
| SQL injection: todos os valores do usuário vão como `:param` | ✅ |
| Senhas com bcrypt | ✅ |
| Token JWT com expiração | ✅ |
| `decode_token` define `algorithms=` explicitamente (sem key confusion) | ✅ |
| Endpoint de apresentação com `secrets.compare_digest` | ✅ |
| Cadastro público com sanitização HTML e rate limit | ✅ |
| Soft delete (is_active) em vez de DELETE real para usuários | ✅ |
| Auditoria de criação/edição de usuários | ✅ |
| Dados sensíveis (chaves SMTP, Umbler, Asaas) em system_settings, mascarados na API | ✅ |

---

## Resumo de ações sugeridas

| Prioridade | Ação | Arquivo | Risco de quebrar |
|---|---|---|---|
| Alta | Verificar que `.env` de produção tem SECRET_KEY e DB_PASSWORD | docker-compose.yml | Nenhum |
| Alta | Adicionar startup check: recusar se SECRET_KEY for o default | main.py | Nenhum |
| Média | Adicionar middleware de headers de segurança | main.py | Baixo — testar iframe |
| Média | Atualizar python-jose ou migrar para PyJWT | requirements.txt | Médio — invalida sessões |
| Info | Verificar work factor do bcrypt (12+) | security.py | Nenhum |
