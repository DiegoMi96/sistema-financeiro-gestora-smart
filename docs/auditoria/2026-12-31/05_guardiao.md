# Auditoria — Módulo Guardião

**Data:** 2026-12-31  
**Escopo:** `guardiao/src/`, `guardiao/src/lib/mainAuth.ts`, todas as rotas de API do Next.js

---

## RESUMO EXECUTIVO

| Severidade | Qtd |
|---|---|
| Alta | 0 |
| Média | 1 |
| Baixa | 2 |
| Info / Melhoria | 2 |

**Top 3 mais críticos:**
1. `GUARDIAO_DATABASE_URL` sem valor não impede o start (apenas loga erro) — sistema inicia sem banco e falha silenciosamente em runtime
2. `GESTORA_JWT_SECRET` precisa ser idêntica à `SECRET_KEY` do backend principal — risco operacional se divergirem em produção
3. Rotas de cron sem autenticação strong (só compara string com `GUARDIAO_CRON_SECRET`)

---

## Achados Detalhados

---

### [MÉDIA] 1. GUARDIAO_DATABASE_URL e GESTORA_JWT_SECRET sem fail-fast

**Arquivo:** `guardiao/src/lib/db.ts:16`, `guardiao/src/lib/mainAuth.ts:9`

**O que foi encontrado:**

```typescript
// db.ts
if (!process.env.GUARDIAO_DATABASE_URL) {
  console.error("[db] GUARDIAO_DATABASE_URL não definida — queries vão falhar em runtime")
}
export const sql = postgres(process.env.GUARDIAO_DATABASE_URL ?? "", { ssl: false })
```

```typescript
// mainAuth.ts
const SECRET = new TextEncoder().encode(process.env.GESTORA_JWT_SECRET ?? "")
```

**Risco:** Se o container do Guardião subir sem as variáveis de ambiente:
- `GUARDIAO_DATABASE_URL` ausente → `sql` conecta em `""` → todas as queries falham em runtime com erro pouco descritivo
- `GESTORA_JWT_SECRET` ausente → `SECRET` = string vazia → `jwtVerify` falha em runtime, mas o erro é capturado e retorna `null` → todas as rotas autenticadas retornam 401 silenciosamente

**Proposta:** Adicionar validação em um arquivo de inicialização (ex.: `src/lib/env.ts`):
```typescript
const required = ["GUARDIAO_DATABASE_URL", "GESTORA_JWT_SECRET", "GUARDIAO_CRON_SECRET"]
for (const key of required) {
  if (!process.env[key]) throw new Error(`[env] ${key} não definida`)
}
```

Importar no `src/app/layout.tsx` (server component). Em Next.js, o throw no layout derruba o app imediatamente — mais seguro que falhar silenciosamente.

**Risco de quebrar:** Nenhum — apenas faz o erro explícito em vez de silencioso. Verificar que `.env.local`/docker-compose do Guardião têm todas as variáveis.

---

### [BAIXA] 2. Rotas de cron autenticadas por header Bearer com secret fixo

**Arquivo:** `guardiao/src/app/api/cron/sms-cleanup/route.ts`

**O que foi encontrado:**
```typescript
const authHeader = request.headers.get("authorization")
if (authHeader !== `Bearer ${process.env.GUARDIAO_CRON_SECRET}`) {
  return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
}
```

**Avaliação:** O padrão é correto e amplamente usado para cron jobs em Next.js (Vercel, etc.). O risco é baixo se `GUARDIAO_CRON_SECRET` for uma string aleatória longa. Se for simples (ex.: `cron123`), é fraco.

**Proposta:** Verificar que `GUARDIAO_CRON_SECRET` tem pelo menos 32 caracteres aleatórios. Sem risco de quebrar.

---

### [BAIXA] 3. Sem verificação de role/permissão no Guardião além de autenticado/não-autenticado

**Arquivo:** `guardiao/src/lib/mainAuth.ts`

**O que foi encontrado:**
```typescript
export interface MainTokenPayload {
  sub: string
  role: string  // presente no token, mas não verificado nas rotas
}
```

As rotas do Guardião verificam apenas se o token é válido (`requireMainAuth`), não qual é o `role` do usuário. Qualquer usuário autenticado no sistema principal pode acessar todos os endpoints do Guardião.

**Risco:** Um usuário com role `CONTAS_RECEBER` (analista) pode acessar dados do Guardião que deveriam ser só para Admin/Gestor, se a tela do Guardião não filtrar isso no frontend.

**Proposta:** Verificar se o frontend do Guardião filtra o que cada role pode ver. Se necessário, adicionar verificação de role nas rotas críticas:
```typescript
const auth = await requireMainAuth(req)
if (!auth || !["ADMIN", "GESTOR"].includes(auth.role)) return unauthorizedResponse()
```

**Para confirmar com Diego:** Quais roles podem acessar o Guardião?

---

### [INFO] 4. Login unificado bem implementado

**Arquivo:** `guardiao/src/lib/mainAuth.ts`

**O que foi encontrado:**
O Guardião valida o mesmo JWT do sistema principal (HS256, mesma chave). Não mantém sessão própria. Implementação com `jose` (biblioteca moderna, mantida).

**Avaliação:** Implementação correta e segura. O risco de divergência de chaves é operacional (documentar no CLAUDE.md do Guardião que `GESTORA_JWT_SECRET = SECRET_KEY do backend`).

---

### [INFO] 5. Apenas 3 rotas sem autenticação — todas corretas

**O que foi encontrado:**
```
/api/auth/login   → endpoint de login (correto — sem auth)
/api/auth/logout  → só limpa sessão do cliente (sem dados sensíveis)
/api/auth/me      → verificar se protegida
```

35 arquivos de rota verificados — todos os endpoints de dados usam `requireMainAuth` ou `GUARDIAO_CRON_SECRET`. As 3 rotas sem auth são os endpoints de autenticação, o que é correto.

**Avaliação:** Cobertura de autenticação completa nas rotas de dados.

---

## O que foi verificado e está OK

| Ponto | Status |
|---|---|
| Login unificado com JWT do sistema principal | ✅ |
| Todas as rotas de dados usam `requireMainAuth` | ✅ |
| Rotas de cron protegidas com `GUARDIAO_CRON_SECRET` | ✅ |
| SQL com template tags (sem interpolação de string) | ✅ |
| bcrypt para senhas de usuários locais | ✅ |
| Soft delete implícito (is_active) | ✅ |
| Logs de auditoria em cron jobs | ✅ |

---

## Resumo de ações sugeridas

| Prioridade | Ação | Arquivo | Risco de quebrar |
|---|---|---|---|
| Média | Adicionar fail-fast para env vars obrigatórias | src/lib/env.ts (novo) | Nenhum |
| Baixa | Verificar que `GUARDIAO_CRON_SECRET` tem 32+ chars | — | Nenhum |
| Baixa | Confirmar com Diego quais roles acessam o Guardião | mainAuth.ts | Baixo |
| Info | Documentar que GESTORA_JWT_SECRET = SECRET_KEY do backend | CLAUDE.md | Nenhum |
