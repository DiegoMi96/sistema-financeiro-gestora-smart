# Módulo 04 — Guardião

## O que é

Sistema de controle de consumo de franquias de linhas móveis. Gera "acionamentos" (alertas) quando uma linha atinge 100% (individual) ou 300% (compartilhada) da franquia contratada. Permite marcar como resolvido, envia e-mail (Brevo) e SMS (SmsMarket).

Desenvolvido originalmente pelo **Thalles**. Integrado ao sistema principal em 31/07/2026.

---

## Arquivos principais

| Localização | Responsabilidade |
|-------------|-----------------|
| `guardiao/` | Código completo do Next.js 14 App Router |
| `guardiao/INTEGRACAO.md` | Documento detalhado do que foi alterado vs original |
| `guardiao/ORIGINAIS-THALLES/` | Arquivos originais preservados para comparação |
| `guardiao/src/lib/mainAuth.ts` | Ponte de autenticação com o sistema principal |
| `guardiao/src/lib/roleMap.ts` | Mapeamento de papéis (sistema → Guardião) |
| `guardiao/src/hooks/useAuth.ts` | Hook de auth (lê localStorage do sistema principal) |
| `guardiao/src/app/api/**/route.ts` | Rotas de API do Next.js |

---

## Stack

- **Framework**: Next.js 14 (App Router) — full-stack (frontend + API no mesmo processo)
- **Banco**: Neon (PostgreSQL serverless hospedado externamente)
- **Schema**: SQL puro em `src/lib/schema.ts`, sem ORM/migrations
- **Auth**: delegada ao sistema principal (ver abaixo)

---

## Autenticação (integração com o sistema principal)

O Guardião **não tem login próprio**. Usa o mesmo JWT emitido pelo backend FastAPI.

### Como funciona

1. Usuário já fez login no sistema principal → token armazenado em `localStorage.getItem('token')`.
2. `src/hooks/useAuth.ts` lê esse token diretamente (funciona porque ambos rodam na mesma origem `sistema.gestorasmart.com.br`).
3. Cada rota de API do Guardião chama `requireMainAuth()` de `src/lib/mainAuth.ts`.
4. `mainAuth.ts` verifica o JWT usando `GESTORA_JWT_SECRET` (mesma `SECRET_KEY` do backend FastAPI — **nunca duplicar o valor**).
5. Se não há sessão → redireciona para `/` (login do sistema principal).

### Mapeamento de papéis

```typescript
// src/lib/roleMap.ts
admin    → admin    (acesso total ao Guardião)
gestor   → admin
contas_receber → analyst
qualquer outro → viewer
```

### Variáveis de ambiente críticas

```
GESTORA_JWT_SECRET     = igual à SECRET_KEY do backend (mesmo valor no docker-compose)
NEXT_PUBLIC_API_URL    = "/guardiao/api"  (definido em build time no Dockerfile)
DATABASE_URL           = string de conexão Neon (precisa ser a real, não placeholder)
```

**Atenção**: `NEXT_PUBLIC_API_URL` precisa existir em **build time** (Next.js embute no bundle do cliente). Sem ele, as chamadas vão para `/api/...` (backend FastAPI), não para o Guardião.

---

## Roteamento no servidor

```
nginx: location /guardiao/  →  proxy_pass http://127.0.0.1:3002
```

Sem barra final no `proxy_pass` — preserva o prefixo `/guardiao` que o Next.js espera por causa do `basePath`.

Configurações no `next.config.js`:
```javascript
basePath: "/guardiao"
output: "standalone"
trailingSlash: true  // necessário para evitar loop de redirect com nginx
```

---

## Funcionalidades

- **Upload de planilha** de consumo de franquias
- **Acionamentos automáticos**: 100% (individual) ou 300% (compartilhada) da franquia
- **Marcar como resolvido** com comentário
- **Histórico e auditoria** de acionamentos
- **Alertas por e-mail** (Brevo) e **SMS** (SmsMarket)
- **Snapshots** de consumo
- **Regras de validação** configuráveis
- **Analytics** de consumo

---

## Proteção de rotas (antes vs depois da integração)

| Situação | Antes | Depois |
|----------|-------|--------|
| ~26 rotas de API | Abertas (sem auth) | Exigem `requireMainAuth()` |
| 3 rotas admin (`/admin/clear-db`, `/admin/seed-admin`, `/admin/setup-db`) | Abertas | Exigem `requireMainAuth()` + papel "admin" |
| 3 rotas originais (`auth/me`, `users`, `users/[id]`) | JWT próprio do Guardião | JWT do sistema principal |

---

## Deploy

```bash
# No servidor
git pull
docker compose build guardiao && docker compose up -d guardiao
```

O serviço sobe na porta 3002 e é roteado pelo nginx para `/guardiao`.

---

## Permissão no sistema principal

```
can_view_guardiao  → aparece o card do Guardião no menu lateral
```

---

## Banco de dados

O Guardião usa o **Neon** (externo), não o PostgreSQL local do sistema.  
A `DATABASE_URL` deve apontar para o Neon real — sem ela, o serviço sobe mas falha nas queries.

Schema em `src/lib/schema.ts`. Sem migrations automáticas — mudanças de schema precisam ser aplicadas manualmente no Neon.
