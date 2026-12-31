# Auditoria Completa do Sistema — Resumo Executivo
**Data:** 31/12/2026  
**Escopo:** Varredura completa de todos os módulos (leitura apenas — nenhum código foi alterado)  
**Módulos auditados:** Faturamento, Comissionamento, Cobrança/Logística, Controladoria, Guardião, Estoque, Organograma, Gestão de Acessos

---

## Contagem de Achados

| Severidade | Quantidade |
|---|---|
| 🔴 Crítico | 7 |
| 🟠 Alto | 11 |
| 🟡 Médio | 15+ |
| ✅ Sem problema | maioria dos módulos |

---

## 🔴 CRÍTICOS — Ação Imediata (esta semana)

### C1 — `billing_adjustments.client_id` NOT NULL (Faturamento)
**Impacto:** Todo ajuste manual falha com erro de banco de dados em produção.  
**Solução:** `ALTER TABLE billing_adjustments ALTER COLUMN client_id DROP NOT NULL;` + reiniciar backend.  
**Risco:** Baixo — só torna nullable um campo que nunca é preenchido (identidade é por `id_smart`).  
**Tempo:** 5 minutos.

---

### C2 — `SECRET_KEY` com valor padrão no código (Segurança)
**Arquivo:** `backend/app/config.py`  
**Impacto:** Se o `.env` de produção não sobrescrever a chave, qualquer pessoa com acesso ao repositório pode forjar tokens JWT de Admin.  
**Solução:** Verificar imediatamente se `SECRET_KEY` está definida no `.env` do servidor DigitalOcean.  
**Risco:** Zero — só verificar e corrigir a variável de ambiente.  
**Tempo:** 5 minutos.

---

### C3 — SSH root com autenticação por senha habilitada (Infraestrutura)
**Impacto:** Logs do servidor mostram 75.000+ tentativas de invasão. Um atacante que acertar a senha tem acesso root ao servidor inteiro.  
**Solução:** Em `/etc/ssh/sshd_config`: `PermitRootLogin no` + `PasswordAuthentication no`. Garantir que a chave SSH está configurada antes.  
**Risco:** Médio — se aplicar sem ter chave SSH configurada, perde acesso ao servidor.  
**Tempo:** 10 minutos (com cuidado).

---

### C4 — Containers Docker rodando como root (Infraestrutura)
**Impacto:** Qualquer vulnerabilidade que permita execução de código no container resulta em root no host.  
**Solução:** Adicionar `user: "1000:1000"` no `docker-compose.yml` + criar usuário não-root nos Dockerfiles.  
**Risco:** Médio — pode quebrar permissões de volumes. Testar em desenvolvimento antes.  
**Tempo:** 2 horas.

---

### C5 — PostgreSQL com superusuário (Infraestrutura)
**Impacto:** Se existir vulnerabilidade de SQL injection, o atacante pode executar `COPY TO PROGRAM` (executa comandos no sistema operacional).  
**Solução:** Criar usuário limitado (`CREATE USER gestora_app PASSWORD '...'; GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES TO gestora_app;`) e atualizar `DATABASE_URL`.  
**Risco:** Médio — pode quebrar operações que precisam de permissões especiais. Testar.  
**Tempo:** 1 hora.

---

### C6 — `GUARDIAO_DATABASE_URL` não configurada (Guardião)
**Impacto:** O módulo Guardião está completamente inoperante em produção.  
**Solução:** Configurar a variável no `.env` do servidor com a URL real do banco Neon.  
**Risco:** Baixo — apenas adicionar variável de ambiente.  
**Tempo:** 30 minutos.

---

### C7 — `SHEET_IDs` de Saída/Cancelamento do Estoque não configurados (Estoque)
**Impacto:** As funcionalidades de Saída e Cancelamento do Controle de Estoque estão inoperantes desde agosto/2026.  
**Solução:** Configurar `SAIDA_SHEET_ID` e `CANCELAMENTO_SHEET_ID` no `.env` do servidor.  
**Risco:** Zero — apenas variáveis de ambiente.  
**Tempo:** 15 minutos.

---

## 🟠 ALTOS — Planejar para próximas 2 semanas

### A1 — Sem rate limiting no login (Segurança)
**Arquivo:** `backend/app/routers/auth.py` — `POST /auth/login`  
**Impacto:** Ataque de força bruta pode testar senhas ilimitadamente.  
**Solução:** Implementar bloqueio após 5 tentativas em 1 minuto por IP (ex.: `slowapi`).

### A2 — JWT armazenado em `localStorage` (Segurança)
**Impacto:** Vulnerável a ataques XSS — script malicioso pode roubar o token de Admin.  
**Solução:** Migrar para cookies `HttpOnly; Secure; SameSite=Strict`.  
**Risco:** Alto — requer mudança no frontend e backend. Planejar com cuidado.

### A3 — Arquivo temporário de Excel é worker-local (Faturamento)
**Impacto:** Com 2 workers do Uvicorn, 50% das tentativas de download do Excel falham (arquivo gerado num worker, download tentado no outro).  
**Solução:** Salvar o Excel no banco (bytea) ou usar volume Docker compartilhado.

### A4 — Race condition na criação de ciclo (Faturamento)
**Impacto:** Upload duplo simultâneo cria dois ciclos para o mesmo mês.  
**Solução:** Advisory lock de banco por `(ano, mes)` antes de criar ciclo.

### A5 — Advisory lock do WhatsApp pode ficar órfão (Cobrança)
**Impacto:** Se o worker travar durante envio, o lock nunca é liberado, travando o canal por horas.  
**Solução:** Usar `pg_advisory_xact_lock` (libera automaticamente com a transação) em vez de `pg_advisory_lock`.

### A6 — Login da Controladoria não integrado (Controladoria)
**Impacto:** Ex-funcionários retêm acesso ao dashboard financeiro mesmo após desativados no sistema principal.  
**Solução:** Unificar autenticação — verificar token JWT do sistema principal no dashboard.

### A7 — Credencial Google Sheets armazenada no banco (Controladoria)
**Impacto:** Se o banco vazar, a chave do Google Service Account fica exposta.  
**Solução:** Mover para variável de ambiente ou cofre de segredos.

### A8 — Path traversal em `/photos/{filename}` (Organograma)
**Impacto:** Requisição para `/photos/../../../etc/passwd` pode ler arquivos do sistema.  
**Solução:** Validar que o nome do arquivo não contém `..` e usar `os.path.basename()`.  
**Risco:** Baixo da correção.

### A9 — `preview.html` público com API key exposta (Controladoria)
**Impacto:** Arquivo acessível sem autenticação contém chave de API.  
**Solução:** Remover o arquivo ou proteger com autenticação.

### A10 — SSL vence em 05/03/2027 (Infraestrutura)
**Impacto:** Sistema fica inacessível quando o certificado vencer.  
**Solução:** Verificar se `certbot renew` está configurado no cron do servidor (`crontab -l`).  
**Tempo:** 10 minutos para verificar.

### A11 — Servidor Node legado na porta 3000 ainda ativo (Infraestrutura)
**Impacto:** Superfície de ataque adicional; possível divergência de dados entre legado e FastAPI.  
**Solução:** Desligar o serviço legado após confirmar que nenhum processo depende dele.

---

## 🟡 MÉDIOS — Backlog (próximo mês)

| # | Área | Achado |
|---|---|---|
| M1 | Faturamento | Upload sem validação de tipo/tamanho — arquivo malicioso poderia ser enviado |
| M2 | Faturamento | `delete_cycle` aceita permissão `can_upload_files` — analista pode deletar ciclo em REVISÃO |
| M3 | Cobrança | Estado WhatsApp "processando" pode ficar para sempre — expirar após 48h |
| M4 | Comissionamento | Sem extrato histórico gravado — cálculo retroativo muda com dados novos |
| M5 | Comissionamento | Motor sem testes automatizados — alteração pode introduzir bug silencioso |
| M6 | Controladoria | Token SSO exposto em query string — aparece nos logs do nginx |
| M7 | Gestão de Acesso | Logout só no cliente — token JWT válido por 8h após logout |
| M8 | Infra | Sem backup automático documentado do PostgreSQL |
| M9 | Infra | Cache do Asaas não compartilhado entre workers — status desatualizado por até 30 min |
| M10 | Infra | Chamadas síncronas (`httpx`, `gspread`) bloqueiam o event loop async |
| M11 | Faturamento | PDF por cliente: layout aprovado pelo board, endpoint ainda não existe |
| M12 | CLAUDE.md | "Módulo de Contestação — NÃO INICIADO" contradiz 660 linhas implementadas |
| M13 | Organograma | Upload de fotos sem validação de magic bytes — SVG pode executar JS |
| M14 | Organograma | Sem política LGPD explícita para dados pessoais dos colaboradores |
| M15 | Estoque | Google Sheets sem controle de concorrência (duas escritas simultâneas) |

---

## ✅ O que está bem implementado

| Área | Positivo |
|---|---|
| **Segurança** | SQL injection não encontrado em nenhum módulo |
| **Segurança** | Senhas com bcrypt correto |
| **Segurança** | Permissões granulares por módulo validadas no backend |
| **Segurança** | API docs desabilitados em produção |
| **Segurança** | Postgres só escuta em 127.0.0.1 (não exposto) |
| **Faturamento** | Processamento em chunks de 50k linhas (RAM controlada) |
| **Faturamento** | Pré-geração do Excel na aprovação (download instantâneo) |
| **Cobrança** | Disjuntores automáticos do WhatsApp bem implementados |
| **Cobrança** | Idempotência perfeita (unique constraint etapa+boleto+canal) |
| **Cobrança** | Advisory locks corretos em operações concorrentes |
| **Cobrança** | Modo teste isolado (não consome número oficial) |
| **Itaú** | Upsert com ON CONFLICT (sem erro de duplicidade) |
| **Asaas** | Sandbox/produção bem separados (chaves diferentes) |
| **Asaas** | Rate limit com lock entre workers + retry 429 |
| **Estoque** | 17/17 rotas autenticadas (melhor postura entre os módulos) |
| **Gestão de Acesso** | Escopo de gestor de área implementado no backend |
| **Faturamento** | Fórmula CICLO_SQL correta (`vencimento - 1 mês`) |

---

## Plano de Ação por Semana

### Semana 1 (Críticos sem risco)
- [ ] C1 — `client_id` nullable (5 min)
- [ ] C2 — Verificar `SECRET_KEY` em produção (5 min)
- [ ] C6 — Configurar `GUARDIAO_DATABASE_URL` (30 min)
- [ ] C7 — Configurar `SHEET_IDs` do Estoque (15 min)
- [ ] A10 — Verificar cron do certbot (10 min)

### Semana 2 (Críticos com risco controlado)
- [ ] C3 — Desabilitar SSH root (garantir chave SSH antes)
- [ ] A8 — Path traversal no Organograma
- [ ] A9 — Remover `preview.html` público
- [ ] A11 — Desligar servidor Node legado
- [ ] A1 — Rate limiting no login

### Semana 3–4 (Altos)
- [ ] C4 — Containers como usuário não-root
- [ ] C5 — Usuário PostgreSQL limitado
- [ ] A3 — Excel em volume compartilhado
- [ ] A5 — Advisory lock do WhatsApp transacional
- [ ] A6 — Integrar login da Controladoria

### Próximo mês (Médios)
- [ ] A2 — JWT em HttpOnly cookie (impacto alto, planejar bem)
- [ ] M2 — Permissão correta no `delete_cycle`
- [ ] M8 — Configurar backup automático do PostgreSQL
- [ ] M11 — Implementar endpoint do PDF por cliente
- [ ] M12 — Atualizar CLAUDE.md (Contestação já iniciada)

---

## Relatórios Detalhados

| Módulo | Arquivo |
|---|---|
| Faturamento | [01_faturamento.md](01_faturamento.md) |
| Comissionamento | [02_comissionamento.md](02_comissionamento.md) |
| Cobrança / Logística | [03_cobranca_logistica.md](03_cobranca_logistica.md) |
| Controladoria | [04_controladoria.md](04_controladoria.md) |
| Guardião | [05_guardiao.md](05_guardiao.md) |
| Estoque | [06_estoque.md](06_estoque.md) |
| Organograma | [07_organograma.md](07_organograma.md) |
| Gestão de Acessos | [08_gestao_acessos.md](08_gestao_acessos.md) |
| Segurança + Infra | [09_seguranca_infra.md](09_seguranca_infra.md) |

---

*Auditoria realizada em 31/12/2026. Nenhum arquivo de código foi alterado.*
