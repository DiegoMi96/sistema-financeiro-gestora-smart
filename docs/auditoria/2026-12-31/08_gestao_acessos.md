# Auditoria de Segurança — Gestão de Acessos
**Data:** 2026-12-31  
**Escopo:** Autenticação, Autorização e Gestão de Usuários  
**Modo:** READ-ONLY — nenhum arquivo foi alterado  
**Auditor:** Claude Sonnet 4.6 (sessão automatizada)

---

## Resumo Executivo

O módulo de Gestão de Acessos do Gestora Smart apresenta uma arquitetura geral sólida: bcrypt para hashing de senha, verificação do usuário ativo em cada requisição, auditoria de login, proteção granular por permissão nos endpoints críticos, e endpoints públicos intencionais bem delimitados. A evolução recente (08/08/2026 → 31/12/2026) corrigiu vários furos anteriores.

**Porém três riscos remanescentes merecem ação imediata:**

1. **Chave JWT com valor padrão conhecido em código** — se o ambiente de produção não sobrescrever `SECRET_KEY` via `.env`, qualquer pessoa pode forjar tokens de administrador.
2. **Sem rate limiting no endpoint de login** — força bruta desimpedida; sem lockout, sem throttling, sem CAPTCHA.
3. **Token JWT em `localStorage`** — exposição imediata em qualquer XSS.

Os demais achados são de severidade Média ou Baixa e não comprometem o sistema de forma crítica isoladamente, mas potencializam os riscos acima.

---

## Arquivos Auditados

| Arquivo | Linhas lidas | Propósito |
|---|---|---|
| `backend/app/core/security.py` | 32 | JWT, bcrypt |
| `backend/app/core/permissions.py` | 884 | Sistema de permissões |
| `backend/app/routers/auth.py` | 424 | Login, CRUD de usuários |
| `backend/app/main.py` | 407 | Entry point, seed admin, CORS |
| `backend/app/config.py` | 36 | Variáveis de ambiente, defaults |
| `frontend/src/contexts/AuthContext.jsx` | 45 | Estado de autenticação global |
| `frontend/src/App.jsx` | 237 | Roteamento + proteção de rotas |
| `backend/app/routers/billing.py` | grep parcial | Cobertura de auth |
| `backend/app/routers/clients.py` | grep parcial | Cobertura de auth |
| `backend/app/routers/organograma.py` | grep parcial | Cobertura de auth |
| `backend/app/routers/dashboard.py` | grep parcial | Cobertura de auth |
| `backend/app/routers/analyst.py` | grep parcial | Cobertura de auth |
| `backend/app/routers/settings.py` | parcial | PUT /settings autorização |
| `backend/app/routers/cadastro_publico.py` | 50 linhas | Endpoint público |
| `backend/app/routers/apresentacao.py` | 50 linhas | Endpoint público |

---

## Achados

---

### ACHADO 01 — Chave JWT com valor padrão hardcoded

**Severidade:** CRÍTICA  
**Arquivo:** `backend/app/config.py:9`

```python
SECRET_KEY: str = "TROQUE-ESTA-CHAVE-EM-PRODUCAO"
```

**Situação:** A chave secreta usada para assinar todos os tokens JWT tem um valor padrão explícito e público no código-fonte. Se o arquivo `.env` em produção não definir `SECRET_KEY`, o sistema funciona com esse valor conhecido — e qualquer atacante pode forjar tokens válidos de qualquer usuário, incluindo Admin.

**Impacto:** Comprometimento total da autenticação. Um atacante pode criar um JWT com `{"sub": "1", "role": "admin"}`, assinar com a chave pública padrão e ter acesso irrestrito ao sistema sem credencial alguma.

**Proposta:** 
1. Verificar IMEDIATAMENTE no servidor de produção se `SECRET_KEY` está definido no `.env`.
2. Adicionar startup check que aborte se a chave for o valor padrão:
```python
if settings.SECRET_KEY == "TROQUE-ESTA-CHAVE-EM-PRODUCAO":
    raise RuntimeError("SECRET_KEY não configurada. Defina em .env antes de iniciar em produção.")
```
3. Usar `secrets.token_hex(32)` para gerar uma chave de 256 bits.

---

### ACHADO 02 — Sem rate limiting no endpoint de login

**Severidade:** ALTA  
**Arquivo:** `backend/app/routers/auth.py:161-181`

**Situação:** O endpoint `POST /auth/login` não possui nenhum mecanismo de limitação de tentativas: sem throttling por IP, sem lockout de conta após N falhas, sem CAPTCHA, sem delay progressivo. Testado com `grep -n "rate.limit\|slowapi\|RateLimiter\|brute\|tentativas\|limitar\|limite"` — resultado vazio.

**Impacto:** Um atacante pode realizar ataques de dicionário/força bruta contra qualquer conta sem obstáculo técnico. Com senhas fracas ou padrões, o sucesso é questão de tempo.

**Proposta:**
- Instalar `slowapi` (biblioteca de rate limiting para FastAPI/Starlette) e limitar o endpoint de login a, por exemplo, 10 tentativas/minuto por IP.
- Registrar falhas de autenticação no `AuditLog` (atualmente só logins bem-sucedidos são registrados).
- Considerar lockout temporário após 5 tentativas falhas consecutivas para o mesmo e-mail.

---

### ACHADO 03 — Token JWT armazenado em `localStorage`

**Severidade:** ALTA  
**Arquivo:** `frontend/src/contexts/AuthContext.jsx:11,24`

```javascript
localStorage.setItem('token', r.data.access_token)
// ...
const token = localStorage.getItem('token')
```

**Situação:** O token JWT de acesso é persistido no `localStorage` do navegador. `localStorage` é acessível a qualquer JavaScript executado na origem — incluindo scripts injetados por XSS.

**Impacto:** Um XSS em qualquer parte da aplicação front-end (seja no próprio código, em dependências npm comprometidas, ou em dados de usuário renderizados sem escape adequado) pode exfiltrar o token e conceder ao atacante sessão válida por até 8 horas sem o usuário saber.

**Proposta:**
- Migrar para cookies `HttpOnly; Secure; SameSite=Strict`. Cookies com `HttpOnly` são inacessíveis ao JavaScript.
- O backend passaria a ler o token do cookie em vez do header `Authorization`.
- Alternativa de menor impacto: usar `sessionStorage` (apagado ao fechar a aba) com renovação silenciosa via cookie `HttpOnly` para o refresh token.

---

### ACHADO 04 — Sem refresh token; expiração de 8h sem renovação silenciosa

**Severidade:** MÉDIA  
**Arquivo:** `backend/app/config.py:16` / `backend/app/core/security.py:18-25`

```python
ACCESS_TOKEN_EXPIRE_MINUTES: int = 480   # 8 horas
```

**Situação:** O sistema usa apenas um access token com expiração de 8 horas. Não há refresh token nem mecanismo de renovação silenciosa. Quando o token expira, o usuário é deslogado abruptamente (qualquer requisição retorna 401 e o `AuthContext` limpa o estado).

**Impacto:** 
- Usuários que trabalham longas jornadas perdem dados não salvos ao tentar uma ação após expirar o token.
- O token de 8h, combinado com o `localStorage`, estende a janela de exposição em caso de XSS.

**Proposta:**
- Implementar refresh token com expiração mais longa (ex. 7 dias), armazenado em cookie `HttpOnly`.
- O access token pode ter expiração menor (15-30 minutos).
- O front-end detecta 401 e tenta renovar silenciosamente via endpoint `POST /auth/refresh`.

---

### ACHADO 05 — Sem validação de complexidade de senha

**Severidade:** MÉDIA  
**Arquivo:** `backend/app/routers/auth.py:46,64-65`

```python
password=(str, ...),     # UserCreate — sem validação
new_password: str        # PasswordChange — sem validação
```

**Situação:** A API aceita qualquer string como senha — incluindo `"1"`, `"a"`, `""` (string vazia seria rejeitada pelo Pydantic `str` não-nulo, mas `"1"` seria aceita). Não há validação de comprimento mínimo, nem exigência de caracteres especiais.

**Impacto:** Administradores e gestores de área podem criar usuários com senhas fracas, e usuários podem alterar para senhas triviais. Combinado com a falta de rate limiting (Achado 02), facilita a força bruta.

**Proposta:**
- Adicionar validador Pydantic na criação e troca de senha:
  - Mínimo 8 caracteres.
  - Pelo menos 1 número e 1 letra.
  - Rejeitar senhas na lista das 100 mais comuns.

---

### ACHADO 06 — Sem headers de segurança HTTP no app principal

**Severidade:** MÉDIA  
**Arquivo:** `backend/app/main.py:267-273`

**Situação:** O `main.py` adiciona apenas o `CORSMiddleware`. Não há headers de segurança padrão como:
- `X-Frame-Options: DENY` (proteção contra clickjacking)
- `X-Content-Type-Options: nosniff`
- `Content-Security-Policy` (mitigação de XSS)
- `Strict-Transport-Security` (força HTTPS)
- `Referrer-Policy: no-referrer`

Observação: o router `apresentacao.py` adiciona esses headers corretamente nos seus endpoints — porém a proteção não se aplica ao restante da API.

**Impacto:** Sem CSP, scripts injetados via XSS executam livremente. Sem X-Frame-Options, a aplicação pode ser embutida em iframe de outro domínio (ataque de clickjacking). Sem HSTS, conexões HTTP podem ser interceptadas.

**Proposta:**
- Adicionar middleware de segurança de headers:
```python
from starlette.middleware.base import BaseHTTPMiddleware

class SecurityHeadersMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request, call_next):
        response = await call_next(request)
        response.headers["X-Frame-Options"] = "DENY"
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
        response.headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains"
        return response
```
- CSP deve ser configurada com cuidado (a Controladoria usa iframe de domínio próprio).

---

### ACHADO 07 — `int(user_id)` em `get_current_user` pode causar HTTP 500

**Severidade:** MÉDIA  
**Arquivo:** `backend/app/routers/auth.py:150`

```python
user = db.query(User).filter(User.id == int(user_id), ...).first()
```

**Situação:** Se o payload JWT contiver um `sub` que não seja um inteiro válido (ex.: um token adulterado com `"sub": "admin"`), `int(user_id)` lança `ValueError` não capturado, resultando em HTTP 500 em vez de 401.

**Impacto:** Vazamento de informação de que o payload foi processado até esse ponto; comportamento inesperado nos logs; dependendo da configuração do nginx/proxy, pode expor traceback.

**Proposta:**
```python
try:
    uid = int(user_id)
except (ValueError, TypeError):
    raise credentials_exception
user = db.query(User).filter(User.id == uid, User.is_active == True).first()
```

---

### ACHADO 08 — Algoritmo JWT HS256 (simétrico)

**Severidade:** BAIXA  
**Arquivo:** `backend/app/config.py:17`

```python
ALGORITHM: str = "HS256"
```

**Situação:** O sistema usa HS256, algoritmo de chave simétrica — a mesma chave assina e verifica. Em arquitetura monolítica (um único serviço backend), isso é prática comum e aceitável. O risco aumentaria se houvesse múltiplos serviços que precisassem verificar tokens — nesse cenário, compartilhar a chave secreta é problemático.

**Impacto:** Baixo, dado o contexto atual.

**Proposta:** Sem ação imediata necessária. Documentar que a migração para RS256 seria necessária caso outros serviços passem a consumir a API diretamente com verificação local de tokens.

---

### ACHADO 09 — `role` incluído no payload JWT (campo desnecessário)

**Severidade:** BAIXA  
**Arquivo:** `backend/app/routers/auth.py:175`

```python
token = create_access_token({"sub": str(user.id), "role": user.role})
```

**Situação:** O campo `role` é incluído no payload do JWT, mas o código de autorização nunca o usa para decisões — `get_current_user` sempre re-consulta o usuário no banco e verifica permissões a partir do objeto ORM. O campo é redundante.

**Impacto:** Baixo. O payload JWT não é criptografado (apenas assinado), então qualquer pessoa com o token pode ler o `role`. Isso vaza o perfil do usuário para o cliente, mas não abre vetores de escalada de privilégio.

**Proposta:** Remover o campo `role` do payload JWT para minimizar exposição. Mantê-lo só se houver plano de usar em algum middleware sem acesso ao banco.

---

### ACHADO 10 — `/controladoria-url` passa SSO key como query parameter

**Severidade:** BAIXA  
**Arquivo:** `backend/app/routers/auth.py:421`

```python
url = f"https://dashboard.gestorasmart.com.br/sso?key={sso_key}"
```

**Situação:** A chave SSO da Controladoria é incluída como query parameter na URL. Query parameters podem aparecer em logs de servidor nginx/proxy, histórico do navegador, e headers `Referer` em requisições subsequentes.

**Impacto:** Se o log do nginx estiver acessível a terceiros (ex.: serviço de monitoramento), ou se o link SSO for compartilhado, a chave estaria exposta. A chave é limitada ao acesso da Controladoria (somente leitura), então o impacto é contido.

**Proposta:** Passar o token via corpo de formulário POST ou cookie de curta duração (`SameSite=None; Secure; Max-Age=30`) em vez de query string. Se mantida na URL, garantir que os logs do nginx mascarem o parâmetro `key`.

---

### ACHADO 11 — Permissão `can_view_ctrl_balanco` referenciada mas não declarada

**Severidade:** BAIXA (funcionalidade, não segurança)  
**Arquivo:** `backend/app/routers/auth.py:416`

```python
"balanco": "can_view_ctrl_balanco",
```

**Situação:** A permissão `can_view_ctrl_balanco` é usada no endpoint `GET /auth/controladoria-url` mas não está declarada em `ALL_PERMISSIONS` em `permissions.py`. Isso significa que a aba "balanco" nunca aparece em `allowed_tabs` — independentemente do perfil do usuário.

**Impacto:** Funcional (aba Balanço da Controladoria nunca autorizada no SSO), não de segurança.

**Proposta:** Adicionar `"can_view_ctrl_balanco"` a `ALL_PERMISSIONS` em `permissions.py` e criar as colunas no modelo User / migration, seguindo o padrão das demais permissões de Controladoria.

---

### ACHADO 12 — `/settings` GET acessível a qualquer usuário autenticado

**Severidade:** MUITO BAIXA  
**Arquivo:** `backend/app/routers/settings.py:110-148`

**Situação:** O endpoint `GET /settings` retorna dados de configuração do sistema (URL do Asaas, chaves mascaradas, dados da empresa) a qualquer usuário autenticado — não há verificação de `can_view_configuracoes`. As chaves sensíveis (Asaas API key, tokens de e-mail, etc.) são mascaradas com `•••`, mas os metadados (URL do Asaas, nome/CNPJ da empresa, configurações de cálculo) são expostos.

**Impacto:** Um analista com acesso mínimo pode ver parâmetros internos de configuração. Os dados mascarados não vazam segredos.

**Proposta:** Considerar adicionar `Depends(require_permission("can_view_configuracoes"))` ao `GET /settings` para limitar ao perfil que legitimamente gerencia configurações.

---

## Pontos Verificados Sem Achado (Positivos)

| Item | Resultado |
|---|---|
| **bcrypt para hashing de senha** | Correto. `CryptContext(schemes=["bcrypt"])` com rounds padrão (~12). |
| **Verificação de usuário ativo no token** | `User.is_active == True` em `get_current_user` — desativados são bloqueados imediatamente. |
| **Auditoria de login** | `AuditLog` criado em login bem-sucedido. |
| **Seed admin com senha aleatória** | Senha gerada com `secrets.token_urlsafe(18)` se `GSM_ADMIN_PASSWORD` ausente. Impressa no log apenas uma vez. |
| **Docs desabilitados em produção** | `docs_url=None` quando `DEBUG=False`. |
| **CORS restrito** | `allow_origins=[settings.FRONTEND_URL, "http://localhost:3000"]` — sem `*`. |
| **Rota `/clientes` protegida por dupla permissão** | `can_view_faturamento` + `can_view_fat_clientes` no nível do router. |
| **Router `organograma` exige login** | `dependencies=[Depends(get_current_user)]` no router. |
| **Endpoints de escrita com permissões granulares** | `require_permission("can_approve_billing")`, `can_create_adjustment`, etc. nos endpoints corretos. |
| **Gestor de Área com escopo restrito** | `get_manager_scope` + `target_in_scope` verificados em create/update/delete de usuário. |
| **Endpoint público `cadastro_publico`** | Rate limit por IP (8/hora), sanitização HTML, honeypot anti-bot, limite de tamanho do corpo. |
| **Endpoint público `apresentacao`** | Token com comparação `secrets.compare_digest` (tempo constante), cache 5min, lista branca de abas. |
| **SQL injection** | Endpoints usam SQLAlchemy ORM ou `text()` com parâmetros — sem concatenação direta. |
| **Senhas nunca logadas em texto puro** | Sem `print`, `logger` ou `AuditLog` contendo `password`/`senha` em texto puro. |
| **Escalonamento de privilégio via API bloqueado** | `create_user` verifica `scope is not None and not target_in_scope` antes de criar. |
| **Admin não pode ser desativado por si mesmo** | `user_id == current_user.id` → 400 em `deactivate_user` e `delete_user_permanently`. |

---

## Tabela de Priorização

| # | Título | Severidade | Ação |
|---|---|---|---|
| 01 | Chave JWT hardcoded | CRÍTICA | Verificar em produção IMEDIATAMENTE |
| 02 | Sem rate limiting no login | ALTA | Instalar `slowapi` + lockout |
| 03 | Token em `localStorage` | ALTA | Migrar para cookie HttpOnly |
| 04 | Sem refresh token | MÉDIA | Implementar refresh token |
| 05 | Sem validação de complexidade de senha | MÉDIA | Validador Pydantic |
| 06 | Sem headers de segurança HTTP | MÉDIA | Adicionar middleware |
| 07 | `int(user_id)` sem try-except | MÉDIA | Try-except em `get_current_user` |
| 08 | HS256 simétrico | BAIXA | Sem ação imediata |
| 09 | `role` desnecessário no JWT | BAIXA | Remover campo |
| 10 | SSO key em query string | BAIXA | Usar POST ou cookie temporário |
| 11 | `can_view_ctrl_balanco` não declarada | BAIXA | Adicionar à `ALL_PERMISSIONS` |
| 12 | GET /settings para todos | MUITO BAIXA | Adicionar `can_view_configuracoes` |

---

## Conclusão

A base de segurança do sistema é funcional: bcrypt, auditoria, escopo de gestores de área, endpoints públicos com proteções adequadas e docs da API desabilitados em produção. A evolução desde a auditoria de agosto/2026 foi positiva (correção do bug `permission:null` em faturamento, permissões granulares, escopo de gestor de área).

**O risco mais urgente é o ACHADO 01**: se a `SECRET_KEY` em produção for o valor padrão do código, toda a segurança do sistema — independentemente das demais correções — pode ser contornada por qualquer pessoa com conhecimento do código-fonte. Esta verificação deve ser feita antes de qualquer outra ação.

Os Achados 02 e 03 (rate limiting e localStorage) são os de maior impacto operacional após o 01, pois abrem vetores de ataque práticos sem pré-requisito de acesso ao servidor.

---

*Auditoria read-only — nenhum arquivo foi modificado. Baseada na leitura estática do código-fonte em 2026-12-31.*
