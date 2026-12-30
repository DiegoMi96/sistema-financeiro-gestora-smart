# Infraestrutura — Documentação Técnica

**Sistema Gestora Smart | Infraestrutura e Deploy**  
Atualizado: 2026-12-30

---

## Visão Geral

O sistema roda em um servidor **DigitalOcean** com Docker Compose. O acesso externo é feito via **Cloudflare Tunnel** apontando para o nginx local.

**IP do servidor:** `147.182.143.83`  
**URL de produção:** `https://sistema.gestorasmart.com.br`  
**DNS:** GoDaddy (atenção: não é Cloudflare — ver nota abaixo)

---

## Stack de produção

```
Internet → Cloudflare Tunnel → nginx (host) → Docker containers
```

| Container | Porta local | Descrição |
|---|---|---|
| `backend` | `127.0.0.1:8000` | FastAPI (Python 3.12) |
| `frontend` | `127.0.0.1:4000` | React 18 + Vite (servido pelo nginx do container) |
| `db` | `127.0.0.1:5432` | PostgreSQL 16 |
| `guardiao` | `127.0.0.1:3002` | Next.js (Guardião do Thalles) |
| `estoque` | `127.0.0.1:3003` | Next.js (Controle de Estoque do Thalles) |

> **Segurança:** todas as portas publicam APENAS em `127.0.0.1`. O Docker ignora o `ufw` em portas publicadas — esse binding em loopback é a única proteção real contra acesso externo direto.

---

## Acesso ao servidor

### SSH
```bash
ssh root@147.182.143.83
```

### Acesso ao banco de fora (túnel SSH)
```bash
ssh -L 5432:127.0.0.1:5432 root@147.182.143.83
# Depois conectar em localhost:5432
```

---

## Deploy

### Publicar mudanças no sistema principal

```bash
# No servidor:
cd /opt/gestora-smart
git pull
docker compose build backend && docker compose up -d backend
# Para o frontend também:
docker compose build frontend && docker compose up -d frontend
```

### Publicar mudanças na Controladoria (sem rebuild)

```bash
cd /opt/gestora-smart
git pull
# O nginx serve o arquivo estático diretamente — sem rebuild necessário
```

---

## SSL / TLS

- **Certificado:** Let's Encrypt via certbot
- **Domínio coberto:** `sistema.gestorasmart.com.br` (apenas o sistema principal)
- **Vencimento atual:** 05/03/2027
- **Histórico:** certificado expirou em 05/12/2026 por incluir domínios da Hostinger. Reemitido só para o domínio do sistema.

**Para renovar:**
```bash
certbot renew
```

---

## Backup do banco

Configurado em cron do root, scripts em `/opt/backups/`:

| Tipo | Frequência | Retenção |
|---|---|---|
| Diário | 02:30 | 7 dias |
| Semanal | Todo domingo | 5 semanas |
| Mensal | Todo dia 1 | 6 meses |

Backup inclui: `pg_dump -Fc` do banco + `.env` + `docker-compose.yml` + nginx + uploads.

**Teste de restauração:** todo domingo às 04:30 — restaura em banco temporário, compara contagens, apaga.

> **Atenção:** as cópias ficam no **mesmo disco do servidor**. Sem cópia offsite ainda (DigitalOcean Backups/Spaces ou cópia para o Mac local — decisão pendente).

---

## Configurações de nginx importantes

```nginx
# Timeout estendido para o endpoint de leitura de planilha grande
location = /api/comissionamento/parse-planilha {
    proxy_read_timeout 900s;
}

# Timeout padrão para todas as outras rotas /api/
location /api/ {
    proxy_read_timeout 300s;
}
```

---

## Variáveis de ambiente (`.env`)

| Variável | Uso |
|---|---|
| `DATABASE_URL` | Conexão com o PostgreSQL |
| `SECRET_KEY` | Chave de assinatura JWT |
| `ASAAS_API_KEY` | Chave de produção do Asaas (leitura) |

Configurações sensíveis (SMTP, Umbler, chave sandbox do Asaas, credenciais Google) ficam em `system_settings` no banco de dados (gerenciadas pela tela de Configurações).

---

## Robôs SMT

Os robôs SMT rodam em uma **máquina Windows local** na Gestora Smart, não no servidor DigitalOcean.

O sistema em `smt.gestorasmart.com.br` é acessado via **Cloudflare Tunnel** real da máquina Windows (não pelo servidor DO).

> **Atenção sobre DNS:** os nameservers do domínio `gestorasmart.com.br` hoje estão na **GoDaddy**, não na Cloudflare. Qualquer mudança de DNS deve ser feita na GoDaddy.

---

## Cuidados com scripts em produção

1. **Nunca importar `app.main`** em um processo novo — roda migrações e pode esperar lock
2. **Verificar por HTTP** em `127.0.0.1:8000` (não direto no banco)
3. **Restart do backend obrigatório** após criar tabelas novas (`docker restart gestora-smart-backend-1`)
4. **Aguardar 2× "Started server process"** nos logs depois de publicar com tabela nova (dois workers)
5. **Cooldown de 10 s** em `/cobranca/gerar` (rate limit 429)

---

## Como verificar o estado do sistema

```bash
# Ver status dos containers
docker compose ps

# Ver logs do backend em tempo real
docker compose logs -f backend

# Ver os últimos erros
docker compose logs backend | grep "❌\|ERROR\|Exception"

# Reiniciar um container específico
docker restart gestora-smart-backend-1
```
