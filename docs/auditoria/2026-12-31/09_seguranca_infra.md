# Auditoria — Segurança e Infraestrutura
**Data:** 2026-12-31  
**Escopo:** Configuração de produção, segredos, rede, CORS, dependências, docker  
**Arquivos lidos:** `backend/app/config.py`, `docker-compose.yml`, `backend/app/main.py`, `backend/app/routers/auth.py`, todos os routers

---

## Resumo Executivo

A infraestrutura está em bom estado para um sistema do porte da Gestora Smart. Os pontos críticos históricos (portas abertas externamente) foram corrigidos em 24/10/2026. As grandes vulnerabilidades ativas são operacionais, não estruturais: configurações padrão perigosas no código-fonte e ausência de rate limiting no login. Um vazamento de `.env` ou um `.env` mal configurado pode comprometer toda a autenticação.

Nenhum endpoint autenticado foi encontrado exposto sem verificação de JWT. Os três endpoints públicos existentes têm proteções adequadas ao uso.

---

## Achados

### [ALTO] SECRET_KEY e DATABASE_URL com fallback fraco no código-fonte
**Arquivos:** `backend/app/config.py:14`, `docker-compose.yml:35`  
**Severidade:** ALTO  
**Detalhe:**
```python
# config.py
SECRET_KEY: str = "TROQUE-ESTA-CHAVE-EM-PRODUCAO"
DATABASE_URL: str = "postgresql://postgres:postgres@db:5432/gestora_smart"
```
```yaml
# docker-compose.yml
SECRET_KEY:-TROQUE-EM-PRODUCAO-USE-OPENSSL-RAND-HEX-32
DB_PASSWORD:-gestora2024
```
Se o `.env` de produção for perdido, o sistema sobe com chave JWT conhecida publicamente e senha fraca do banco.  
**Solução proposta:** Trocar o default de `SECRET_KEY` em `config.py` por `None` e adicionar validação no startup que aborte se não definida. Mesmo para `DB_PASSWORD`. Um `assert` em `config.py` ou um `model_validator` do Pydantic antes do boot é suficiente.  
**Impacto da solução:** Fail-fast em caso de `.env` incompleto — o sistema não sobe silenciosamente comprometido.

---

### [ALTO] Sem rate limiting ou proteção contra força bruta no login
**Arquivo:** `backend/app/routers/auth.py:138`  
**Severidade:** ALTO  
**Detalhe:** `POST /auth/login` aceita requisições ilimitadas sem nenhum controle. Nenhum middleware de rate limiting global no `main.py`.  
**Solução proposta:** Usar `slowapi` com limite de ~10 req/min por IP no endpoint de login. Ou bloquear por e-mail após 10 falhas consecutivas (registrando falhas no `audit_logs`).  
**Risco da solução:** Baixo. `slowapi` é bem testado e se integra ao FastAPI sem mudanças no modelo de dados.

---

### [MÉDIO] Token SSO da Controladoria exposto em query string
**Arquivo:** `backend/app/routers/auth.py:434`  
**Severidade:** MÉDIO  
**Detalhe:** A URL gerada inclui o token como parâmetro GET. Isso o expõe nos logs de acesso do nginx, nos logs do Cloudflare e no histórico do navegador.  
**Solução proposta:** Passar o token como fragmento de URL (`#token=...` — não vai para logs do servidor) ou como cookie HttpOnly com TTL curto. Ou gerar tokens de uso único no banco com TTL de 60 segundos.

---

### [MÉDIO] CORS permite qualquer método e header da origem configurada
**Arquivo:** `backend/app/main.py:38`  
**Severidade:** MÉDIO  
**Detalhe:**
```python
allow_methods=["*"],
allow_headers=["*"]
```
Embora a restrição de origem via `FRONTEND_URL` seja correta, `allow_methods=["*"]` e `allow_headers=["*"]` ampliam a superfície de ataque de XSS com credenciais.  
**Solução proposta:** Restringir para `allow_methods=["GET","POST","PUT","DELETE","PATCH","OPTIONS"]` e listar os headers que o front realmente usa (`Content-Type`, `Authorization`). Melhoria incremental, baixo risco.

---

### [BAIXO] PostgreSQL acessível entre containers sem senha externa — mas fallback fraco
**Arquivo:** `docker-compose.yml`  
**Severidade:** BAIXO  
**Detalhe:** PostgreSQL não expõe porta externa (correto). O risco é o fallback `gestora2024` se o `.env` não estiver completo. Em um ambiente de produção bem configurado, isso não é um problema ativo.  
**Solução:** Já endereçado pela validação do startup proposta acima.

---

### [BAIXO] SSL com domínios da Hostinger — cert venceu 05/12/2026 e foi reemitido
**Referência:** `docs/regras/ssl.md` ou memória do sistema  
**Severidade:** BAIXO  
**Detalhe:** O certificado foi reemitido em 05/12/2026 após vencimento (causa: domínios da Hostinger incluídos). Novo certificado vence 05/03/2027.  
**Solução:** Monitorar renovação automática do certbot. Verificar se o cron de renovação está configurado: `crontab -l` no servidor.

---

## Estado da Rede

| Componente | Porta | Exposta externamente? |
|------------|-------|----------------------|
| Backend FastAPI | 8000 | Não — Cloudflare Tunnel → nginx |
| Frontend React | 4000 | Não — nginx reverse proxy |
| PostgreSQL | 5432 | Não — somente 127.0.0.1 |
| Redis (se houver) | — | Não existente |
| Node.js legado | 3000 | Apenas local |
| Guardião | 3001 | Não — nginx reverse proxy |
| Estoque | 3002 | Não — nginx reverse proxy |

Todos os containers Docker têm portas vinculadas a `127.0.0.1` desde 24/10/2026 — isso é correto e elimina o risco de acesso externo direto.

---

## Endpoints Públicos (sem autenticação)

| Endpoint | Proteção | Risco |
|----------|----------|-------|
| `POST /auth/login` | Nenhum rate limit | ALTO |
| `GET /public/apresentacao/{token}` | Token SSO, `secrets.compare_digest` | BAIXO |
| `POST /public/cadastro-parceiros` | Rate limit por IP, sanitização, body limit | BAIXO |
| `GET /organograma/photos/{filename}` | Nenhuma (intencional) | BAIXO |

---

## Pontos Positivos

- Portas Docker vinculadas a `127.0.0.1` — corrigido 24/10/2026
- CORS restrito a `FRONTEND_URL` e `localhost:3000`
- bcrypt para senhas — correto
- `secrets.compare_digest` no token SSO — timing-safe
- Sanitização e rate limit no cadastro público
- Cloudflare Tunnel em vez de porta 443 direta — camada extra de proteção
- Audit log em login e operações sensíveis
- Nenhum endpoint autenticado exposto sem JWT encontrado na varredura
