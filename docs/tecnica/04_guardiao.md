# Guardião — Documentação Técnica

## Visão geral

Sistema de controle de consumo de franquias de linhas móveis, desenvolvido originalmente pelo Thalles e integrado ao sistema principal Gestora Smart em 31/07/2026. Gera "acionamentos" (alertas) quando uma linha atinge 100% (individual) ou 300% (compartilhada) da franquia contratada. Permite marcar acionamentos como resolvidos, enviar e-mail (Brevo) e SMS (SmsMarket) de notificação, e mantém histórico/auditoria.

**Acesso:** `sistema.gestorasmart.com.br/guardiao`

**Permissão:** `can_view_guardiao` + permissões granulares por página (`can_view_grd_*`)

## Stack

- **Framework:** Next.js 14 (App Router) full-stack — frontend E rotas de API no mesmo app
- **Banco:** Neon (Postgres serverless externo, via `@neondatabase/serverless`)
- **Schema:** SQL puro em `src/lib/schema.ts`, sem ORM/migrations
- **Docker:** container `guardiao`, porta 3002
- **basePath Next.js:** `/guardiao` (necessário para funcionar atrás do nginx)

## Integração com o sistema principal

### Login unificado

O Guardião NÃO tem tela de login própria. Redireciona para `/` (raiz do sistema principal).

Mecanismo:
- `src/lib/mainAuth.ts` — valida o JWT emitido pelo backend FastAPI (`SECRET_KEY`)
- Variável: `GESTORA_JWT_SECRET` = mesma `SECRET_KEY` do backend (referenciada no docker-compose como `${SECRET_KEY}`, nunca duplicar manualmente)
- `src/hooks/useAuth.ts` — lê `localStorage.getItem('token')` e `localStorage.getItem('user')` (mesmas chaves do sistema principal — funciona porque são a mesma origem)
- Sem sessão do sistema principal = não autenticado

### Mapeamento de perfis

`src/lib/roleMap.ts` converte o role do sistema principal para o role do Guardião:
| Role principal | Role Guardião |
|---|---|
| admin, gestor | admin |
| contas_receber | analyst |
| qualquer outro | viewer |

### Autenticação nas rotas de API

Todas as ~26 rotas de API (`src/app/api/**/route.ts`) exigem `requireMainAuth()`. As 3 rotas administrativas (`/api/admin/clear-db`, `/api/admin/setup-db`, `/api/admin/seed-admin`) exigem também papel mapeado como "admin".

Antes da integração: apenas 3 de 32 rotas tinham autenticação, e usavam JWT próprio do Guardião.

## Configuração de infraestrutura

**next.config.js:**
```js
{
  basePath: "/guardiao",
  output: "standalone",
  trailingSlash: true  // necessário para evitar loop de redirect com nginx
}
```

**Dockerfile:** build multi-stage Next.js standalone. Define `NEXT_PUBLIC_API_URL="/guardiao/api"` em build time (Next.js embute em variáveis `NEXT_PUBLIC_*` no bundle cliente — sem isso chamaria o backend FastAPI em vez do Guardião).

**nginx:** `location /guardiao/` proxeia para `127.0.0.1:3002` sem barra final no `proxy_pass` (preserva o prefixo `/guardiao`).

**docker-compose.yml:** serviço `guardiao`, porta 3002 (3000 é o dashboard legado, 4000 é o frontend principal).

## Funcionalidades do Guardião

| Página | Permissão | Descrição |
|---|---|---|
| Dashboard | `can_view_grd_dashboard` | Visão geral de consumo |
| Histórico de Importes | `can_view_grd_importacoes` | Planilhas importadas |
| Linha do Tempo | `can_view_grd_timeline` | Timeline de consumo |
| Consumo Crítico | `can_view_grd_analises` | Linhas acima do threshold |
| Histórico de Envios | `can_view_grd_envios` | E-mails/SMS enviados |
| Não Acionados | `can_view_grd_nao_acionados` | Linhas críticas sem acionamento |
| Importar Planilha | `can_view_grd_upload` | Upload de planilha de consumo |
| Acionamentos | `can_view_grd_alerts` | Alertas ativos |
| Histórico de Acionamentos | `can_view_grd_history` | Acionamentos passados |
| Histórico Mensal | `can_view_grd_historico_mensal` | Resumo mensal |
| Clientes | `can_view_grd_clientes` | Cadastro de clientes |
| Regras de Consumo | `can_view_grd_configuracoes` | Thresholds e configurações |

## Variáveis de ambiente necessárias

| Variável | Status | Descrição |
|---|---|---|
| `GUARDIAO_DATABASE_URL` | **PENDENTE** (só Thalles tem) | Connection string Neon (sem isso nenhuma tela de dados funciona) |
| `GESTORA_JWT_SECRET` | Configurado | Mesma SECRET_KEY do backend FastAPI |
| `GUARDIAO_CRON_SECRET` | Opcional | Limpeza mensal automática |
| `GUARDIAO_BREVO_API_KEY` | Opcional | E-mail de alerta (Brevo) |
| `GUARDIAO_SMSMARKET_USER` | Opcional | SMS de alerta (SmsMarket) |
| `GUARDIAO_SMSMARKET_PASSWORD` | Opcional | SMS de alerta (SmsMarket) |

## Pendências

- **DATABASE_URL real do Neon:** container sobe e autenticação funciona, mas todas as telas com dados retornam erro de conexão. Necessário o Thalles fornecer a string.
- **Página Usuários (/dashboard/users):** gerencia a tabela `users` própria do Neon que não controla mais acesso (login é unificado). Mantida funcionando mas vestigial. Decidir se remove, esconde ou repropõe.
- **Fase 2:** permitir que o Thalles contribua diretamente pelo GitHub (definir processo de PR com Diego).

## Bugs de roteamento resolvidos (só aparecem atrás de nginx real)

1. `trailingSlash: true` no next.config.js — sem isso, loop infinito de redirect entre nginx e Next.js
2. `NEXT_PUBLIC_API_URL="/guardiao/api"` em build time — sem isso chamaria o backend FastAPI
3. `export const dynamic = 'force-dynamic'` em `src/app/page.tsx` — sem isso, Next.js cacheava o redirect como estático e quebrava via proxy

Estes bugs NÃO aparecem em `next dev` local — só em produção atrás de um proxy reverso com basePath.
