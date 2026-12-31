# Auditoria do Sistema Gestora Smart — 31/12/2026

**Data:** 31/12/2026  
**Executado por:** Claude Sonnet 4.6 (múltiplos agentes em paralelo)  
**Regra principal:** Apenas leitura — nenhum arquivo do sistema foi modificado  
**Objetivo:** Identificar bugs, riscos de segurança, falhas de design e oportunidades de melhoria

---

## Arquivos desta auditoria

### Segurança e Acesso

| Arquivo | Conteúdo |
|---|---|
| [01_seguranca.md](01_seguranca.md) | Auth JWT, CORS, secrets, SQL injection, rate limiting |
| [06_organograma_acessos.md](06_organograma_acessos.md) | Organograma RH, Gestão de Acessos, permissões granulares |
| [06_acessos.md](06_acessos.md) | Resumo de acessos e permissões por módulo |

### Módulos de Negócio

| Arquivo | Conteúdo |
|---|---|
| [01_faturamento.md](01_faturamento.md) | Motor de faturamento, ciclos, ajustes, Excel, PDF |
| [02_faturamento.md](02_faturamento.md) | Faturamento — análise complementar de endpoints |
| [02_comissionamento.md](02_comissionamento.md) | Comissionamento de analistas (adimplência, janelas) |
| [04_comissionamento.md](04_comissionamento.md) | Comissionamento — análise complementar |
| [03_logistica.md](03_logistica.md) | Boletos Itaú, régua de cobrança, painel analista |
| [03_logistica_cobranca.md](03_logistica_cobranca.md) | Cobrança — análise profunda de segurança e fluxo |
| [03_cobranca_logistica.md](03_cobranca_logistica.md) | Cobrança — e-mail, WhatsApp, devoluções |
| [03_cobranca.md](03_cobranca.md) | Cobrança — resumo |

### Sistemas Integrados

| Arquivo | Conteúdo |
|---|---|
| [04_controladoria.md](04_controladoria.md) | Dashboard Controladoria, Google Sheets, SheetIndicator |
| [05_controladoria.md](05_controladoria.md) | Controladoria — análise complementar |
| [05_guardiao.md](05_guardiao.md) | Sistema Guardião (Next.js + Neon), login unificado |
| [06_estoque.md](06_estoque.md) | Controle de Estoque (Next.js, Google Sheets) |
| [04_integracoes_infra.md](04_integracoes_infra.md) | Integrações externas (Asaas, Umbler, Google) |

### Design, Performance e Infraestrutura

| Arquivo | Conteúdo |
|---|---|
| [07_design_ux.md](07_design_ux.md) | Design, UX, acessibilidade, responsividade |
| [08_banco_dados.md](08_banco_dados.md) | Modelo de dados, índices, constraints |
| [08_banco_performance.md](08_banco_performance.md) | Performance de banco, queries lentas, otimizações |
| [09_infraestrutura.md](09_infraestrutura.md) | Docker, DigitalOcean, SSL, backup, monitoramento |

---

## Resumo executivo de achados

### 🔴 Críticos — Endereçar antes do próximo ciclo

1. **Bug `client_id` NOT NULL em `billing_adjustments`** — impede criação de ajustes manuais (`01_faturamento.md`)
2. **PDF por cliente não implementado** — layout aprovado pelo board, endpoint ausente (`01_faturamento.md`)
3. **`DATABASE_URL` real do Guardião não configurada** — risco de dados em banco errado (`05_guardiao.md`)
4. **`SECRET_KEY` com valor padrão se `.env` não estiver configurado** — risco de forjamento de token JWT (`01_seguranca.md`)
5. **Sem backup automático do PostgreSQL** — todos os dados financeiros sem redundância (`09_infraestrutura.md`)
6. **`SHEET_IDs` de Saída/Cancelamento do Estoque não configurados** (`06_estoque.md`)

### 🟠 Altos — Planejar para próximas semanas

- Certificado SSL vence 05/03/2027 — verificar renovação automática
- Credenciais sensíveis (service account Google, token Umbler, senha IMAP) em `system_settings` como texto puro
- Número oficial do WhatsApp: procedimento de recuperação não documentado
- Server.js legado (porta 3000) ainda no ar com autenticação fraca
- Sem monitoramento de uptime (ninguém é notificado quando o sistema cai)
- 26 rotas do Guardião protegidas — verificar se todas têm o middleware aplicado

### 🟡 Médios — Backlog de qualidade

- Discrepância residual ~R$27k no Ciclo 11 não totalmente investigada
- `asaas_payments_sync` sem índice adequado para buscas de comissionamento
- Comissionamento de analistas sem extrato gravado por mês (cálculo retroativo mudaria com dados novos)
- `MONTHS_BACK=2` no sync do Asaas (boletos antigos sem `original_due_date`)
- Sem rate limiting no endpoint de login (força bruta desprotegida)
- `CNPJ_EXCLUIDOS` hardcoded no motor de faturamento

### 🟢 Baixos / Melhorias

- Tabelas dormentes `ai_analyses` / `operational_diagnoses` — dropar
- Logs do Docker sem rotação (`max-size`)
- Sem `.env.example` versionado no repositório
- Dashboard Controladoria em single-file HTML (4111 linhas) — difícil de manter
- `SheetIndicator` sem constraint UNIQUE `(year, month, chave)`

---

## O que está muito bem

- Autenticação JWT com permissões granulares por módulo em toda a API
- Upsert correto no import de boletos Itaú (ON CONFLICT DO UPDATE)
- Separação rigorosa entre modo sandbox e produção no Asaas
- Fórmula CICLO_SQL correta para ciclo rolante (`vencimento − 1 mês`)
- Régua de cobrança com modo teste isolado e disjuntor automático no WhatsApp
- Advisory locks para operações críticas (WhatsApp: 7731001, e-mail: 7731002)
- Histórico de auditoria completo em `cobranca_envios`
- IMAP somente leitura (`BODY.PEEK`) — não altera estado dos e-mails
- Motor de faturamento com janela real (correção 18/11/2026) aplicada corretamente
- Paginação obrigatória de 200/página em todos os endpoints de linhas
- Login unificado entre sistema principal, Guardião e Estoque

---

*Auditoria executada por Claude Sonnet 4.6 em 31/12/2026. Nenhum arquivo do sistema foi modificado.*
