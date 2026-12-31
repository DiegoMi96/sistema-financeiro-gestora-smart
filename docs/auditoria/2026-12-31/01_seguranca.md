# Auditoria — Segurança
**Data:** 2026-12-31  
**Escopo:** Autenticação, autorização, injeção, exposição de dados, configuração  
**Status:** Apenas leitura — nenhum arquivo foi alterado

---

## Resumo Executivo

A arquitetura de segurança está bem estruturada: JWT com `python-jose`, bcrypt para senhas, `require_permission()` granular, docs da API desabilitados em produção. Os endpoints públicos (organograma fotos, cadastro público, apresentação) são intencionais e corretamente separados. 

**Risco mais alto:** `SECRET_KEY` tem valor padrão no código. Se a variável de ambiente não estiver definida no servidor, qualquer pessoa que conheça o repositório pode forjar tokens JWT de administrador.

---

## Achados por Categoria

### 1. SECRET_KEY com Valor Padrão — 🔴 CRÍTICO

**Arquivo:** `backend/app/config.py:9`

```python
SECRET_KEY: str = "TROQUE-ESTA-CHAVE-EM-PRODUCAO"
```

**Risco:** Se o arquivo `.env` de produção não definir `SECRET_KEY`, o sistema usa essa string conhecida. Qualquer pessoa com acesso ao repositório pode criar um JWT válido com role=ADMIN, sem senha.

**Verificação necessária:** Confirmar que o `.env` de produção tem `SECRET_KEY` com valor aleatório seguro (mínimo 32 bytes).

**Proposta:** Adicionar validação no startup:
```python
@app.on_event("startup")
def _check_secret():
    if settings.SECRET_KEY == "TROQUE-ESTA-CHAVE-EM-PRODUCAO":
        raise RuntimeError("SECRET_KEY não foi configurada. Defina no .env de produção.")
```

---

### 2. JWT com Expiração de 8 Horas — 🟡 ATENÇÃO

**Arquivo:** `backend/app/config.py:13`

```python
ACCESS_TOKEN_EXPIRE_MINUTES: int = 480  # 8 horas
```

**Risco:** Token roubado (ex.: localStorage em XSS) é válido por 8 horas sem possibilidade de revogação (não há blacklist de tokens). Se um usuário é desativado, o token existente ainda funciona por até 8h.

**Verificação:** `get_current_user` em `auth.py:133` busca o usuário no banco a cada request (linha ~140: `db.query(User).filter(...).first()`). Se `is_active=False`, o token é rejeitado. ✅ Isso mitiga o risco de desativação.

**Proposta:** Apenas documentar o comportamento. Sem ação urgente.

---

### 3. Endpoints Públicos — 🔵 INFORMATIVO (Intencionais)

Três routers sem autenticação:
- `organograma_public_router` → `GET /organograma/photos/{filename}` — foto do organograma. Intencionalmente público (usado como `<img src>`).
- `cadastro_publico_router` → recebe formulário de link público. Intencionalmente público.
- `apresentacao_router` → Controladoria pública com token próprio. Intencionalmente público.

Todos intencionais. Verificar se `cadastro_publico.py` valida corretamente os dados de entrada.

---

### 4. SQL Injection — 🟢 SEM RISCO ENCONTRADO

Grep por f-strings com SQL: apenas um caso encontrado em `services/conferencia_ciclo.py:225`, que usa valores de `r.month` e `r.year` (integers do próprio banco, não input do usuário). Sem risco.

A maioria das queries usa `text()` com `:parametro` nomeados (SQLAlchemy parameterized queries). ✅

Exceção intencional em `main.py` (`_ensure_contestation_enums`): usa f-string para criar ENUMs com valores hardcoded no código. Sem risco (valores são literais do código, não input externo).

---

### 5. CORS — 🟢 BOM

**Arquivo:** `backend/app/main.py`

```python
allow_origins=[settings.FRONTEND_URL, "http://localhost:3000"]
```

CORS configurado apenas para o frontend do sistema. Não usa `allow_origins=["*"]`. ✅

---

### 6. Docs API em Produção — 🟢 BOM

```python
docs_url="/docs" if settings.DEBUG else None,
redoc_url="/redoc" if settings.DEBUG else None,
openapi_url="/openapi.json" if settings.DEBUG else None,
```

API docs desabilitados em produção (`DEBUG=False` por padrão). ✅

---

### 7. Senha do Admin — 🟢 BOM

`seed_admin()` em `main.py` gera senha aleatória (`secrets.token_urlsafe(18)`) se `GSM_ADMIN_PASSWORD` não estiver no ambiente. A senha gerada é exibida apenas no log do servidor uma vez. ✅

---

### 8. Rate Limiting nos Endpoints Críticos — 🟡 ATENÇÃO

Não há rate limiting em:
- `POST /auth/token` (login) — sem proteção contra brute force de senha
- `POST /billing/cycles/process` (upload de faturamento) — sem limite de tamanho/frequência
- `/cobranca/gerar` — tem cooldown de 10s (via advisory lock), suficiente

**Proposta:** Adicionar `slowapi` ou `fastapi-limiter` no endpoint de login:
```python
# 5 tentativas / minuto por IP
@limiter.limit("5/minute")
@router.post("/auth/token")
```
Sem urgência crítica (sistema interno), mas bom ter antes de expor para mais usuários.

---

### 9. Dados Sensíveis em Logs — 🟢 SEM RISCO EVIDENTE

Grep por `print(` e `logger.` nos routers principais: apenas mensagens de erro genéricas e status de operações. Nenhum CPF, e-mail ou token aparece em logs.

---

### 10. `is_active` não verificado em todos os endpoints — 🔵 INFORMATIVO

`get_current_user` verifica `user.is_active` ao decodificar o token. Mas se um usuário estiver ativo, qualquer endpoint que apenas verifica `role` não revalida `is_active` a cada chamada seguinte.

**Na prática:** `get_current_user` já faz `db.query(User)` a cada request, então `is_active=False` é detectado imediatamente. ✅

---

## Tabela de Prioridades

| # | Achado | Severidade | Ação |
|---|--------|-----------|------|
| 1 | SECRET_KEY com valor padrão | 🔴 Crítica | Verificar `.env` de produção IMEDIATAMENTE |
| 2 | Sem rate limit no login | 🟡 Média | Adicionar antes de ampliar acesso |
| 3 | JWT expira em 8h (sem revogação antecipada) | 🟡 Média | Já mitigado pelo check de `is_active` |
| 4 | Endpoints públicos | 🔵 Informativo | Intencionais, sem ação |

---

*Auditoria realizada em modo somente-leitura. Nenhum arquivo foi modificado.*
