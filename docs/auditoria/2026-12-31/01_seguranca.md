# Auditoria — Segurança

Data: 31/12/2026 | Escopo: auth, CORS, secrets, SQL injection, permissões

---

## 🔴 SEG-01 — SECRET_KEY com valor padrão fraco em config.py

**Arquivo:** `backend/app/config.py:14`

```python
SECRET_KEY: str = "TROQUE-ESTA-CHAVE-EM-PRODUCAO"
```

**Problema:** Se a variável de ambiente `SECRET_KEY` não for definida no `.env` de produção, o sistema usa essa string literal como chave JWT. Qualquer pessoa que leia o código-fonte (repositório público, vazamento) consegue forjar tokens válidos e logar como qualquer usuário, incluindo admin.

**Verificar:** `ssh root@IP-DO-DO "grep SECRET_KEY /caminho/.env"` — confirmar que está definida.

**Solução proposta (risco: ZERO — só variável de ambiente):**
1. Confirmar que o `.env` de produção define `SECRET_KEY` com valor aleatório forte (≥32 chars).
2. Adicionar validação no startup: se `SECRET_KEY` for igual ao valor padrão, logar um aviso crítico ou recusar inicialização em modo produção.

```python
# config.py — adicionar no __init__ ou validator
@validator("SECRET_KEY")
def _check_secret(cls, v):
    if v == "TROQUE-ESTA-CHAVE-EM-PRODUCAO":
        import os
        if not os.getenv("DEBUG", "").lower() in ("1", "true"):
            raise ValueError("SECRET_KEY não pode ser o valor padrão em produção")
    return v
```

---

## 🟡 SEG-02 — CORS com allow_methods=["*"] e allow_headers=["*"]

**Arquivo:** `backend/app/main.py:271-272`

**Problema:** O backend aceita qualquer método HTTP e qualquer header de qualquer origem listada. Isso não é vulnerabilidade direta (a lista de origens é restrita), mas amplia a superfície de ataque desnecessariamente.

**Solução proposta (risco: BAIXO — mudança de configuração):**
```python
allow_methods=["GET", "POST", "PUT", "DELETE", "PATCH"],
allow_headers=["Authorization", "Content-Type", "Accept"],
```

---

## 🟡 SEG-03 — Sem rate limiting no endpoint de login

**Arquivo:** `backend/app/routers/auth.py` — `POST /auth/login`

**Problema:** O endpoint de login não tem rate limiting. Um atacante pode tentar senhas em brute-force sem impedimento, limitado apenas pela velocidade da rede. O bcrypt adiciona custo computacional (~0.3s/tentativa), mas ainda permite ~200 tentativas/min por IP.

**Solução proposta (risco: BAIXO — adicionar middleware):**
Instalar `slowapi` (já usado para outros fins na stack ou alternativa sem dependência extra):
```python
# routers/auth.py
from slowapi import Limiter
limiter = Limiter(key_func=get_remote_address)

@router.post("/auth/login")
@limiter.limit("5/minute")
async def login(request: Request, ...):
    ...
```

---

## 🔵 SEG-04 — Docs da API expostos sem controle de IP

**Arquivo:** `backend/app/main.py:260-263`

**Situação atual:** `/docs` e `/openapi.json` só ficam disponíveis em `DEBUG=True`. Em produção estão desabilitados — correto.

**Sugestão:** Manter assim. Apenas documentar que ativar `DEBUG=True` em produção (para troubleshooting) expõe o mapa completo da API. Adicionar um comentário no `.env.example` alertando isso.

---

## ✅ Pontos positivos confirmados

- Senhas usando `bcrypt` via passlib — correto
- JWT com `python-jose` — correto
- `PrivateRoute` no frontend verifica token + permissão antes de renderizar
- Endpoints sensíveis verificam `get_current_user` antes de executar
- Docs da API desabilitados em produção
- CORS com lista de origens explícita (não `*`)
- SQL com parâmetros vinculados (`:param`) — sem SQL injection nos campos de busca
- f-strings em SQL só com nomes de tabelas/colunas hardcoded (lista estática `_NULLABLE_USER_REFS`) — sem risco de injeção com dados do usuário
