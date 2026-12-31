# Auditoria Completa do Sistema Gestora Smart
**Data:** 2026-12-31 | **Escopo:** Read-only | **Módulos:** 8 + Segurança/Infra

---

## Achados CRÍTICOS — Ação Imediata

| # | Módulo | Achado | Arquivo |
|---|---|---|---|
| C1 | Faturamento | `billing_adjustments.client_id` NOT NULL no banco (bug em prod: todo ajuste manual falha) | `billing.py` |
| C2 | Gestão de Acessos | `SECRET_KEY` default hardcoded — se `.env` não sobrescrever, qualquer atacante forja token Admin | `config.py` |
| C3 | Infra | SSH root com autenticação por senha habilitada (75k tentativas nos logs) | servidor |
| C4 | Infra | Todos containers rodam como root (escape = root no host) | `Dockerfile` |
| C5 | Infra | PostgreSQL com superusuário (SQL injection = `COPY TO PROGRAM`) | `docker-compose.yml` |
| C6 | Guardião | `GUARDIAO_DATABASE_URL` não configurada — Guardião está inoperante | `.env` prod |

---

## Achados ALTOS

| # | Módulo | Achado |
|---|---|---|
| A1 | Faturamento | Upload dos 8 arquivos sem validação de tamanho/MIME — risco de DoS por OOM |
| A2 | Faturamento | `_load_cancelamentos` engole exceções silenciosamente — ciclo fecha sem cancelamentos |
| A3 | Faturamento | Race condition ao reprocessar ciclo em andamento retorna HTTP 500 sem mensagem |
| A4 | Gestão de Acessos | Sem rate limiting em `POST /auth/login` — força bruta irrestrita |
| A5 | Gestão de Acessos | Token JWT armazenado em `localStorage` — vulnerável a XSS |
| A6 | Infra | `python-jose 3.3.0` com CVEs conhecidos na biblioteca JWT |
| A7 | Infra | `.env.example` com senha real `DB_PASSWORD=gestora2024` |
| A8 | Controladoria | `preview.html` acessível publicamente com API key exposta |
| A9 | Guardião | Rotas de cron bypassáveis quando `GUARDIAO_CRON_SECRET` não configurado |

---

## Achados MÉDIOS (seleção)

| # | Módulo | Achado |
|---|---|---|
| M1 | Organograma | Path traversal em `GET /api/organograma/photos/{filename}` |
| M2 | Comissionamento | `billing_installments` sem `UniqueConstraint` — duplicidade de parcelas só em código |
| M3 | Faturamento | `_kb_to_mb` subestima excedente em 1024x para consumo >1GB |
| M4 | Faturamento | `DELETE /billing/cycles/{id}` protegido por permissão errada |
| M5 | Infra | Backups no mesmo disco (sem offsite) |
| M6 | Infra | Headers HTTP de segurança ausentes (HSTS, CSP, X-Frame-Options) |
| M7 | Guardião | Endpoints auth legados ativos com JWT_SECRET hardcoded |
| M8 | Estoque | SHEET_IDs de Saída/Cancelamento possivelmente não configurados em produção |
| M9 | Estoque | Planilhas de Saída/Cancelamento públicas no Google |
| M10 | Cobrança | `emails_validos()` descarta silenciosamente endereços além do 3º |
| M11 | Controladoria | `autoSyncIfStale()` sempre sincroniza (ignora staleness) — risco de rate limit |
| M12 | Gestão de Acessos | Sem headers HTTP de segurança (X-Frame-Options, CSP, HSTS) |

---

## Relatórios Individuais

| Relatório | Módulo | Achados |
|---|---|---|
| [01_faturamento.md](01_faturamento.md) | Motor de Faturamento | 12 achados (1 crítico, 3 altos) |
| [02_comissionamento.md](02_comissionamento.md) | Comissionamento | 10 achados (0 críticos, 0 altos) |
| [03_cobranca_logistica.md](03_cobranca_logistica.md) | Cobrança / Boletos Itaú | 10 achados (0 críticos, 0 altos) |
| [04_controladoria.md](04_controladoria.md) | Controladoria | 4 achados (0 críticos, 1 alto) |
| [05_guardiao.md](05_guardiao.md) | Guardião | 5 achados (1 crítico, 1 alto) |
| [06_estoque.md](06_estoque.md) | Estoque | 4 achados (0 críticos, 0 altos) |
| [07_organograma.md](07_organograma.md) | Organograma | 3 achados (0 críticos, 0 altos) |
| [08_gestao_acessos.md](08_gestao_acessos.md) | Gestão de Acessos | 12 achados (1 crítico, 2 altos) |
| [09_seguranca_infra.md](09_seguranca_infra.md) | Segurança / Infraestrutura | 19 achados (3 críticos, 4 altos) |

---

## Plano de Ação Recomendado

### Semana 1 — Críticos (antes do próximo faturamento)
1. **C2** Verificar `SECRET_KEY` em produção — 5 minutos
2. **C1** `ALTER TABLE billing_adjustments ALTER COLUMN client_id DROP NOT NULL;` — 5 minutos
3. **C3** Desabilitar login root por senha no SSH — 10 minutos
4. **C6** Configurar `GUARDIAO_DATABASE_URL` em produção — 30 minutos
5. **A8** Remover `preview.html` do nginx — 5 minutos
6. **M1** Path traversal no organograma — 1 hora

### Semana 2 — Altos operacionais
7. **C4** Adicionar `USER app` nos Dockerfiles
8. **C5** Criar usuário PostgreSQL com permissões mínimas
9. **A1** Validação de tamanho/MIME no upload de arquivos
10. **A4** Rate limiting no endpoint de login
11. **A9** Configurar `GUARDIAO_CRON_SECRET` em produção

### Próximo sprint — Médios
12. **M2** `UniqueConstraint` em `billing_installments`
13. **M3** Corrigir `_kb_to_mb`
14. **M5** Backup offsite (DigitalOcean Spaces)
15. **M6/M12** Headers HTTP de segurança no nginx
16. **A6** Atualizar `python-jose`

---

## Pontos Positivos do Sistema

- SQL injection: **não encontrado** em nenhum módulo (parâmetros nomeados usados corretamente)
- Dados sensíveis nos logs: **não encontrado**
- API docs (`/docs`, `/redoc`): **desativados em produção**
- Cobrança: disjuntores, idempotência, proteção contra forjamento de devoluções — **bem implementados**
- IMAP: somente leitura (`BODY.PEEK`), certificado SSL validado — **correto**
- Feriados nacionais + Carnaval + Sexta Santa + Corpus Christi — **calculados corretamente**
- Gestão de Acessos: bcrypt correto, `is_active` verificado em cada request, escopo de gestor de área — **corretos**
- Estoque: 17/17 rotas autenticadas — **melhor postura entre os módulos**

---

## Metodologia

Auditoria realizada por 9 agentes em paralelo em 2026-12-31. Cada agente leu os arquivos fonte sem fazer nenhuma alteração. Os achados foram verificados contra o código antes de serem relatados.
