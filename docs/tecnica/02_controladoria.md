# Controladoria — Documentação Técnica

## Visão geral

Dashboard gerencial estratégico para a diretoria. Exibe KPIs financeiros, vendas, operação, RH, logística e DFC, puxando dados em tempo real de uma planilha Google Sheets. Implementado como um único arquivo HTML estático (single-file), versionado no repositório e servido pelo nginx.

**Arquivos principais:**
- `controladoria/index.html` — toda a aplicação (HTML + CSS + JS inline, ~4.000+ linhas)
- `backend/app/routers/sheets.py` — endpoints de sincronização com Google Sheets
- `backend/app/services/google_sheets.py` — integração gspread/Google API

## Arquitetura

```
Nginx → /controladoria/* → arquivo estático controladoria/index.html
Nginx → /api/sheets/*   → FastAPI backend (sheets.py router)

controladoria/index.html faz fetch para /api/sheets/sync?tab=NomeDaAba
com o token JWT do localStorage (mesmo token do sistema principal)
```

**Deploy:** `git push` no servidor → nginx serve o novo arquivo. Sem rebuild, sem reiniciar container.

**Login:** sem tela própria de login. O HTML lê `localStorage.getItem('token')` e `localStorage.getItem('user')` gravados pelo sistema principal. Se não houver token, redireciona para a raiz do sistema.

## Integração Google Sheets

O dashboard lê abas da planilha Google Sheets via o endpoint `/api/sheets/sync?tab=NomeDaAba`.

**Configuração** (salva em `system_settings`):
- `sheets_spreadsheet_id` — ID da planilha Google (string)
- `sheets_service_account` — JSON completo da Service Account (guardado no banco, mascarado na API)

Configurada em **Configurações → Planilha** (permissão `can_manage_users`).

### Endpoints do router sheets.py

| Método | Rota | Permissão | Descrição |
|---|---|---|---|
| GET | `/sheets/config` | can_view_controladoria | Lê config (ID da planilha + se tem service account) |
| PUT | `/sheets/config` | can_manage_users | Salva ID da planilha e/ou JSON da service account |
| GET | `/sheets/sync?tab=...` | can_view_controladoria | Devolve CSV de uma aba da planilha (substitui o server.js legado na porta 3000) |
| POST | `/sheets/cache/clear` | can_view_controladoria | Compatibilidade com legado (não há cache real — retorna ok) |
| GET | `/sheets/indicators?year=&month=` | can_view_controladoria | Lê indicadores do banco (tabela `sheet_indicators`) |
| PUT | `/sheets/indicators` | can_view_controladoria | Salva indicadores no banco + push assíncrono para Sheets |
| POST | `/sheets/import?year=&month=` | can_manage_users | Importa dados do Sheets → banco (fonte Sheets não sobrescreve edição do sistema) |
| POST | `/sheets/test-connection` | can_manage_users | Testa conexão e lista abas da planilha |

### Tabela de indicadores

`SheetIndicator` — campos: `chave`, `year`, `month`, `value` (float), `source` (`sheet` ou `system`), `updated_at`.

Fonte `system` vence sobre `sheet` em caso de conflito (edição manual do sistema não é sobrescrita por re-importação).

## 6 KPIs vs Planejado

Cards do topo da Controladoria comparam **Realizado vs Plano** usando dados da aba `Previsao_2026` da planilha Google Sheets. Aparece corretamente apenas se o plano do mês estiver preenchido nessa aba.

## Abas e permissões granulares

| Aba | Permissão |
|---|---|
| Resumo Executivo | `can_view_ctrl_indicadores` |
| Resumo Financeiro | `can_view_ctrl_dre` |
| Vendas & Performance | `can_view_ctrl_sales` |
| Operação | `can_view_ctrl_ops` |
| Logística | `can_view_ctrl_logistics` |
| RH | `can_view_ctrl_rh` |
| DFC Gerencial | `can_view_ctrl_fluxo_caixa` |

## Como renderizar localmente (sem autenticação)

Para calibrar layout sem depender do servidor de produção:
1. Adicionar stub de autenticação no HTML (veja `controladoria/_mkpreview.py`)
2. Substituir as chamadas `fetch` para Sheets por dados de teste inline
3. Abrir `preview.html` no navegador (gerado por `gerar_apresentacao.py`)

Ou usar o script `_mkpreview.py` para gerar uma versão com dados mockados.

## Legado (server.js na porta 3000)

Existia um servidor Node.js legado (`/var/www/gestora-smart/server.js`) que fazia a sincronização com Sheets. Migrado para FastAPI (`/sheets/sync`) em 24/10/2026. O legado ainda estava no ar como fallback mas deve ser desativado — verificar antes de matar.

## Segurança (correção 24/10/2026)

Antes da migração, o endpoint `/api/sync` do legado usava uma chave fixa (x-api-key) embutida no HTML público — exposta a qualquer pessoa. Corrigido: agora exige o token JWT do sistema principal com verificação de `can_view_controladoria`.

## Notas

- O iframe da Controladoria ainda não está unificado com o sistema principal (login separado foi eliminado, mas o iframe permanece)
- Não há Alembic; `SheetIndicator` é criado por `Base.metadata.create_all` no startup
- O arquivo `controladoria/index.html` é um monolito — toda edição deve ser cuidadosa para não quebrar o estado da app
