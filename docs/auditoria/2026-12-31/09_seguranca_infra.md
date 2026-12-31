# Auditoria de Segurança e Infraestrutura — Gestora Smart
**Data:** 2026-12-31
**Escopo:** Segurança transversal e infraestrutura (Docker, secrets, SQL injection, dependências, SSL, backup, CORS)
**Tipo:** READ-ONLY — nenhuma alteração foi feita no sistema

---

## Resumo Executivo

O sistema tem uma base razoável de segurança (portas internas corretas, docs de API desligados em produção, parâmetros SQL majoritariamente seguros). Porém há **três riscos críticos de infraestrutura** que precisam de ação imediata:

1. **SSH com root+senha habilitados** em um servidor com 75.000 tentativas de invasão nos logs — aprovado para correção mas ainda não executado.
2. **Todos os containers rodam como root** — um `container escape` concederia acesso root ao host.
3. **PostgreSQL rodando como superusuário** (`postgres`) acessado pela aplicação — qualquer SQL injection bem-sucedida teria impacto irrestrito no banco.

Além disso, há dependências com CVEs conhecidos na pilha de autenticação (`python-jose`) e ausência de rate limit no endpoint de login — combinados com o SSH vulnerável, formam um vetor de acesso completo ao sistema.

---

## Arquivos Auditados

| Arquivo | Auditado |
|---|---|
| `docker-compose.yml` | Sim |
| `backend/Dockerfile` | Sim |
| `backend/app/main.py` | Sim |
| `backend/app/config.py` | Sim |
| `.env.example` | Sim |
| `backend/requirements.txt` | Sim |
| `frontend/package.json` | Sim |
| `frontend/nginx.conf` | Sim |
| `backend/app/routers/` (todos) | Sim — grep de padrões SQL e f-strings |
| `ops/backup_gestora.sh` | Sim |
| `ops/README.md` | Sim |
| `CLAUDE.md` (seção de pendências de segurança) | Sim |

---

## Achados

---

### ACHADO 01 — SSH com autenticação por senha habilitada (root)
**Severidade:** CRÍTICA
**Arquivo/Local:** Servidor de produção (host `147.182.143.83`) — fora do repositório
**Situação:** O servidor aceita login SSH com usuário `root` e senha. Os logs já registraram 75.000 tentativas de invasão. A correção (desabilitar autenticação por senha, usar só chave pública + fail2ban) foi aprovada pelo Diego mas não executada até a data desta auditoria.
**Impacto:** Acesso root completo ao servidor via força bruta ou credential stuffing. Comprometeria todos os dados financeiros, secrets, banco de dados e chaves de integração (Asaas, Google, Umbler, SMTP).
**Proposta:**
1. Adicionar chave SSH pública ao `~/.ssh/authorized_keys` do root antes de qualquer mudança.
2. Editar `/etc/ssh/sshd_config`: `PasswordAuthentication no`, `PermitRootLogin prohibit-password`.
3. `systemctl restart sshd` e testar acesso por chave antes de encerrar a sessão atual.
4. Instalar e configurar fail2ban: `apt install fail2ban` com policy para SSH (ban após 5 tentativas falhas).

---

### ACHADO 02 — Containers rodam como root
**Severidade:** CRÍTICA
**Arquivo:** `backend/Dockerfile` (linha 1 — sem diretiva `USER`)
**Situação:** O Dockerfile usa `FROM python:3.12-slim` mas nunca define um usuário não-privilegiado. O processo `uvicorn` dentro do container roda como UID 0 (root). O mesmo padrão afeta os serviços `frontend` (Nginx), `guardiao` e `estoque`.
**Impacto:** Se um atacante conseguir RCE via upload malicioso, path traversal ou vulnerabilidade de dependência, terá root dentro do container. Combinado com volumes montados (`uploads_data`, `estoque_data`), pode modificar arquivos do host acessíveis pelos volumes. Com namespaces de container não endurecidos (padrão DO Droplet), o risco de escape é real.
**Proposta:**
```dockerfile
# Adicionar ao backend/Dockerfile (antes do EXPOSE):
RUN groupadd --gid 1001 appgroup && \
    useradd --uid 1001 --gid 1001 --no-create-home appuser
USER appuser
```
Replicar o padrão nos Dockerfiles do `frontend`, `guardiao` e `estoque`. Verificar permissões dos volumes (`uploads_data`, `estoque_data`) após a mudança.

---

### ACHADO 03 — PostgreSQL acessado pela aplicação com usuário superusuário
**Severidade:** CRÍTICA
**Arquivo:** `docker-compose.yml` (linha 10), `config.py` (linha 11)
**Situação:** A aplicação conecta ao banco com `POSTGRES_USER: postgres` — o superusuário do PostgreSQL. Isso significa que qualquer SQL executado pela aplicação tem permissão para `CREATE DATABASE`, `DROP TABLE`, `COPY TO/FROM FILE`, etc.
**Impacto:** Se alguma SQL injection passar pelos controles atuais (ou se surgir em código futuro), o atacante terá controle total do banco. O superusuário também pode ler arquivos do sistema via `COPY TO PROGRAM`.
**Proposta:**
1. Criar usuário dedicado: `CREATE USER gestoraapp WITH PASSWORD 'senha_forte';`
2. Conceder só o necessário: `GRANT CONNECT ON DATABASE gestora_smart TO gestoraapp; GRANT USAGE ON SCHEMA public TO gestoraapp; GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO gestoraapp;`
3. Atualizar `DATABASE_URL` no `.env` de produção para usar `gestoraapp`.
4. O usuário `postgres` só deve ser acessado via `docker compose exec db` para manutenção.

---

### ACHADO 04 — python-jose: biblioteca JWT com CVE conhecido
**Severidade:** ALTA
**Arquivo:** `backend/requirements.txt` (linha 6: `python-jose[cryptography]==3.3.0`)
**Situação:** `python-jose` versão 3.3.0 tem CVEs conhecidos relacionados a algoritmos fracos e validação de claims JWT. Esta é a biblioteca usada em `core/security.py` para emitir e verificar todos os tokens de autenticação do sistema.
**Impacto:** Dependendo do CVE explorado, pode ser possível forjar tokens de autenticação ou escalar privilégios sem credenciais válidas.
**Proposta:** Substituir por `python-jose` atualizado (verificar se há nova versão sem CVE) ou migrar para `PyJWT` (ativemente mantido; API semelhante). Verificar se o algoritmo usado em `config.py` (`ALGORITHM: str = "HS256"`) é o único configurado (HS256 com chave forte é seguro; RS256 seria melhor para cenários multi-serviço).

---

### ACHADO 05 — Sem rate limit no endpoint de login
**Severidade:** ALTA
**Arquivo:** `backend/app/routers/auth.py`
**Situação:** O endpoint `POST /auth/login` não tem rate limiting, lockout por tentativas ou CAPTCHA. Qualquer atacante pode fazer milhares de tentativas de login por segundo.
**Impacto:** Força bruta de senhas de usuários, especialmente com listas de senhas comuns. Combinado com o ACHADO 01 (SSH), um atacante pode atacar tanto o SSH quanto o endpoint HTTP simultaneamente.
**Proposta:**
1. Implementar `slowapi` (rate limiter para FastAPI): `pip install slowapi` → decorator `@limiter.limit("10/minute")` no endpoint de login.
2. Adicionar lockout temporário após N tentativas falhas consecutivas (guardar contagem em `system_settings` ou Redis).
3. Curto prazo: configurar rate limit no nginx do host para a rota `/api/auth/login`.

---

### ACHADO 06 — `SECRET_KEY` e `DB_PASSWORD` com defaults fracos em código
**Severidade:** ALTA
**Arquivos:** `backend/app/config.py` (linhas 14 e 11), `docker-compose.yml` (linhas 41, 97, 136)
**Situação:**
- `config.py`: `SECRET_KEY: str = "TROQUE-ESTA-CHAVE-EM-PRODUCAO"` (default hardcoded no código Python)
- `config.py`: `DATABASE_URL: str = "postgresql://postgres:postgres@db:5432/gestora_smart"` (senha `postgres` como default)
- `docker-compose.yml`: `SECRET_KEY: ${SECRET_KEY:-TROQUE-EM-PRODUCAO-USE-OPENSSL-RAND-HEX-32}` (fallback)
- `docker-compose.yml`: `POSTGRES_PASSWORD: ${DB_PASSWORD:-gestora2024}` (fallback com senha fraca)

Se o `.env` de produção estiver ausente ou incompleto, o sistema sobe com chaves trivialmente conhecidas. Um JWT forjado com `SECRET_KEY = "TROQUE-ESTA-CHAVE-EM-PRODUCAO"` concederia acesso admin.
**Impacto:** Comprometimento total de autenticação e banco se `.env` não estiver corretamente configurado.
**Proposta:** Remover todos os defaults de segurança do código. Usar `Secret` do Pydantic sem fallback, fazendo o sistema falhar explicitamente na inicialização se a variável não estiver definida:
```python
SECRET_KEY: str  # sem default — falha se não definido
```
Rever o `.env` de produção para confirmar que as variáveis estão definidas corretamente.

---

### ACHADO 07 — `.env.example` com senha real (`gestora2024`)
**Severidade:** MÉDIA-ALTA
**Arquivo:** `.env.example` (linha 2: `DB_PASSWORD=gestora2024`)
**Situação:** O arquivo de exemplo do repositório contém uma senha concreta (`gestora2024`) que é exatamente o fallback usado no `docker-compose.yml`. Quem clonar o repositório e rodar `cp .env.example .env` terá uma senha que pode estar em uso em produção — e o repositório documenta isso.
**Impacto:** Se a senha de produção for `gestora2024` (o fallback do compose), qualquer pessoa com acesso ao repositório (ou que o encontrar versionado) conhece a senha do banco.
**Proposta:** Substituir por placeholder não-funcional:
```
DB_PASSWORD=SUBSTITUA_POR_SENHA_FORTE_AQUI
```
Verificar se a senha real de produção é `gestora2024` e, se for, trocá-la imediatamente.

---

### ACHADO 08 — Backups armazenados no mesmo disco do servidor
**Severidade:** MÉDIA
**Arquivo:** `ops/backup_gestora.sh`, `ops/README.md`
**Situação:** Os backups são gerados via `pg_dump` para `/opt/backups/gestora-smart/` — no mesmo disco do servidor de produção. O teste de restauração semanal existe e é positivo, mas o `ops/README.md` reconhece explicitamente: *"Não protege contra perda do servidor inteiro: as cópias estão no mesmo disco."*
**Impacto:** Falha de disco, corrupção de RAID, ataque de ransomware ou perda do Droplet (cancelamento acidental, falha de datacenter) resultam em perda de todos os dados financeiros sem recuperação.
**Proposta:**
1. Habilitar Snapshots automáticos do Droplet na DigitalOcean (adiciona ~20% ao custo mensal).
2. Ou: adicionar ao script um passo de envio para DigitalOcean Spaces (S3-compatible): `s3cmd put "$ARQ" s3://gestora-backup/`.
3. Ou: `rsync` para o Mac local do Diego via SSH após cada backup bem-sucedido.
4. Meta: pelo menos um backup fora do servidor.

---

### ACHADO 09 — Ausência de headers de segurança HTTP
**Severidade:** MÉDIA
**Arquivo:** `frontend/nginx.conf` (nginx dentro do container)
**Situação:** O nginx do container frontend não define nenhum header de segurança: sem `X-Frame-Options`, `X-Content-Type-Options`, `Content-Security-Policy` ou `Strict-Transport-Security`. O CLAUDE.md confirma: *"cabeçalhos de segurança (HSTS, CSP, X-Frame-Options, nosniff) [...] pendente"*.
**Impacto:**
- Sem `X-Frame-Options: DENY`: o sistema pode ser embutido em iframes de sites de terceiros (clickjacking).
- Sem `X-Content-Type-Options: nosniff`: o browser pode interpretar respostas com tipo MIME errado.
- Sem `Strict-Transport-Security`: o browser não força HTTPS mesmo depois do primeiro acesso seguro.
- Sem `Content-Security-Policy`: XSS via injeção de script tem impacto máximo.
**Proposta:** Adicionar ao nginx do host (que serve HTTPS) ou ao `frontend/nginx.conf`:
```nginx
add_header X-Frame-Options "DENY";
add_header X-Content-Type-Options "nosniff";
add_header Referrer-Policy "strict-origin-when-cross-origin";
add_header Strict-Transport-Security "max-age=31536000; includeSubDomains" always;
```
CSP requer mapeamento de fontes de scripts — fazer em etapa separada.

---

### ACHADO 10 — TLS 1.0/1.1 possivelmente habilitados no nginx do host
**Severidade:** MÉDIA
**Arquivo:** Configuração nginx do host (não versionada no repositório)
**Situação:** O CLAUDE.md menciona explicitamente *"TLS 1.0/1.1 habilitado no nginx"* como pendência de correção. Essas versões do protocolo TLS têm vulnerabilidades conhecidas (POODLE, BEAST) e foram deprecadas pelo IETF.
**Impacto:** Clientes antigos podem estabelecer conexões usando protocolos inseguros. Auditores de conformidade (PCI-DSS etc.) marcariam isso como falha.
**Proposta:** No arquivo de configuração do nginx do host, definir:
```nginx
ssl_protocols TLSv1.2 TLSv1.3;
ssl_ciphers ECDHE-ECDSA-AES128-GCM-SHA256:ECDHE-RSA-AES128-GCM-SHA256:...;
ssl_prefer_server_ciphers off;
```
Usar o gerador da Mozilla (https://ssl-config.mozilla.org/) com perfil "Intermediate" para a configuração completa.

---

### ACHADO 11 — Guardião e Estoque usando Node 18 (EOL desde abril/2025)
**Severidade:** MÉDIA
**Arquivo:** `guardiao/Dockerfile`, `estoque/Dockerfile` (não auditados diretamente, inferido do CLAUDE.md)
**Situação:** O CLAUDE.md registra *"Guardião em Node 18 (sem suporte desde abr/2025)"*. Node 18 deixou de receber patches de segurança.
**Impacto:** Vulnerabilidades descobertas no Node.js após abril/2025 não serão corrigidas. Dependências que requerem Node 20+ podem não instalar corretamente.
**Proposta:** Atualizar os Dockerfiles do `guardiao` e `estoque` para `FROM node:20-alpine` (LTS atual) ou `FROM node:22-alpine`. Testar o build antes de publicar em produção.

---

### ACHADO 12 — Secrets de integração em texto puro na tabela `system_settings`
**Severidade:** MÉDIA
**Arquivo:** `backend/app/routers/settings.py` (inferido do CLAUDE.md)
**Situação:** Chaves de API do Asaas (produção e sandbox), credenciais SMTP/IMAP (usuário+senha do e-mail financeiro), token da Umbler (WhatsApp) e credenciais do Google Sheets ficam armazenados como texto puro na tabela `system_settings` do PostgreSQL.
**Impacto:** Qualquer acesso ao banco (DBA, backup vazado, SQL injection) expõe todas as chaves de integração simultaneamente. Uma senha de e-mail comprometida pode ser usada para ler a caixa do financeiro.
**Proposta (curto prazo):** Garantir que backups do banco (que incluem `system_settings`) tenham permissão 600 e nunca sejam enviados sem criptografia — o script atual já faz `chmod 600`, o que é positivo.
**Proposta (médio prazo):** Criptografar os campos sensíveis em repouso usando `cryptography.fernet` (já disponível via `python-jose[cryptography]`): armazenar o valor cifrado na tabela e a chave de cifração separada (variável de ambiente `SETTINGS_ENCRYPTION_KEY`).

---

### ACHADO 13 — Cloudflare Tunnel: headers de origem não validados no backend
**Severidade:** MÉDIA
**Arquivo:** `backend/app/main.py` (middleware CORS), nginx do host
**Situação:** O sistema usa Cloudflare Tunnel para expor o site. O Cloudflare pode injetar headers como `CF-Connecting-IP` e `CF-Ray`, mas o backend não valida que as requisições que chegam ao nginx/backend vieram realmente pelo Cloudflare (via `CF-Access-Client-Id` ou similar).
**Impacto:** Se um atacante descobrir o IP do Droplet (via leaks em cabeçalhos, DNS, registros históricos), pode acessar o backend diretamente, bypassando proteções do Cloudflare (WAF, rate limit, bot management). O Cloudflare Tunnel resolve parcialmente isso, mas o endpoint do backend em `127.0.0.1:8000` pode estar acessível por outras rotas no host.
**Proposta:** Verificar se o nginx do host é o único ponto de entrada para o backend. Confirmar que `0.0.0.0:8000` não está aberto no firewall do host (já mitigado parcialmente pelo bind em `127.0.0.1` no docker-compose). Para máxima proteção, configurar Cloudflare Access + validar o header `CF-Access-Jwt-Assertion` no nginx.

---

### ACHADO 14 — Upload de foto do organograma sem validação de tipo de arquivo
**Severidade:** MÉDIA
**Arquivo:** `backend/app/routers/organograma.py` (inferido do CLAUDE.md: *"foto do organograma aceita qualquer extensão"*)
**Situação:** O endpoint de upload de fotos do organograma não valida a extensão ou o magic bytes do arquivo enviado. O nginx do host aceita até 500 MB.
**Impacto:** Upload de arquivo malicioso (script PHP, executável, HTML com JS malicioso) que poderia ser servido como estático. Risco de DoS via arquivos grandes.
**Proposta:**
1. Validar magic bytes (não só extensão) no backend: `imghdr.what()` ou `python-magic`.
2. Limitar tipos aceitos a `image/jpeg`, `image/png`, `image/webp`.
3. Limitar tamanho do arquivo de foto a 5 MB no endpoint (antes do nginx).

---

### ACHADO 15 — `python-multipart` com CVE potencial
**Severidade:** MÉDIA
**Arquivo:** `backend/requirements.txt` (linha 9: `python-multipart==0.0.9`)
**Situação:** O CLAUDE.md cita `python-multipart` como dependência com CVE aprovada para correção prioritária. `python-multipart` trata o parsing de formulários multipart — vulnerabilidades aqui podem causar DoS ou bypass de validação.
**Impacto:** Depende do CVE específico, mas dado que multipart é usado em todos os uploads de arquivo do sistema (billing engine, boletos, fotos), o risco é alto.
**Proposta:** Verificar a versão atual contra o advisory do NVD/PyPI e atualizar para a versão sem vulnerabilidade conhecida.

---

### ACHADO 16 — Celery e Redis declarados como dependência mas não implantados
**Severidade:** BAIXA
**Arquivo:** `backend/requirements.txt` (linhas 23-24: `celery==5.4.0`, `redis==5.0.4`), `docker-compose.yml`
**Situação:** `celery` e `redis` constam no `requirements.txt` mas não há serviço Redis nem uso de Celery no `docker-compose.yml` ou no código da aplicação (`grep -rn "celery\|redis" backend/app/` retornou vazio). Essas dependências são instaladas no container sem servir nenhuma função.
**Impacto:** Superfície de ataque desnecessária — mais dependências = mais CVEs potenciais. Aumenta o tamanho da imagem Docker inutilmente.
**Proposta:** Remover `celery` e `redis` do `requirements.txt`. Se houver planos de uso futuro, adicionar quando implementado.

---

### ACHADO 17 — `/settings/test-asaas` acessível por qualquer usuário logado
**Severidade:** BAIXA
**Arquivo:** `backend/app/routers/settings.py` (inferido do CLAUDE.md: *"/settings/test-asaas callable por qualquer usuário logado"*)
**Situação:** O endpoint de teste de conexão com o Asaas não exige perfil admin. Qualquer usuário autenticado pode disparar uma chamada à API do Asaas usando as credenciais de produção configuradas no servidor.
**Impacto:** Usuário sem privilégios pode confirmar quais integrações estão configuradas, consumir quota da API Asaas e potencialmente obter informações de resposta sensíveis.
**Proposta:** Adicionar `require_permission("can_view_configuracoes")` ou `require_role(admin)` ao endpoint.

---

### ACHADO 18 — Certbot: renovação automática e escopo do certificado
**Severidade:** BAIXA / MONITORAMENTO
**Arquivo:** Servidor de produção (memória de projeto)
**Situação:** Da memória do projeto: *"cert expirou 05/12/2026 por incluir domínios da Hostinger; reemitido só para sistema.gestorasmart.com.br; vence 05/03/2027."* O certbot renova automaticamente? O cron de renovação está configurado (`certbot renew`)?
**Impacto:** Se o cron de renovação não existir, o certificado vencerá em 05/03/2027 e o sistema ficará inacessível.
**Proposta:** Verificar no servidor: `crontab -l | grep certbot` e `systemctl status certbot.timer`. Confirmar que o hook de reload do nginx está configurado (`--deploy-hook "systemctl reload nginx"`).

---

### ACHADO 19 — `http://localhost:3000` hardcoded no CORS de produção
**Severidade:** BAIXA (informativo)
**Arquivo:** `backend/app/main.py` (linha 269)
**Situação:** `allow_origins=[settings.FRONTEND_URL, "http://localhost:3000"]` — o `localhost:3000` é fixo independente do ambiente. Em produção, isso permite que scripts rodando em `localhost:3000` na máquina do desenvolvedor façam requisições autenticadas ao backend de produção.
**Impacto:** Baixo em produção pois CORS é enforcement do browser, não proteção de servidor. Mas é uma configuração imprecisa que poderia esconder outros problemas.
**Proposta:** Mover `"http://localhost:3000"` para a lista só quando `DEBUG=true`. Em produção, `allow_origins` deve conter apenas o domínio real.

---

## Pontos sem achado (OK)

| Item verificado | Status |
|---|---|
| PostgreSQL porta exposta para internet | OK — bind em `127.0.0.1:5432` desde 24/10/2026 |
| Backend porta exposta para internet | OK — bind em `127.0.0.1:8000` |
| Imagens Docker com tag `:latest` | OK — versões específicas usadas (`postgres:16-alpine`, `python:3.12-slim`) |
| API docs expostos em produção | OK — `/docs`, `/redoc`, `/openapi.json` desabilitados quando `DEBUG=false` |
| SQL injection via ORM (queries com `:param`) | OK — padrão predominante usa named parameters |
| SQL injection via f-strings com dados de usuário | Não encontrado — f-strings usam apenas valores hardcoded do Python ou inteiros |
| `_NULLABLE_USER_REFS` em `auth.py` | OK — table/col vêm de lista hardcoded no código, não de input |
| `ANTHROPIC_API_KEY` em código (CLAUDE.md diz "só por compatibilidade") | OK — `Optional[str] = None`, não usada em nenhum serviço |
| Script de backup com cron e validação | OK — rodando diariamente, com SHA-256, validação de tamanho mínimo e teste de restauração semanal |
| Backups com permissão restrita | OK — `chmod 600` nos arquivos de backup e config |
| Senha do admin gerada aleatoriamente no primeiro boot | OK — `secrets.token_urlsafe(18)` quando `GSM_ADMIN_PASSWORD` não definido |
| `SECRET_KEY` no `.env.example` | OK — é um placeholder explícito, não um valor real |
| CORS restrito (não `allow_origins=["*"]`) | OK — restrito ao `FRONTEND_URL` configurado |
| Volumes sem montar diretórios sensíveis do host | OK — apenas volumes Docker nomeados (`postgres_data`, `uploads_data`, `estoque_data`) |

---

## Priorização de Ações

| Prioridade | Achado | Esforço estimado |
|---|---|---|
| P0 — Imediato | ACHADO 01: SSH root+senha (75k ataques em andamento) | 30 min |
| P0 — Imediato | ACHADO 05: Rate limit no `/auth/login` | 2h |
| P1 — Esta semana | ACHADO 06: Remover defaults fracos de SECRET_KEY e DB_PASSWORD | 1h |
| P1 — Esta semana | ACHADO 07: Corrigir `.env.example` e confirmar senha real de produção | 30 min |
| P1 — Esta semana | ACHADO 04: Atualizar `python-jose` e `python-multipart` | 2h (testes) |
| P2 — Próximas 2 semanas | ACHADO 03: Criar usuário PostgreSQL não-superusuário | 2h |
| P2 — Próximas 2 semanas | ACHADO 02: Adicionar USER não-root nos Dockerfiles | 3h |
| P2 — Próximas 2 semanas | ACHADO 08: Configurar backup offsite (DO Spaces ou rsync) | 3h |
| P2 — Próximas 2 semanas | ACHADO 09: Adicionar headers de segurança HTTP | 1h |
| P2 — Próximas 2 semanas | ACHADO 10: Desabilitar TLS 1.0/1.1 no nginx | 30 min |
| P3 — Próximo mês | ACHADO 11: Atualizar Node 18 → 20 no Guardião/Estoque | 2h |
| P3 — Próximo mês | ACHADO 12: Criptografar secrets em `system_settings` | 1 dia |
| P3 — Próximo mês | ACHADO 14: Validar tipo de arquivo nos uploads de foto | 2h |
| P4 — Backlog | ACHADO 13: Validar headers Cloudflare no nginx | 3h |
| P4 — Backlog | ACHADO 15: Verificar CVE do python-multipart | 1h |
| P4 — Backlog | ACHADO 16: Remover celery/redis do requirements.txt | 15 min |
| P4 — Backlog | ACHADO 17: Restringir `/settings/test-asaas` a admin | 30 min |
| P4 — Backlog | ACHADO 18: Verificar cron certbot | 15 min |
| P4 — Backlog | ACHADO 19: Remover localhost:3000 do CORS em produção | 15 min |

---

## Conclusão

O sistema tem infraestrutura funcional e demonstra cuidado em pontos importantes (portas não expostas, docs desabilitados, parâmetros SQL seguros, backups com validação). Porém há uma janela de risco crítica: **o servidor está sendo atacado ativamente (75k tentativas SSH) e ainda aceita senha em vez de chave pública**. Isso é o único vetor que, se explorado antes da correção, invalida todas as outras proteções.

A combinação de container root + PostgreSQL superusuário + python-jose com CVE forma uma cadeia: se qualquer exploit de dependência for bem-sucedido, o impacto vai até o controle total do banco com todos os dados financeiros de ~3.000 clientes.

Recomendação: corrigir SSH (ACHADO 01) hoje, rate limit no login (ACHADO 05) esta semana, e agendar os demais P1/P2 para o mês de janeiro/2027.
