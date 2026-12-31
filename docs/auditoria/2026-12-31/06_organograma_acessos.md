# Auditoria — Organograma e Gestão de Acessos

**Data:** 2026-12-31  
**Escopo:** `backend/app/routers/organograma.py`, `backend/app/routers/auth.py`, `backend/app/core/security.py`, `backend/app/core/permissions.py`

---

## RESUMO EXECUTIVO

| Severidade | Qtd |
|---|---|
| Alta | 0 |
| Média | 2 |
| Baixa | 3 |
| Info / Melhoria | 2 |

**Top 3 mais críticos:**
1. Sem rate limiting no endpoint de login (força bruta desprotegida)
2. Upload de foto do organograma valida só o MIME type, não o conteúdo do arquivo (polyglot XSS via SVG)
3. Sem limite de tamanho no upload de foto (risco de DoS por disco)

---

## Achados Detalhados

---

### [MÉDIA] 1. Sem rate limiting no endpoint de login

**Arquivo:** `backend/app/routers/auth.py:161`

**O que foi encontrado:**
O endpoint `POST /auth/login` não tem nenhum mecanismo de rate limiting ou proteção contra força bruta. Um atacante pode tentar milhares de senhas em sequência sem qualquer bloqueio.

```python
@router.post("/login", response_model=Token)
def login(
    form_data: OAuth2PasswordRequestForm = Depends(),
    db: Session = Depends(get_db),
):
    user = db.query(User).filter(User.email == form_data.username).first()
    if not user or not verify_password(form_data.password, user.hashed_password):
        raise HTTPException(...)  # sem contador, sem lock, sem delay
```

**Risco:** Um atacante com e-mail de um usuário pode testar senhas ilimitadas. Usuários com senhas fracas ficam expostos.

**Impacto se explorado:** Comprometimento de conta de usuário.

**Proposta de correção (sem quebrar nada):**
Adicionar rate limiting via `slowapi` (já compatível com FastAPI). Limite sugerido: 5 tentativas por e-mail em 5 minutos, bloqueio por 15 minutos.

Passos seguros:
1. `pip install slowapi` → adicionar ao requirements.txt
2. Configurar `Limiter` no `main.py` (já feito em outras libs sem conflito)
3. Decorar só o `POST /auth/login`
4. Testar localmente antes de publicar

**Verificação antes de publicar:** Testar que login legítimo com timeout < 5 tentativas não é bloqueado.

---

### [MÉDIA] 2. Upload de foto do organograma valida só MIME type

**Arquivo:** `backend/app/routers/organograma.py:145`

**O que foi encontrado:**
O endpoint de upload de foto de colaborador verifica apenas o campo `content_type` do header HTTP, não o conteúdo real do arquivo:

```python
if not content_type.startswith("image/"):
    raise HTTPException(status_code=400, detail="Apenas arquivos de imagem são permitidos")
```

**Risco:** Um atacante autenticado pode enviar um arquivo SVG com JavaScript embutido (ou uma imagem JPEG com script em polyglot) passando o check de MIME, e o arquivo fica hospedado na URL pública `/api/organograma/photos/{filename}`. Se outro usuário abrir essa URL diretamente no browser, o script executa (XSS stored via SVG).

**Por que a URL pública importa:** O `public_router` (sem autenticação) expõe `/api/organograma/photos/{filename}` para que `<img src>` funcione sem token. Se o arquivo for um SVG com `<script>`, o browser executa ao navegar diretamente.

**Proposta de correção (sem quebrar nada):**
1. **Bloquear SVG**: `svg` não é necessário para foto de perfil. Adicionar whitelist: só `image/jpeg`, `image/png`, `image/webp`.
2. **Verificar magic bytes**: ler os primeiros bytes do arquivo e comparar com assinaturas reais (JPEG: `FF D8 FF`, PNG: `89 50 4E 47`). Lib padrão: `python-magic` ou verificação manual.
3. **Sanitizar filename**: já feito com `uuid4()` → continua seguro.

Passos seguros (não mudam lógica de negócio, só o check):
```python
ALLOWED_MIME = {"image/jpeg", "image/png", "image/webp"}
if content_type not in ALLOWED_MIME:
    raise HTTPException(...)
```

---

### [BAIXA] 3. Sem limite de tamanho no upload de foto

**Arquivo:** `backend/app/routers/organograma.py:143`

**O que foi encontrado:**
Não existe verificação do tamanho do arquivo enviado. Um usuário autenticado pode enviar um arquivo de qualquer tamanho, podendo esgotar o espaço em disco do servidor.

**Risco:** Usuário malicioso (ou acidental) pode fazer upload de arquivo de GBs, causando falha no servidor (disco cheio → PostgreSQL falha → sistema fora do ar).

**Proposta de correção:**
Verificar o tamanho após `await file.read()`:

```python
contents = await file.read()
if len(contents) > 5 * 1024 * 1024:  # 5 MB
    raise HTTPException(status_code=413, detail="Arquivo muito grande (máximo 5 MB)")
```

Essa verificação já está disponível no contexto, sem dependências extras.

---

### [BAIXA] 4. Sem log de auditoria em troca de senha

**Arquivo:** `backend/app/routers/auth.py:189`

**O que foi encontrado:**
O login registra `AuditLog` (linha 178). A troca de senha não:

```python
@router.post("/change-password")
def change_password(...):
    if not verify_password(data.current_password, current_user.hashed_password):
        raise HTTPException(...)
    current_user.hashed_password = hash_password(data.new_password)
    db.commit()
    return {"message": "Senha alterada com sucesso"}
    # → sem AuditLog
```

**Risco:** Se uma conta for comprometida e a senha trocada, não há como rastrear quando isso aconteceu nem confirmar para fins de auditoria.

**Proposta de correção:**
Adicionar uma linha antes do `db.commit()`:

```python
db.add(AuditLog(user_id=current_user.id, action="auth.password_change", entity="user", entity_id=current_user.id))
```

Não muda nenhum fluxo de negócio, só adiciona registro.

---

### [BAIXA] 5. Código morto após return em delete_user_permanently

**Arquivo:** `backend/app/routers/auth.py:390`

**O que foi encontrado:**
Duas instruções `return` em sequência — a segunda nunca executa:

```python
    db.commit()
    return {"message": "Usuário excluído definitivamente"}  # linha 390
    return {"message": "Usuário desativado"}                # linha 391 — MORTO
```

**Risco:** Nenhum risco funcional. Indica que o endpoint pode ter sido editado de forma descuidada. Código morto dificulta manutenção e pode confundir auditors.

**Proposta de correção:**
Remover a linha 391. Mudança de 1 linha, sem risco.

---

### [INFO] 6. Logout é apenas client-side (sem blacklist de token)

**Arquivo:** `backend/app/core/security.py`

**O que foi encontrado:**
Os JWT tokens não têm blacklist server-side. Ao fazer logout, o frontend simplesmente descarta o token localmente. Um token roubado antes do logout continua válido até expirar.

**Contexto:** Este é um trade-off comum em arquiteturas JWT simples. Manter uma blacklist requer Redis ou tabela de tokens revogados.

**Risco baixo no contexto atual** porque:
- O sistema é interno (B2B, equipe pequena)
- Token expira conforme `ACCESS_TOKEN_EXPIRE_MINUTES`
- Não há evidência de tokens de longa duração

**Proposta (apenas para considerar futuramente):**
Usar `jti` (JWT ID) + tabela de tokens revogados no banco. Implementar só se houver tokens de refresh ou o tempo de expiração for aumentado.

---

### [INFO] 7. CORS com allow_methods e allow_headers amplos

**Arquivo:** `backend/app/main.py:268`

**O que foi encontrado:**
```python
CORSMiddleware,
allow_origins=[settings.FRONTEND_URL, "http://localhost:3000"],
allow_credentials=True,
allow_methods=["*"],
allow_headers=["*"],
```

**Avaliação:** As origens são restritas a dois valores específicos, o que é o controle mais importante do CORS. Os `allow_methods=["*"]` e `allow_headers=["*"]` são mais permissivos que o necessário, mas o risco é mitigado pela restrição de origem.

**Proposta (melhoria, não urgente):**
Restringir para os métodos e headers realmente usados:
```python
allow_methods=["GET", "POST", "PUT", "DELETE", "OPTIONS"],
allow_headers=["Authorization", "Content-Type"],
```

Não muda comportamento atual desde que nenhum header ou método incomum seja usado — verificar antes de aplicar.

---

## O que foi verificado e está OK

| Ponto | Status |
|---|---|
| Autenticação por JWT com bcrypt | ✅ |
| Token tem expiração configurável | ✅ |
| Senhas nunca trafegam sem hash | ✅ |
| Endpoint de login exige senha atual antes de trocar | ✅ |
| Usuário não pode desativar/excluir a si mesmo | ✅ |
| Gestor de área só enxerga usuários da própria área | ✅ |
| Soft delete no organograma (is_active=False) | ✅ |
| Permissões individuais por usuário (override do perfil) | ✅ |
| SQL injection: f-strings com text() usam bind params (`:param`) | ✅ |
| SQL em auth.py:374 usa tabela/coluna de lista hardcoded (não user input) | ✅ |
| Auditoria de login e criação/edição de usuários | ✅ |
| Escopo de gestor verificado em create/update/delete de usuário | ✅ |
| Filenames de foto gerados com uuid4 (sem path traversal) | ✅ |
| CORS restrito a origens conhecidas | ✅ |

---

## Resumo de ações sugeridas

| Prioridade | Ação | Arquivo | Risco de quebrar |
|---|---|---|---|
| Média | Adicionar rate limiting no login | auth.py:161 | Baixo — só adiciona camada |
| Média | Validar magic bytes no upload de foto | organograma.py:145 | Baixo — bloqueia SVG/polyglot |
| Baixa | Limitar tamanho do upload de foto | organograma.py:143 | Nenhum |
| Baixa | Registrar AuditLog na troca de senha | auth.py:200 | Nenhum |
| Baixa | Remover return morto | auth.py:391 | Nenhum |
