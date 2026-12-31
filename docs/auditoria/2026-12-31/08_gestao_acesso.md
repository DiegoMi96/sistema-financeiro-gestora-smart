# Auditoria — Módulo Gestão de Acessos + Segurança de Autenticação
**Data:** 2026-12-31  
**Escopo:** JWT, permissões, perfis, rotas protegidas, gestores de área  
**Arquivos lidos:** `backend/app/core/security.py`, `backend/app/core/permissions.py`, `backend/app/routers/auth.py`, `frontend/src/App.jsx`

---

## Resumo Executivo

A arquitetura de autenticação e permissões do sistema está bem estruturada para a fase atual. O uso de bcrypt, JWT, permissões granulares por módulo e escopos de gestor de área implementados e validados no backend são pontos fortes relevantes. O sistema evoluiu bastante em outubro/2026 com a correção do bug de `permission:null` e das permissões não salvas na criação de usuário.

Os riscos mais críticos são pontuais e operacionais: ausência de proteção contra força bruta no login, ausência de blacklist de tokens (logout só no cliente) e as chaves padrão no código-fonte como fallback. Nenhum desses é um problema de arquitetura — são gaps que podem ser endereçados um de cada vez sem refatoração.

A nota mais relevante para operação imediata: se o arquivo `.env` de produção for perdido ou não aplicado, o sistema sobe com `SECRET_KEY = "TROQUE-ESTA-CHAVE-EM-PRODUCAO"` — tokens gerados com chaves diferentes invalidam todos os usuários logados e tokens comprometidos com chaves default podem ser forjados.

---

## Achados

### [ALTO] Sem proteção contra força bruta no login
**Arquivo:** `backend/app/routers/auth.py:138` (endpoint `POST /auth/login`)  
**Severidade:** ALTO  
**Problema:** O endpoint de login não tem rate limiting. Um atacante pode tentar milhares de senhas contra qualquer e-mail sem nenhum bloqueio automático.  
**Impacto:** Comprometimento de conta por dicionário de senhas (especialmente contas com senha fraca). Em um sistema financeiro, o impacto de acesso indevido é crítico.  
**Solução proposta:** Adicionar `slowapi` ou similar com limite de ~10 tentativas por IP por minuto. Alternativamente, bloquear temporariamente o e-mail após N falhas consecutivas (registrar falhas na tabela `audit_logs` e checar antes de comparar senha).  
**Risco da solução:** Rate limiting por IP pode bloquear usuários legítimos atrás de NAT corporativo. Preferir bloquear pelo e-mail após falhas.  
**Dependências:** `backend/app/main.py` (middleware), `backend/app/routers/auth.py`

---

### [MÉDIO] Logout apenas no cliente — tokens não são invalidados no servidor
**Arquivo:** `backend/app/core/security.py` (sem implementação de blacklist)  
**Severidade:** MÉDIO  
**Problema:** Não há refresh token nem blacklist de JWTs. Quando um usuário faz logout, o token simplesmente é descartado no frontend mas continua válido por até 8 horas no servidor. Se um token for interceptado (XSS, vazamento de log, etc.), o atacante tem acesso garantido por 8 horas.  
**Impacto:** Token comprometido = acesso irrevogável por até 8h. Para uma conta de Admin ou Gestor, isso é alto risco financeiro.  
**Solução proposta:** (a) Reduzir a janela de expiração de 480min para 60-120min + implementar refresh token, ou (b) manter blacklist em Redis/cache de tokens revogados com TTL de 8h. Opção (a) é mais simples.  
**Risco da solução:** Reduzir o tempo de sessão pode incomodar usuários que ficam logados o dia inteiro. Implementar refresh token exige alteração no frontend (interceptor de 401).  
**Dependências:** `backend/app/core/security.py`, `frontend/src/contexts/AuthContext.jsx`, `frontend/src/services/api.js`

---

### [MÉDIO] SECRET_KEY com fallback fraco no código-fonte
**Arquivo:** `backend/app/config.py:14`  
**Severidade:** MÉDIO  
**Problema:** `SECRET_KEY: str = "TROQUE-ESTA-CHAVE-EM-PRODUCAO"` — se o `.env` de produção não tiver `SECRET_KEY`, o FastAPI sobe com essa chave conhecida. Qualquer pessoa que leu o código-fonte poderia forjar tokens JWT válidos.  
**Impacto:** Se o `.env` de produção estiver ausente ou incompleto, o sistema estará completamente comprometido sem nenhum aviso visível.  
**Solução proposta:** Trocar o default por `None` ou uma string vazia e adicionar validação no startup que aborte a aplicação se `SECRET_KEY` não estiver definida: `assert settings.SECRET_KEY and len(settings.SECRET_KEY) >= 32, "SECRET_KEY não configurada"`.  
**Risco da solução:** O sistema deixa de subir se o `.env` não estiver configurado — isso é o comportamento correto (fail-fast).  
**Dependências:** `backend/app/config.py`, `backend/app/main.py` (startup)

---

### [MÉDIO] SSO key da Controladoria exposta em query string da URL
**Arquivo:** `backend/app/routers/auth.py:434` (endpoint `GET /auth/controladoria-url`)  
**Severidade:** MÉDIO  
**Problema:** A função `controladoria_sso_url` retorna uma URL com o token SSO em query string: `?key={sso_key}`. Essa URL é logada pelo nginx (access log), pelo Cloudflare, pelo histórico do navegador e pode vazar via Referer header.  
**Impacto:** O token SSO da Controladoria pode ser encontrado em logs de servidor, permitindo acesso à apresentação mesmo sem credenciais.  
**Solução proposta:** Passar o token via header ou cookie em vez de query string. Alternativamente, gerar tokens SSO de uso único (one-time) com TTL curto no banco, e o dashboard os valida e invalida.  
**Risco da solução:** Requer mudança no dashboard da Controladoria (como recebe o token) e potencialmente no nginx.  
**Dependências:** `backend/app/routers/auth.py`, `controladoria/index.html`

---

### [BAIXO] Código morto em `delete_user_permanently`
**Arquivo:** `backend/app/routers/auth.py:396`  
**Severidade:** BAIXO  
**Problema:** A função `delete_user_permanently` tem dois `return` statements. O segundo (`return {"message": "Usuário desativado"}`) é código morto — nunca executado. Provavelmente sobrou de um merge.  
**Impacto:** Nenhum impacto funcional. Pode causar confusão na manutenção.  
**Solução proposta:** Remover o `return` duplicado na linha final da função.  
**Risco da solução:** Nenhum.  
**Dependências:** Nenhuma.

---

### [BAIXO] Fotos do organograma acessíveis sem autenticação (intencional, documentar)
**Arquivo:** `backend/app/routers/organograma.py:22` (`public_router`)  
**Severidade:** BAIXO (decisão arquitetural, não um bug)  
**Problema:** As fotos do organograma são servidas via `GET /organograma/photos/{filename}` sem autenticação — rota pública para permitir que `<img src>` carregue as fotos diretamente.  
**Impacto:** Fotos de funcionários são acessíveis publicamente para quem souber o nome do arquivo (UUID gerado pelo sistema — não adivinhável, mas não sigiloso).  
**Solução proposta:** Se privacidade das fotos for importante, servir pelo backend com autenticação. Se não for prioridade, documentar a decisão explicitamente no código.  
**Risco da solução:** Exigir auth nas imagens quebraria qualquer `<img src>` sem código de suporte.  
**Dependências:** `frontend/src/pages/organograma/OrganoPage.jsx`

---

## Mapa de Proteção de Rotas (resumo)

| Router | Protegido | Permissão |
|--------|-----------|-----------|
| `/auth/login` | Público | — |
| `/auth/me` | ✅ JWT | — |
| `/auth/users` | ✅ JWT | `can_manage_users` |
| `/billing/*` | ✅ JWT | várias granulares |
| `/dashboard/*` | ✅ JWT | — |
| `/cobranca/*` | ✅ JWT | `can_edit_billing` / `can_approve_billing` |
| `/organograma/*` | ✅ JWT | — |
| `/organograma/photos/*` | ❌ Público | — (intencional) |
| `/public/apresentacao/*` | Público com token | token SSO em system_settings |
| `/public/cadastro-parceiros/*` | Público | rate-limited por IP |
| `/comissionamento/*` | ✅ JWT | `can_view_comissao` + granulares por painel |
| `/sheets/*` | ✅ JWT | — |

---

## Pontos Positivos

- **bcrypt** para hash de senhas — correto
- **permissões granulares** implementadas e validadas no backend (não só frontend)
- **escopo de gestor de área** validado no backend — não dá para burlar via API
- **audit_log** na criação/edição de usuários e login
- **cadastro público** bem protegido: sanitização, rate limit por IP, campo anti-bot, body size limit
- **apresentacao.py**: usa `secrets.compare_digest` (tempo constante) para comparar token SSO — correto
- Bug de permissões não salvas na criação (todo campo novo descartado em silêncio) corrigido em 27/09/2026

---

## Pendências Conhecidas

- Sem pendências de gestão de acesso registradas no CLAUDE.md
