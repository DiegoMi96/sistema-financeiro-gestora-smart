# Auditoria — Gestão de Acesso
**Data:** 2026-12-31  
**Auditor:** Sistema automatizado  
**Status:** Concluída  
**Arquivos analisados:**
- `backend/app/routers/auth.py`
- `backend/app/core/security.py`
- `backend/app/core/permissions.py`
- `backend/app/config.py`
- `frontend/src/pages/acessos/AcessosPage.jsx` (referenciado indiretamente)

---

## Resumo executivo

O módulo de Gestão de Acesso tem uma arquitetura de permissões bem projetada: isolamento de gestores de área implementado e validado em todos os endpoints CRUD de usuários, bcrypt para senhas, hash jamais retornado pela API, trilha de auditoria em todas as ações sensíveis. Contudo, há um achado crítico que pode comprometer toda a autenticação do sistema caso a variável de ambiente `SECRET_KEY` não esteja configurada em produção: o valor padrão em código-fonte é uma string trivial. Dois achados importantes complementares: ausência de rate limiting no login e ausência de política mínima de senha.

---

## Achados

### 🔴 Crítico — SECRET_KEY com valor padrão inseguro em código-fonte

**Arquivo:** `backend/app/config.py`, linha 14

```python
SECRET_KEY: str = "TROQUE-ESTA-CHAVE-EM-PRODUCAO"
```

Se a variável de ambiente `SECRET_KEY` não estiver configurada no `.env` ou no ambiente Docker em produção, o sistema usará essa string literal para assinar todos os JWTs. Qualquer pessoa com acesso ao código-fonte (GitHub, contêiner) pode forjar um token válido para qualquer `user_id` e qualquer `role`, incluindo `admin`, sem conhecer nenhuma senha.

**Impacto:** acesso total ao sistema, incluindo download de dados financeiros, criação de usuários admin, exportação de dados de 3.000 clientes. Comprometimento completo.

**Verificação necessária imediatamente:** confirmar que o `.env` em produção (DigitalOcean) contém `SECRET_KEY` com valor aleatório longo (mínimo 32 bytes, idealmente gerado com `secrets.token_hex(32)`).

**Mitigação adicional (sem alterar código agora):** adicionar uma checagem no startup para recusar a chave padrão em `DEBUG=False`:
```python
# Em main.py, antes de subir o servidor:
if not settings.DEBUG and settings.SECRET_KEY == "TROQUE-ESTA-CHAVE-EM-PRODUCAO":
    raise RuntimeError("SECRET_KEY não configurada em produção")
```

---

### 🟡 Importante — Sem rate limiting no endpoint de login

**Arquivo:** `backend/app/routers/auth.py`, linhas 161–181  
**Rota:** `POST /auth/login`

O endpoint não tem nenhuma limitação de tentativas por IP ou por usuário. Um atacante pode tentar milhares de senhas por segundo contra qualquer conta conhecida (e-mails são retornados em erro de login sem distinção entre "usuário não existe" e "senha errada" — a mensagem genérica "Email ou senha incorretos" já é correta, mas sem throttling o brute force ainda é viável).

**Recomendação:** implementar rate limiting via middleware (ex.: `slowapi` ou limitação no nginx/proxy) com bloqueio temporário após N tentativas falhas consecutivas (ex.: 10 tentativas em 1 minuto por IP).

---

### 🟡 Importante — Sem política mínima de senha

**Arquivo:** `backend/app/routers/auth.py`  
**Schemas afetados:** `UserCreate` (linha 42-50) e `PasswordChange` (linhas 63-65)

Os campos `password` e `new_password` são tipados como `str` sem `min_length`, `max_length` ou validação de complexidade. O Pydantic aceita a string vazia `""` como senha válida.

**Impacto:** usuários podem ser criados ou ter senhas alteradas para valores triviais como `"1"`, `"a"` ou `""`, tornando suas contas vulneráveis a brute force mesmo com boas práticas de hash (bcrypt).

**Correção sugerida:** nos schemas, substituir `password=(str, ...)` por `password=(str, Field(min_length=8))` e adicionar um validador de complexidade mínima.

---

### 🟡 Importante — Token com expiração de 8 horas para sistema financeiro

**Arquivo:** `backend/app/config.py`, linha 16

```python
ACCESS_TOKEN_EXPIRE_MINUTES: int = 480   # 8 horas
```

Tokens JWT são stateless — um token roubado (ex.: via XSS, log, proxy) permanece válido por 8 horas. Para um sistema com dados financeiros sensíveis (valores de faturamento, CNPJ de ~3.000 clientes), o padrão de mercado é 1–2 horas com renovação silenciosa via refresh token.

**Nota:** a verificação de `is_active == True` em `get_current_user` (linha 150) permite invalidar sessões imediatamente ao desativar o usuário, o que mitiga parcialmente o risco.

---

### 🟢 Melhoria — Código morto em `delete_user_permanently`

**Arquivo:** `backend/app/routers/auth.py`, linha 393

```python
    return {"message": "Usuário excluído definitivamente"}
    return {"message": "Usuário desativado"}   # ← NUNCA EXECUTADO
```

A linha 393 é código morto — nunca será alcançada. Embora inofensiva, é um resíduo de edição que confunde a leitura e pode causar surpresa em futuras manutenções.

---

### 🟢 Melhoria — `datetime.utcnow()` deprecated no Python 3.12

**Arquivo:** `backend/app/core/security.py`, linha 21

```python
expire = datetime.utcnow() + (expires_delta or timedelta(minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES))
```

`datetime.utcnow()` está deprecated desde Python 3.12 (emite `DeprecationWarning`). Substituir por `datetime.now(timezone.utc)`. Já existe o padrão correto no restante do projeto (ex.: `organograma.py` usa `datetime.now(timezone.utc)`).

---

## Pontos positivos

- **bcrypt para senhas:** `security.py` usa `passlib.CryptContext(schemes=["bcrypt"])` — algoritmo correto e resistente a ataques de força bruta por GPU. O hash é salted automaticamente.
- **Hash NUNCA retornado pela API:** a função `user_to_dict()` (linhas 80–126) não inclui `hashed_password` em nenhum cenário. O campo existe no modelo ORM mas é omitido em todas as respostas.
- **Isolamento de gestores de área implementado e consistente:** todos os 5 endpoints CRUD de usuários (`list`, `create`, `update`, `deactivate`, `delete_permanent`) verificam `get_manager_scope()` + `target_in_scope()`. O `update_user` verifica tanto o role ATUAL do alvo quanto o NOVO role sendo atribuído (linhas 273–279), impedindo que um gestor "mova" um usuário para fora ou para dentro de sua área.
- **Gestor de área não pode criar/editar outro gestor:** `target_in_scope()` exige `tier == "analista"` (linha 786), bloqueando automaticamente qualquer tentativa de um gestor de área criar ou editar `ADMIN` ou `GESTOR`.
- **Trilha de auditoria:** `AuditLog` é criado em login (`auth.login`), criação (`user.create`), edição (`user.update`) e exclusão definitiva (`user.delete_permanent`). A exclusão permanente preserva os logs de auditoria anteriores (audit_logs SET NULL via `_NULLABLE_USER_REFS`).
- **Proteção contra auto-exclusão/auto-desativação:** linhas 314 e 362 verificam `user_id == current_user.id` e retornam 400.
- **`is_active` verificado em cada request:** `get_current_user` (linha 150) filtra `User.is_active == True` — desativar um usuário invalida todos os tokens existentes na próxima requisição, sem necessidade de lista de tokens revogados.
- **Verificação de email duplicado:** em criação (linha 233) e edição (linha 281–283), verificando contra outros usuários, não apenas o próprio.
- **SSO da Controladoria valida permissão:** `GET /auth/controladoria-url` (linha 403) verifica `can_view_controladoria` antes de gerar a URL SSO, e constrói a lista de abas permitidas individualmente.

---

## Pendências conhecidas

- Confirmar que `SECRET_KEY` em produção (DigitalOcean) está configurada como variável de ambiente com valor aleatório — este é o ponto mais crítico.
- Avaliar redução do `ACCESS_TOKEN_EXPIRE_MINUTES` ou implementar refresh tokens para sessões de longa duração.
- Implementar rate limiting no login (preferencialmente no nginx antes do FastAPI).
- Adicionar `min_length=8` (ou maior) nos schemas de criação e alteração de senha.
- Não foi localizado o arquivo `docs/tecnica/08_gestao_acessos.md` — documentação técnica do módulo ausente.
