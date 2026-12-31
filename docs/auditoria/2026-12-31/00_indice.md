# Auditoria Completa do Sistema — 31/12/2026
**Executada por:** Claude Sonnet 4.6  
**Regra:** APENAS LEITURA — nenhum arquivo de código foi modificado.  
**Escopo:** Todos os 8 módulos + aspectos transversais

---

## Índice dos Relatórios

| # | Módulo | Arquivo | Achados |
|---|--------|---------|---------|
| 01 | [Faturamento](01_faturamento.md) | billing.py | 19 (2🔴 5🟡 10🟢 2✅) |
| 02 | [Comissionamento](02_comissionamento.md) | analyst_commission.py | 8 (0🔴 3🟡 5🟢) |
| 03 | [Logística / Cobrança / Itaú](03_logistica_cobranca.md) | cobranca.py | 12 (2🔴 4🟡 4🟢 2✅) |
| 04 | [Controladoria](04_controladoria.md) | controladoria/index.html | 9 (2🔴 3🟡 4🟢) |
| 05 | [Guardião](05_guardiao.md) | Integração Next.js/Neon | 7 (2🔴 2🟡 3🟢) |
| 06 | [Estoque](06_estoque.md) | Integração Google Sheets | 8 (2🔴 2🟡 4🟢) |
| 07 | [Organograma](07_organograma.md) | routers/organograma.py | 5 (0🔴 2🟡 3🟢) |
| 08 | [Gestão de Acessos](08_gestao_acessos.md) | auth.py, permissions.py | 10 (2🔴 3🟡 5🟢) |
| 09 | [Transversal (Infra/Segurança)](09_cross_cutting.md) | docker, nginx, SSL, deploy | 13 (2🔴 6🟡 5🟢) |

---

## Top 10 — Achados Mais Críticos (Ação Prioritária)

| Prio | Módulo | Achado | Risco |
|------|--------|--------|-------|
| 1 | Transversal | **SSL expira 05/03/2027** — testar renovação AGORA | 🔴 |
| 2 | Faturamento | **Excel/task state em `/tmp` worker-local** — 50% das downloads falham | 🔴 |
| 3 | Faturamento | **Race condition na criação de ciclo** (TOCTOU) | 🔴 |
| 4 | Cobrança | **Advisory lock WhatsApp pode ficar órfão** (bloqueia canal por horas) | 🔴 |
| 5 | Cobrança | **Disjuntor pode pausar número oficial** por erro temporário da Umbler | 🔴 |
| 6 | Controladoria | **Login próprio não integrado** — ex-funcionários retêm acesso | 🔴 |
| 7 | Controladoria | **Credencial Google Sheets no banco** (risco de exposição) | 🔴 |
| 8 | Guardião | **`DATABASE_URL` real pendente** — verificar se produção usa banco correto | 🔴 |
| 9 | Estoque | **Google Sheets sem controle de concorrência** (race condition de estoque) | 🔴 |
| 10 | Transversal | **Backup do banco não documentado** — risco de perda de dados | 🟡 |

---

## Achados por Módulo (Resumo)

### Faturamento (19 achados)
- 🔴 Worker-local `/tmp` para Excel (solução: volume compartilhado ou banco)
- 🔴 Race condition na criação de ciclo (solução: advisory lock)
- 🟡 Background task sem watchdog, delete de ajuste aprovado sem verificação, AuditLog ausente em aprovações, float acumulado em 692k linhas, janela de 45 dias hardcoded

### Comissionamento (8 achados)
- 🟡 `original_due_date` só cobre 2 meses, sem extrato histórico gravado, feriados não considerados na janela

### Cobrança/Logística (12 achados)
- 🔴 Advisory lock órfão do WhatsApp, disjuntor pode pausar número oficial
- 🟡 Rotina sem alerta de falha, IMAP com credenciais SMTP, cooldown 429 sem retry no frontend

### Controladoria (9 achados)
- 🔴 Login próprio não integrado com sistema principal, credencial Google Sheets no banco
- 🟡 Node.js legado ainda no ar, dashboard sem testes

### Guardião (7 achados)
- 🔴 `DATABASE_URL` real pendente, auth `mainAuth.ts` a verificar
- 🟡 26 rotas — confirmar cobertura completa, sem sync de permissões granulares

### Estoque (8 achados)
- 🔴 Google Sheets sem controle de concorrência, `SHEET_IDs` pendentes
- 🟡 Server→Client Components: verificar auth real, volume Docker sem backup documentado

### Organograma (5 achados)
- 🟡 Verificar endpoint sem auth, sem histórico de versões

### Gestão de Acessos (10 achados)
- 🔴 `permission:null` — verificar módulos novos, bcrypt rounds a verificar
- 🟡 Mapa de áreas hardcoded, advisory lock Asaas, `/clientes` sem auth (verificar)

### Transversal (13 achados)
- 🔴 SSL expira 05/03/2027 (ação imediata), workers `/tmp` worker-local
- 🟡 Deploy sem CI, sem monitoramento de saúde, `.env` no git?, auditoria billing_engine pendente

---

## O Que Está Funcionando Bem (Pontos Fortes do Sistema)

1. **Processamento de 692k linhas em chunks** — solução correta para RAM limitada
2. **Upsert (ON CONFLICT DO UPDATE)** no Itaú — sem UniqueViolation no reimport
3. **Pré-geração de Excel na aprovação** — download instantâneo
4. **Idempotência da régua de cobrança** — sem e-mails duplicados
5. **Permissões granulares por módulo** — controle fino de acesso
6. **Clube Smart integrado ao motor** — desconto, parcelamento, linha de mensalidade
7. **Vencimento original do Asaas** para comissionamento — sem distorção por prorrogação
8. **Status ERRO com mensagem** — ciclo não fica preso em RASCUNHO mudo
9. **Layout de e-mail com CID** — sem dependência de hospedagem de imagens
10. **AuditLog na criação de ajuste e aprovação de ciclo** — boa rastreabilidade parcial

---

## Próximos Passos Recomendados

### Imediato (esta semana)
1. Testar `certbot renew --dry-run` e confirmar renovação automática do SSL
2. Verificar `DATABASE_URL` do Guardião em produção
3. Verificar se `.env` está no `.gitignore` e nunca foi commitado
4. Confirmar estratégia de backup do banco PostgreSQL

### Curto Prazo (janeiro/2027)
5. Resolver o worker-local `/tmp` para Excel (volume Docker compartilhado)
6. Adicionar verificação de ajuste aprovado no `delete_adjustment`
7. Desligar Node.js legado da Controladoria
8. Adicionar AuditLog na aprovação/rejeição de ajustes

### Médio Prazo (fevereiro/2027)
9. Integrar login da Controladoria com sistema principal
10. Mover credencial Google Sheets para variáveis de ambiente
11. Adicionar CI básico no pipeline de deploy
12. Auditoria dedicada do `billing_engine.py` (pendente desde agosto)

---

*Todos os 9 relatórios foram gerados por análise estática de código. Nenhum arquivo foi modificado.*
