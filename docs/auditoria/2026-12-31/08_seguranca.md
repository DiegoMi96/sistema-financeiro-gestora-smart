# Auditoria — Segurança Transversal
**Data:** 2026-12-31
**Auditor:** Sistema automatizado (read-only)
**Status:** Concluída

---

## Resumo executivo

O sistema apresenta uma postura de segurança razoável para um sistema interno B2B, com autenticação JWT implementada corretamente, permissões granulares bem estruturadas, endpoints públicos intencionais protegidos adequadamente, e banco de dados não exposto à internet. Os achados mais graves são a ausência de rate limiting no login (risco imediato de brute force), token JWT armazenado em localStorage (risco XSS), e chaves-padrão fracas em docker-compose.yml que podem virar produção por acidente.

---

## Achados

### 🔴 Crítico

#### C1 — Sem rate limiting no endpoint de login
**Arquivo:** `backend/app/routers/auth.py`, linha 161 (`POST /auth/login`)
**Descrição:** O endpoint de login não tem nenhuma proteção contra tentativas repetidas. Um atacante pode fazer milhares de tentativas de senha por segundo sem qualquer bloqueio, atraso ou CAPTCHA.
**Impacto:** Brute force total contra qualquer conta do sistema. Com dados financeiros de ~3.000 clientes e integração com Asaas e banco (Itaú), uma conta admin comprometida é catastrófica.
**Correção sugerida:** Adicionar `slowapi` (FastAPI-compatible) com limite de 5 tentativas por IP por minuto no `/auth/login`. Bloquear temporariamente o IP ou a conta após N falhas consecutivas.

#### C2 — Token JWT armazenado em localStorage
**Arquivo:** `frontend/src/services/api.js`, linha 9 (`localStorage.getItem('token')`)
**Descrição:** O token de autenticação é guardado em `localStorage`, que é acessível a qualquer script JavaScript na página. Se uma vulnerabilidade XSS for explorada (em qualquer parte do sistema ou dependência), o token pode ser roubado e usado para impersonar o usuário indefinidamente até a expiração de 8h.
**Impacto:** Comprometimento total de sessão via XSS. Com 8h de validade do token e dados financeiros sensíveis, o impacto é alto.
**Correção sugerida:** Migrar para cookies `HttpOnly; Secure; SameSite=Strict`. O backend passa a emitir o token como cookie no login e o frontend para de enviar o header `Authorization` manualmente (o cookie vai automaticamente).

---

### 🟡 Importante

#### I1 — Chave secreta padrão fraca hardcoded em múltiplos pontos
**Arquivos:**
- `backend/app/config.py`, linha 14: `SECRET_KEY: str = "TROQUE-ESTA-CHAVE-EM-PRODUCAO"`
- `docker-compose.yml`, linha 41: `SECRET_KEY: ${SECRET_KEY:-TROQUE-EM-PRODUCAO-USE-OPENSSL-RAND-HEX-32}`
- `.env.example`, linha 6: `SECRET_KEY=TROQUE-EM-PRODUCAO-USE-OPENSSL-RAND-HEX-32`

**Descrição:** Se um deploy for feito sem o `.env` configurado, o sistema sobe com uma chave JWT pública e conhecida. Qualquer pessoa com o código-fonte pode assinar tokens válidos.
**Mitigação atual:** O `.env` real (270 bytes, gerado em 01/08/2026) contém uma chave forte de 64 hex chars. O `.gitignore` exclui `.env`.
**Risco residual:** Se o `.env` faltar no servidor (ex.: nova VM, disaster recovery), o sistema sobe com a chave padrão sem aviso explícito. O `seed_admin` só avisa se a senha do admin está fraca — a chave JWT não tem alerta equivalente.
**Correção sugerida:** Adicionar verificação no startup que interrompe o boot se `SECRET_KEY` for igual ao valor padrão e `DEBUG=false`.

#### I2 — Senha padrão do PostgreSQL hardcoded no docker-compose
**Arquivo:** `docker-compose.yml`, linha 12: `POSTGRES_PASSWORD: ${DB_PASSWORD:-gestora2024}`
**Descrição:** Se o `.env` não definir `DB_PASSWORD`, o banco sobe com a senha `gestora2024`. A mesma senha está no `.env.example`. O `.env` real usa a mesma senha (`gestora2024` aparece na URL `GUARDIAO_DATABASE_URL` do arquivo local).
**Impacto:** Senha do banco fraca e conhecida. Embora o PostgreSQL não esteja exposto externamente (porta `127.0.0.1:5432`), qualquer processo no servidor consegue conectar.
**Correção sugerida:** Mudar a senha do banco em produção para algo forte e único, diferente do exemplo.

#### I3 — CORS aceita `http://localhost:3000` hardcoded em produção
**Arquivo:** `backend/app/main.py`, linha 269
```python
allow_origins=[settings.FRONTEND_URL, "http://localhost:3000"],
```
**Descrição:** Em produção, o backend aceita requisições cross-origin originadas de `http://localhost:3000` além do domínio real. Isso significa que qualquer script rodando localmente no servidor (ou em um browser de alguém apontando para o servidor via proxy) pode fazer requests autenticados ao backend.
**Impacto:** Baixo em produção normal, mas viola o princípio de least privilege no CORS.
**Correção sugerida:** Remover o `http://localhost:3000` hardcoded. Usar apenas `settings.FRONTEND_URL`. Em desenvolvimento, o `.env` configura `FRONTEND_URL=http://localhost:3000`.

#### I4 — Headers HTTP de segurança ausentes
**Arquivos:** `frontend/nginx.conf` (nginx do container frontend) e `backend/app/main.py`
**Descrição:** Nenhum dos dois pontos de entrada do sistema emite os headers de segurança padrão:
- `Content-Security-Policy` — ausente (permite inline scripts, XSS mais fácil)
- `X-Frame-Options` — ausente (permite clickjacking)
- `Strict-Transport-Security` (HSTS) — ausente no nginx do container (embora o Cloudflare possa adicionar)
- `Referrer-Policy` — ausente (apenas o router de apresentação pública o define)
- `Permissions-Policy` — ausente

**Exceção parcial:** O router `apresentacao.py` adiciona corretamente `X-Content-Type-Options`, `X-Robots-Tag` e `Referrer-Policy` para a rota pública. O resto do sistema não tem esses headers.
**Correção sugerida:** Adicionar `SecurityHeadersMiddleware` no FastAPI (ou via nginx de produção) com pelo menos `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, e um CSP básico.

#### I5 — Upload de arquivos sem validação de tipo de conteúdo
**Arquivo:** `backend/app/routers/billing.py`, linhas 339-346 e 1726-1727
**Descrição:** O endpoint `POST /billing/cycles/process` aceita múltiplos `UploadFile` sem verificar `content_type`. A única validação encontrada é verificação de extensão (`.xlsx`, `.xls`) em um caso específico (linha 1726). Arquivos maliciosos com extensão `.xlsx` mas conteúdo diferente podem ser processados pelo `pandas`/`openpyxl`, que têm histórico de vulnerabilidades em parsing de arquivos malformados.
**Impacto:** Potencial execução de código via arquivo malicioso (zip bomb, XXE em formato OOXML). Risco aumentado porque os arquivos são processados por múltiplas bibliotecas (`python-calamine`, `openpyxl`, `pandas`).
**Correção sugerida:** Verificar `UploadFile.content_type` e/ou ler os primeiros bytes do arquivo para confirmar assinatura XLSX (magic bytes `PK\x03\x04`). Limitar tamanho máximo de arquivo por upload.

#### I6 — JWT com expiração de 8h sem mecanismo de refresh ou revogação
**Arquivo:** `backend/app/config.py`, linha 16: `ACCESS_TOKEN_EXPIRE_MINUTES: int = 480`
**Descrição:** O token JWT expira em 8 horas e não há mecanismo de revogação (blacklist) nem refresh token. Uma vez que um token seja emitido, ele é válido por 8h independentemente de o usuário ter feito logout, mudado de senha, ou ter sido desativado.
**Prova de conceito:** `is_active == True` é verificado no `get_current_user` (linha 150 de auth.py) — ou seja, desativar um usuário **sim** invalida o token (o usuário não é encontrado na query). Mas mudar a senha **não invalida** tokens anteriores.
**Impacto:** Se um token for vazado (via localStorage + XSS), permanece válido por até 8h mesmo com troca de senha.
**Correção sugerida:** Reduzir para 1-2h com refresh token silencioso, ou incluir um `jti` (JWT ID) e manter uma blacklist em Redis ao fazer logout/trocar senha.

#### I7 — Senha do admin impressa em texto claro nos logs
**Arquivo:** `backend/app/main.py`, linha 402
```python
print(f"✅ Usuário admin criado: admin@gestorasmart.com.br | SENHA GERADA (troque já): {admin_pwd}")
```
**Descrição:** Quando o admin é criado pela primeira vez e `GSM_ADMIN_PASSWORD` não está definido, a senha gerada aleatoriamente é impressa nos logs do container. Logs de container frequentemente são capturados por sistemas de log centralizados.
**Mitigação atual:** A senha é gerada com `secrets.token_urlsafe(18)` (boa entropia). O risco é do log, não da geração.
**Correção sugerida:** Gravar a senha em um arquivo seguro (`/app/uploads/.admin_password_inicial`) em vez de nos logs, ou pelo menos marcar o log como sensível.

#### I8 — Sem validação de complexidade de senha
**Arquivo:** `backend/app/routers/auth.py`, linhas 46 e 64
**Descrição:** O campo `password` no `UserCreate` e `new_password` no `PasswordChange` são apenas `str` sem validação de comprimento mínimo, complexidade ou lista de senhas comuns.
**Impacto:** Usuários podem criar contas com senha `1` ou `abc`. Em um sistema com dados financeiros, qualquer usuário com permissões pode causar dano.
**Correção sugerida:** Adicionar `min_length=8` e um validador Pydantic básico de complexidade (pelo menos 1 número + 1 letra maiúscula).

#### I9 — `python-jose` pode ter vulnerabilidades conhecidas
**Arquivo:** `backend/requirements.txt`, linha 6: `python-jose[cryptography]==3.3.0`
**Descrição:** `python-jose` 3.3.0 (lançado em 2021) tem histórico de issues. A biblioteca `PyJWT` é mais ativamente mantida e preferida pela comunidade FastAPI para novos projetos. Verificar CVEs conhecidos em `python-jose` para esta versão.
**Achado específico:** A versão 3.3.0 tem CVE-2024-33664 (algorithm confusion) se o `algorithms` não for restrito na decodificação. No código (`security.py` linha 29), `algorithms=[settings.ALGORITHM]` está correto — o algoritmo é fixado em HS256, mitigando o CVE mais grave.
**Impacto residual:** Baixo dado o uso correto, mas dependência com suporte reduzido.
**Correção sugerida:** Migrar para `PyJWT>=2.8` ao próximo ciclo de atualização.

---

### 🟢 Melhoria

#### M1 — Dependências sem pinagem de hash para integridade
**Arquivo:** `backend/requirements.txt`
**Descrição:** As versões estão fixadas (ex.: `fastapi==0.111.0`) mas sem hash de integridade (`--hash=sha256:...`). Um ataque de supply chain que substitua um pacote no PyPI (ou um mirror comprometido) passaria despercebido.
**Sugestão:** Usar `pip-compile --generate-hashes` para gerar um `requirements.lock` com hashes.

#### M2 — `celery` e `redis` em requirements sem uso em docker-compose
**Arquivo:** `backend/requirements.txt`, linhas 23-24
**Descrição:** `celery==5.4.0` e `redis==5.0.4` estão instalados mas não há container Redis no `docker-compose.yml` e nenhum Celery worker. São dependências mortas que aumentam a superfície de ataque e o tempo de build.
**Sugestão:** Remover se não há plano de uso a curto prazo, ou adicionar o container Redis ao compose.

#### M3 — Ausência de log de auditoria em operações sensíveis
**Arquivo:** `backend/app/routers/auth.py`
**Descrição:** Há `AuditLog` registrado no login (linha 178), mas não em: troca de senha, criação/edição/exclusão de usuário, aprovação de ciclo de faturamento, aprovação de ajustes. Uma auditoria financeira completa exigiria rastro de todas essas ações.
**Sugestão:** Estender o `AuditLog` para cobrir pelo menos as operações de faturamento (`approve_cycle`, `create_adjustment`, `approve_adjustment`).

#### M4 — CSRF não protegido em mutations via JSON
**Descrição:** O sistema usa JWT no header `Authorization`, o que naturalmente protege contra CSRF clássico (formulários não conseguem enviar o header custom). Porém, se a recomendação de migrar para cookies HttpOnly (C2) for implementada, CSRF vira um risco real e precisará de um token CSRF separado.
**Sugestão:** Já planejar o mecanismo de CSRF token ao implementar C2.

---

## Pontos positivos

1. **Endpoints públicos bem projetados**: `/public/apresentacao/{token}` usa `secrets.compare_digest` (tempo constante, resistente a timing attack). `/public/cadastro-parceiros` tem rate limit por IP, sanitização de input e campo anti-bot.
2. **Docs da API desligados em produção**: `docs_url=None`, `redoc_url=None`, `openapi_url=None` quando `DEBUG=false` (main.py linha 261-263). Correto.
3. **PostgreSQL não exposto externamente**: porta `127.0.0.1:5432` (corrigido em 24/10/2026, conforme comentário no compose).
4. **bcrypt com passlib**: hash de senhas correto, sem MD5/SHA1 direto.
5. **Sistema de permissões granular**: 60+ permissões individuais, com precedência bem definida (individual > perfil customizado > override de perfil > padrão hardcoded).
6. **`is_active`** verificado em cada request (get_current_user linha 150), permitindo desativação imediata de acesso.
7. **Admin seed com senha aleatória** quando `GSM_ADMIN_PASSWORD` não definido (melhor do que senha padrão hardcoded).
8. **.env no .gitignore**: segredos de produção não são commitados ao repositório.

---

## Recomendações gerais

**Prioridade 1 (Implementar antes do próximo ciclo de faturamento):**
- Adicionar rate limiting no login (C1) — 1-2h de desenvolvimento com `slowapi`
- Revisar a chave JWT hardcoded para falhar o boot em produção (I1)

**Prioridade 2 (Próximas 2 semanas):**
- Adicionar headers de segurança HTTP via middleware FastAPI (I4)
- Validar tipo de conteúdo dos uploads de arquivo (I5)
- Senha mínima de 8 caracteres com validação Pydantic (I8)

**Prioridade 3 (Próximo trimestre):**
- Migrar token para cookie HttpOnly (C2) — requer ajuste no frontend e backend
- Reduzir expiração JWT e implementar refresh (I6)
- Auditoria de operações de faturamento (M3)
