# Auditoria — Infraestrutura e Deploy

**Data:** 31/12/2026  
**Escopo:** Docker Compose, DigitalOcean, Cloudflare Tunnel, SSL/TLS, banco de dados, backup

---

## 1. Status geral

O sistema roda em um Droplet DigitalOcean com Docker Compose. Deploy via `git push` com PAT (Personal Access Token). Certbot gerencia o SSL. Cloudflare Tunnel expõe o sistema externamente.

**Resultado da auditoria:** Arquitetura funcional mas com pontos de atenção em backup e monitoramento.

---

## 2. Riscos identificados

### 🔴 Certificado SSL vence em 05/03/2027

O certbot foi reemitido em 05/12/2026 após expiração (problema: incluía domínios da Hostinger). O novo certificado cobre apenas `sistema.gestorasmart.com.br` e vence em 05/03/2027.  
**Recomendação:** Configurar renovação automática (`certbot renew --quiet` via cron ou `--deploy-hook`). Verificar que o cron de renovação está ativo no servidor:
```bash
crontab -l  # deve ter: 0 12 * * * certbot renew --quiet
```

### 🟠 Sem monitoramento de uptime

O sistema não tem monitoramento externo de disponibilidade. Se o servidor cair, ninguém é notificado até alguém tentar acessar.  
**Recomendação:** Configurar monitoramento simples (UptimeRobot gratuito ou similar) para alertar por e-mail quando o sistema ficar indisponível.

### 🟠 Deploy com PAT no servidor

O deploy usa um Personal Access Token do GitHub armazenado no servidor para fazer `git pull`. Se o PAT vazar, alguém pode fazer pull do código. Se o GitHub revogar o PAT, o deploy para.  
**Recomendação:** Usar SSH key em vez de PAT para o `git pull`. SSH keys são mais seguras e não expiram por inatividade.

### 🟠 Sem backup automático do banco PostgreSQL

Não foi encontrado backup automático configurado para o PostgreSQL. O banco contém todos os dados financeiros do sistema (~692k linhas por ciclo + histórico completo).  
**Recomendação crítica:** Configurar backup diário com `pg_dump` e envio para armazenamento externo (S3, DigitalOcean Spaces). Reter últimos 30 dias:
```bash
# Adicionar ao crontab do servidor:
0 3 * * * pg_dump -U postgres gestora_smart | gzip > /backups/$(date +\%Y\%m\%d).sql.gz
# + script de upload para Spaces
```

### 🟡 Logs do Docker sem rotação configurada

Os logs do Docker Compose crescem indefinidamente. Com um sistema em produção há meses, os logs podem estar consumindo gigabytes de disco.  
**Recomendação:** Adicionar ao `docker-compose.yml`:
```yaml
logging:
  driver: "json-file"
  options:
    max-size: "50m"
    max-file: "5"
```

### 🟡 Cloudflare Tunnel — nameservers na GoDaddy, não Cloudflare

Verificado em 30/09/2026: os nameservers do domínio estão na GoDaddy. O Cloudflare Tunnel funciona independente dos nameservers, mas a configuração completa do Cloudflare (CDN, WAF, proteção DDoS) não está ativa.  
**Recomendação:** Avaliar migrar nameservers para Cloudflare para aproveitar proteção adicional.

### 🟡 Dois workers no backend sem sessão compartilhada

O backend roda com 2 workers (Gunicorn/Uvicorn). Advisory locks (`pg_advisory_lock`) são usados corretamente para cobrança (já implementado). Mas qualquer estado em memória (cache de config, etc.) é duplicado entre workers e pode ficar inconsistente.  
**Recomendação:** Verificar se há variáveis em memória que deveriam estar no banco ou em Redis e estão sendo compartilhadas incorretamente entre workers.

---

## 3. Banco de dados

### 🟡 Sem índice em `asaas_payments_sync` para buscas frequentes

A tabela de pagamentos do Asaas é consultada frequentemente para o comissionamento e para o painel. Verificar se há índices em `(cnpj, due_date)` ou `(external_reference)`.  
**Recomendação:** Executar `EXPLAIN ANALYZE` nas queries mais frequentes da aba Comissionamento e da Régua de Cobrança.

### 🟡 Tabelas dormentes ocupam espaço

`ai_analyses` e `operational_diagnoses` existem no banco mas não são usadas. Com PostgreSQL, tabelas vazias têm overhead mínimo, mas confundem.  
**Recomendação:** Dropar em uma migration programada (não urgente).

### 🟢 Índices compostos em `billing_lines` bem configurados

`ix_bl_cycle_smart(cycle_id, id_smart)` e `ix_bl_cycle_status(cycle_id, status)` cobrem os principais padrões de acesso. Positivo.

---

## 4. Oportunidades de melhoria

### 🟢 Healthcheck para todos os serviços no Docker Compose

Apenas o Guardião foi mencionado sem healthcheck. Verificar se o backend FastAPI e o frontend têm healthchecks configurados.  
**Recomendação:** Adicionar ao backend:
```yaml
healthcheck:
  test: ["CMD", "curl", "-f", "http://localhost:8000/health"]
  interval: 30s
  timeout: 10s
  retries: 3
```

### 🟢 `.env` de produção sem template versionado

Não há um `.env.example` no repositório com todas as variáveis necessárias. Se o servidor precisar ser recriado, pode faltar alguma variável de configuração crítica.  
**Recomendação:** Criar `.env.example` com todas as chaves (sem valores) e commitar no repositório.

---

## 5. Positivos confirmados

- Docker Compose orquestra todos os serviços corretamente
- SSL com certbot funcionando (após reemissão em dez/2026)
- Deploy via git push simples e reversível
- Cloudflare Tunnel funcional para acesso externo
- Advisory locks implementados para operações críticas (WhatsApp, e-mail)
- Banco PostgreSQL 16 com suporte a todas as features usadas
