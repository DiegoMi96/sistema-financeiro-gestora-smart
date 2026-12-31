# Auditoria — Módulo Gestão de Acessos
**Data:** 31/12/2026  
**Escopo:** backend/app/routers/auth.py, core/permissions.py, frontend/src/pages/auth/  
**Regra:** Apenas leitura. Nenhum arquivo foi modificado.

---

## Resumo Executivo

A Gestão de Acessos controla usuários, perfis e permissões granulares por módulo. Gestores de área são restritos à própria área (Operações/Comercial/Administrativo). Rate limit do Asaas tem lock entre workers + retry 429. Foram identificados **10 achados**.

---

## Achados por Categoria

### 🔴 Alta — Risco Operacional Real

#### A1 — Bug de Faturamento (`permission:null`) — verificar se está 100% corrigido
**Documentado em:** CLAUDE.md: "01/08: bug do Faturamento (permission:null) corrigido"  
**Ação:** Verificar se após atualizações recentes (outubro, novembro, dezembro) o campo `permission` continua sendo populado corretamente para todos os módulos, incluindo os novos (Estoque, Guardião, Comissionamento analistas).  
**Verificar:** Usuários com roles recentes têm `permission:null` em algum módulo?

#### A2 — Senha armazenada: verificar se usa bcrypt com salt adequado
**Arquivo:** `core/security.py`  
**Problema:** A segurança do sistema depende da força do hash das senhas. Se `security.py` usa bcrypt com `rounds < 12`, ou usa SHA-256 diretamente, senhas podem ser quebradas por força bruta em caso de vazamento do banco.  
**Verificar:** `security.py` — confirmar `bcrypt.hashpw(password, bcrypt.gensalt(rounds=12))` ou equivalente. Sem acesso ao arquivo nesta sessão.

---

### 🟡 Médio — Risco Latente

#### B1 — Gestores de área: mapa fixo de áreas não é dinâmico
**Documentado em:** CLAUDE.md: "mapa Operações/Comercial/Administrativo definido"  
**Problema:** O mapa de áreas está hardcoded. Se a empresa criar uma nova área (ex.: "Tecnologia"), um gestor dessa área não pode ser configurado sem deploy.  
**Solução proposta:** Mover o mapa de áreas para `system_settings` ou uma tabela `areas_organizacionais`, editável pelo admin.

#### B2 — Rate limit do Asaas: lock entre workers com advisory lock
**Documentado em:** CLAUDE.md: "lock entre workers + retry 429"  
**Verificar:** Similar ao WhatsApp (A1 do módulo Cobrança) — se o advisory lock travar, nenhum worker consegue fazer chamadas ao Asaas. Monitorar timeout do lock.

#### B3 — `/clientes` acessível no App.jsx sem permissão (mencionado na auditoria de agosto)
**Documentado em:** CLAUDE.md: "achado /clientes sem permissão no App.jsx:148"  
**Status:** Verificar se foi corrigido. A aba Clientes foi removida do menu (21/10/2026), mas a rota `/clientes` redireciona para `/dashboard`. Confirmar que a rota não expõe dados sem auth.

---

### 🟢 Baixo — Melhoria / Ajuste de Qualidade

#### C1 — Sem expiração de sessão configurável
**Problema:** Não está documentado quanto tempo o token JWT é válido. Se for 24h+, um token roubado (ex.: computador compartilhado) dá acesso por um dia inteiro sem forma de revogar.  
**Solução proposta:** Token de acesso curto (1h) + refresh token (7 dias), com revogação de refresh tokens ao trocar senha.

#### C2 — Sem 2FA (autenticação de dois fatores)
**Problema:** Sistema financeiro com ~3.000 boletos/mês sem 2FA. Uma senha comprometida dá acesso total.  
**Solução proposta (fase 2):** TOTP (Google Authenticator) para usuários com `can_approve_billing` ou admin. Pode ser implementado com `pyotp`.

#### C3 — Log de acesso (login/logout) ausente
**Problema:** A tabela `audit_log` registra ações no sistema (criar ajuste, aprovar ciclo), mas não há registro de login/logout. Não é possível saber quem acessou o sistema quando.  
**Solução proposta:** Adicionar entrada no `audit_log` a cada login bem-sucedido (user_id, IP, timestamp) e logout.

#### C4 — Sem política de senha (força mínima)
**Problema:** Não há validação de força de senha no backend ou frontend. Senhas como "123456" são aceitas.  
**Solução proposta:** Mínimo 8 caracteres, 1 maiúscula, 1 número. Validar no frontend e revalidar no backend.

#### C5 — Permissões granulares: sem interface para "o que este usuário pode fazer"
**Melhoria:** A tela de Gestão de Acessos mostra as permissões configuradas, mas não tem uma visão "por usuário: lista de o que pode e não pode fazer". Útil para auditoria.  
**Solução proposta:** Adicionar botão "Ver permissões efetivas" que consolida role + overrides individuais em uma lista legível.

---

## O Que Está Muito Bem

- **Permissões granulares por módulo**: vai além de roles simples
- **Gestor de área restrito**: não pode mexer em outras áreas
- **Sobrescrita individual de permissões**: flexibilidade sem comprometer o modelo de roles
- **Bug de `permission:null` corrigido** (agosto/2026)
- **Rate limit Asaas com lock entre workers**: evita 429 em cascata

---

*Auditoria executada por Claude Sonnet 4.6 em 31/12/2026. Nenhum arquivo foi modificado.*
