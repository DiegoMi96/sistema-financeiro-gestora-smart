# Módulo 05 — Controle de Estoque

## O que é

Sistema de controle de estoque de chips SIM card. Integrado em 20/08/2026, desenvolvido pelo **Thalles** em Next.js 16 sem banco próprio (usa Google Sheets como fonte de dados).

---

## Arquivos principais

| Localização | Responsabilidade |
|-------------|-----------------|
| `estoque/` | Código completo do Next.js 16 |
| `estoque/CLAUDE.md` | Instruções de integração e pendências |
| `estoque/src/` | Páginas reescritas (Server → Client Components) |

---

## Stack

- **Framework**: Next.js 16 (App Router)
- **Banco**: Nenhum — Google Sheets é a fonte de dados
- **Volume Docker próprio**: dados em `/var/lib/docker/volumes/estoque_data`

---

## Autenticação

Mesmo padrão do Guardião — usa o token JWT do sistema principal via `localStorage`.

---

## Seções (abas)

| Seção | Permissão |
|-------|-----------|
| Estoque Geral | `can_view_est_geral` |
| Estoque SMART | `can_view_est_smart` |
| Estoque SMT | `can_view_est_smt` |
| Upload de planilhas | `can_view_est_upload` |
| **Controle de Saída — Dashboard** | `can_view_est_saida_dashboard` |
| **Controle de Saída — Resumo por operadora** | `can_view_est_saida_resumo` |
| **Controle de Saída — Saída do dia** | `can_view_est_saida_dia` |
| **Controle de Saída — Retornos e Reenvios** | `can_view_est_saida_retornos` |
| **Controle de Cancelamento — Dashboard** | `can_view_est_canc_dashboard` |

---

## Deploy

```bash
# No servidor
git pull
docker compose build estoque && docker compose up -d estoque
```

O serviço sobe na porta 3003 e é roteado pelo nginx para `/estoque`.

---

## Roteamento

```
nginx: location /estoque/  →  proxy_pass http://127.0.0.1:3003
```

Configurações no `next.config.js`:
```javascript
basePath: "/estoque"
output: "standalone"
```

---

## Permissão de acesso

```
can_view_estoque     → aparece o card Estoque no menu lateral
can_view_est_dashboard → Dashboard do estoque
```

---

## Pendências

- **SHEET_IDs de Saída e Cancelamento**: as abas de Saída e Cancelamento precisam dos IDs corretos das planilhas do Google Sheets. Configurar em `system_settings` ou variável de ambiente antes de usar.
- **Reescrita Server → Client Components**: feita para proteger dados (Server Components expunham dados sem autenticação). Verificar se todas as páginas estão usando Client Components com verificação de token.
