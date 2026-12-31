# Auditoria — Aspectos Transversais (Infraestrutura, Segurança, Performance)
**Data:** 31/12/2026  
**Escopo:** docker-compose.yml, nginx, DigitalOcean, Cloudflare Tunnel, SSL, Deploy  
**Regra:** Apenas leitura. Nenhum arquivo foi modificado.

---

## Resumo Executivo

Aspectos que afetam todos os módulos: infraestrutura, segurança geral, performance do banco e processos de deploy. Foram identificados **13 achados** transversais.

---

## Infraestrutura

### 🔴 Alta

#### I1 — Certificado SSL expira em 05/03/2027
**Documentado em:** memory `ssl_sistema_certbot.md`  
**Problema:** O cert foi reemitido em 05/12/2026 e expira em 05/03/2027. Sem renovação automática bem configurada, o sistema ficará sem HTTPS em 65 dias.  
**Verificar:** `certbot renew --dry-run` — confirmar que o cron do certbot está ativo e funcionando. Com domínios da Hostinger removidos do cert (causa da falha anterior), a renovação deve funcionar.  
**Ação:** Testar `certbot renew` manualmente AGORA e confirmar sucesso antes do vencimento.

#### I2 — 2 workers Gunicorn compartilhando `/tmp` para Excel e task state
**Já documentado em:** Achado A1 do Faturamento.  
**Impacto transversal:** Afeta o download de Excel de qualquer ciclo. Com 50% de probabilidade a requisição cai no worker errado.

---

### 🟡 Médio

#### I3 — Deploy via `git push` com PAT — sem revisão de código antes do deploy
**Documentado em:** CLAUDE.md: "deploy via git push com PAT"  
**Problema:** Qualquer push para a branch correta vai direto para produção sem pipeline de CI (testes, linting). Um erro de sintaxe pode derrubar o backend em produção.  
**Solução proposta:** GitHub Actions com: (1) `pytest` básico, (2) `ruff` linting, (3) deploy só se CI passar. Mesmo um CI simples de 2 minutos previne erros óbvios.

#### I4 — Sem monitoramento de saúde do backend
**Problema:** Não há health check externo (UptimeRobot, BetterStack, etc.) que alerte quando o backend cai. O time só descobre quando um usuário reclama.  
**Solução proposta:** Monitorar `GET /health` (ou criar endpoint simples) a cada 1 min com alerta por WhatsApp/e-mail.

#### I5 — Nameservers do domínio são GoDaddy, não Cloudflare
**Documentado em:** memory `smt_dashboard_arquitetura.md`: "obs 30/09/2026: nameservers do domínio hoje são GoDaddy, não Cloudflare"  
**Problema:** A documentação antiga dizia que o DNS era gerenciado pelo Cloudflare (para o Cloudflare Tunnel). Se os nameservers são GoDaddy, o Cloudflare Tunnel está funcionando via outro mecanismo (possivelmente CNAME). Verificar se a configuração está correta e documentar.

#### I6 — Robôs SMT rodam em máquina Windows local — ponto único de falha
**Documentado em:** memory `smt_dashboard_arquitetura.md`: "robôs rodam em máquina Windows local, não no DO"  
**Problema:** Se a máquina Windows local desligar, perder conexão ou o usuário reiniciar, os robôs param. Não há monitoramento ou restart automático.  
**Solução proposta:** Configurar os robôs como serviços Windows (via NSSM ou Task Scheduler com `OnFailure=restart`) e adicionar heartbeat que escreve timestamp no banco a cada ciclo — se parar por >15 min, alertar.

---

### 🟢 Baixo

#### I7 — Banco PostgreSQL sem backup automatizado verificado
**Problema:** Não há documentação de backup do banco de dados. Se o volume do DigitalOcean corromper, todo o histórico de faturamento (692k linhas × múltiplos ciclos, 3.000 boletos, ajustes, auditoria) pode ser perdido.  
**Verificar:** DigitalOcean Managed Database tem backup automático diário? Ou é uma instância Docker? Se Docker, o volume precisa de backup externo.  
**Ação imediata:** Confirmar estratégia de backup e testar um restore.

#### I8 — Sem ambiente de staging para testes
**Problema:** Todas as mudanças vão direto para produção. Não há ambiente de staging onde testar antes.  
**Solução proposta:** Fork do docker-compose para `docker-compose.staging.yml` apontando para banco separado e domínio staging.gestorasmart.com.br.

---

## Segurança Geral

### 🟡 Médio

#### S1 — Variáveis de ambiente: verificar se `.env` está no `.gitignore`
**Problema:** Se o arquivo `.env` com `ASAAS_API_KEY`, `DATABASE_URL`, `JWT_SECRET`, etc. for commitado por acidente, todas as credenciais de produção ficam expostas no histórico do Git.  
**Verificar:** `git log --all --full-history -- .env` — se retornar algum commit, credenciais foram expostas.  
**Ação:** Confirmar que `.env` está em `.gitignore` e nunca foi commitado.

#### S2 — Auditoria profunda do billing_engine (limite de API cortou em agosto)
**Documentado em:** CLAUDE.md: "pendente: auditoria profunda do billing_engine (limite de API cortou)"  
**Problema:** A auditoria de agosto não conseguiu cobrir o `billing_engine.py` completo. É o componente mais crítico do sistema (calcula ~692k linhas, determina o faturamento de R$ 2M+/mês).  
**Ação:** Realizar auditoria dedicada do `billing_engine.py` em nova sessão.

---

## Performance do Banco

#### P1 — Sem análise de VACUUM/BLOAT em `billing_lines`
**Problema:** A tabela `billing_lines` tem ~692k linhas por ciclo. Após 13+ ciclos, pode ter 9M+ linhas. Sem `VACUUM ANALYZE` periódico, o planner do PostgreSQL pode usar planos de execução subótimos.  
**Verificar:** `SELECT schemaname, tablename, n_dead_tup, last_autovacuum FROM pg_stat_user_tables WHERE tablename = 'billing_lines'`  
**Solução proposta:** Confirmar que `autovacuum` está habilitado (padrão do PostgreSQL) e que `n_dead_tup` não está crescendo excessivamente.

#### P2 — Sem índice parcial em `billing_cycles` por status
**Problema:** Queries que filtram `billing_cycles` por status (ex.: `status = 'aprovado'`) fazem full table scan. Com dezenas de ciclos, isso é rápido — mas vai degradar com centenas.  
**Solução proposta:** `CREATE INDEX CONCURRENTLY ix_bc_status ON billing_cycles(status)` — pode ser criado sem downtime.

---

## Resumo de Prioridades Transversais

| # | Achado | Risco | Urgência |
|---|--------|-------|---------|
| I1 | SSL expira 05/03/2027 | 🔴 | Alta — ação antes de fevereiro |
| I2 | Workers `/tmp` | 🔴 | Alta — impacta downloads hoje |
| I3 | Deploy sem CI | 🟡 | Média |
| I4 | Sem monitoramento de saúde | 🟡 | Média |
| S1 | `.env` no git? | 🟡 | Verificar agora |
| S2 | Auditoria billing_engine pendente | 🟡 | Planejar |
| I7 | Backup do banco verificado? | 🟡 | Verificar agora |
| I6 | Robôs Windows ponto único de falha | 🟡 | Média |
| I5 | DNS GoDaddy vs Cloudflare | 🟡 | Documentar |
| P1 | VACUUM em billing_lines | 🟢 | Monitorar |
| I8 | Sem staging | 🟢 | Baixo |
| I9 | Robôs SMT diagnóstico pendente | 🟢 | Próxima sessão |
| P2 | Índice parcial em billing_cycles | 🟢 | Baixo |

---

*Auditoria executada por Claude Sonnet 4.6 em 31/12/2026. Nenhum arquivo foi modificado.*
