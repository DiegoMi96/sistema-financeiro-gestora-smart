# Gestora Smart — Documentação Técnica

## O sistema

A Gestora Smart é uma empresa B2B de conectividade que vende SIM cards e soluções M2M/IoT (rastreamento veicular, terminais POS, chips de operadoras Vivo, Tim e Claro). Este sistema financeiro web substitui um processo 100% manual em Excel com 669 mil+ linhas e ~3.000 boletos mensais emitidos todo ciclo.

**Responsável operacional:** Miranda — Controller Financeiro

O sistema cobre todo o ciclo financeiro: processamento de faturamento, geração e acompanhamento de cobranças (Asaas + Itaú), régua de cobrança por e-mail e WhatsApp, comissionamento dos analistas, Controladoria (dashboard gerencial), e integração com sistemas satélites (Guardião, Controle de Estoque, Comissionamento de vendas).

## Módulos

| Arquivo | Módulo | Status |
|---|---|---|
| [01_faturamento.md](01_faturamento.md) | Faturamento (motor de cálculo, ciclos, Asaas, Clube Smart) | COMPLETO |
| [02_cobranca.md](02_cobranca.md) | Régua de Cobrança (e-mail + WhatsApp/Umbler) | COMPLETO — publicada desligada |
| [03_controladoria.md](03_controladoria.md) | Controladoria (dashboard gerencial, Google Sheets) | INTEGRADO |
| [04_comissionamento.md](04_comissionamento.md) | Comissionamento (executivos + analistas de contas a receber) | COMPLETO |
| [05_guardiao.md](05_guardiao.md) | Guardião (controle de consumo de franquias) | INTEGRADO — pendente DATABASE_URL |
| [06_estoque.md](06_estoque.md) | Controle de Estoque (chips SMART/SMT) | INTEGRADO — pendente SHEET_IDs |
| [07_organograma.md](07_organograma.md) | Organograma (estrutura organizacional) | COMPLETO |
| [08_gestao_acessos.md](08_gestao_acessos.md) | Gestão de Acessos (perfis, permissões, JWT) | COMPLETO |
| [09_infraestrutura.md](09_infraestrutura.md) | Infraestrutura (servidor, nginx, docker, deploy) | REFERÊNCIA |

## Arquitetura

```
backend/   → FastAPI (Python 3.12) + PostgreSQL 16
frontend/  → React 18 + Vite + Tailwind CSS
controladoria/ → Single-file HTML estático (servido por nginx)
guardiao/  → Next.js 14 (App Router, full-stack) + Neon (Postgres serverless)
estoque/   → Next.js 16 + Google Sheets (sem banco próprio)
docker-compose.yml → orquestra backend, frontend, guardiao, estoque
```

## Ambiente de produção

- **Servidor:** DigitalOcean (Droplet)
- **Diretório:** `/opt/gestora-smart`
- **Domínio:** `sistema.gestorasmart.com.br`
- **Acesso:** Cloudflare Tunnel (robôs SMT rodam em máquina Windows local separada)
- **Deploy:** `git push` → rebuild Docker no servidor
  ```bash
  docker compose build backend && docker compose up -d backend
  ```
- **Nginx:** serve frontend e Controladoria estáticos; faz proxy para backend (`:8000`), guardião (`:3002`) e estoque (`:3001`)

## Como rodar localmente

```bash
# Com Docker (padrão)
docker compose up -d --build
# Frontend: http://localhost:3000  (ou :4000 dependendo da config)
# Backend:  http://localhost:8000
# API docs: http://localhost:8000/docs

# Sem Docker
cd backend && pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000

cd frontend && npm install && npm run dev
```

Credenciais padrão (desenvolvimento): `admin@gestorasmart.com.br` / `Gestora@2024`

## Perfis de acesso

| Perfil (role) | Label | Acesso principal |
|---|---|---|
| `admin` | Administrador | Tudo |
| `gestor` | Diretoria / Analista Administrativo | Controladoria, faturamento, aprovações |
| `contas_receber` | Analista Financeiro | Faturamento, ajustes, exportações |
| `suporte_tecnico` | Suporte Técnico | Contestação e logística |
| `logistica` | Logística | Fretes e upload de planilhas |
| `backoffice` | Backoffice | Operações internas, faturamento, ajustes |
| `comercial` | Comercial | Comissionamento e painel de resultados |

Ver detalhes em [08_gestao_acessos.md](08_gestao_acessos.md).

## Regras de operação

- Nunca carregar `billing_lines` via ORM para agregação — 692 mil registros. Sempre usar `db.execute(text("SELECT ... GROUP BY ..."))` direto.
- `billing_client_summaries` é a fonte de verdade para totais por cliente.
- Paginação obrigatória em qualquer endpoint que retorne linhas individuais (200/página).
- React Query v5 (`@tanstack/react-query@^5.40.0`) — sintaxe `queryFn` obrigatória.
- Mudanças no backend: rebuild Docker e restart do container.
- Novas tabelas: restart do backend para aplicar os models (não há Alembic; models criam via `Base.metadata.create_all`).
