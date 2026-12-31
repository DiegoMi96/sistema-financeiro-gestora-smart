# Auditoria — Gestão de Acessos

Data: 31/12/2026 | Escopo: AcessosPage, permissões, perfis, gestor de área

---

## 🟡 ACE-01 — Sem auditoria de login (tentativas falhas não são registradas)

**Arquivo:** `backend/app/routers/auth.py`

**Problema:** O sistema não registra tentativas de login falhas, nem logins bem-sucedidos com IP/timestamp. Se uma conta for comprometida, não há como saber quando ou de onde o invasor entrou.

**Sugestão:** Criar tabela `auth_audit_log` (user_id, evento, ip, user_agent, timestamp) com eventos `login_ok`, `login_fail`, `logout`, `senha_alterada`, `usuario_criado`, `usuario_excluido`. Exibir os últimos logins na tela do perfil do usuário.

Risco da solução: BAIXO — apenas escrita adicional, sem alterar lógica existente.

---

## 🔵 ACE-02 — Permissões hardcoded no frontend (duplicação de regra)

**Situação:** As permissões são verificadas tanto no backend (`get_current_user` + `require_permission`) quanto no frontend (`PrivateRoute` com `permission` prop). Isso é uma boa prática de UX (esconder menus sem permissão), mas cria dois lugares para manter a mesma regra.

**Risco:** Se uma nova permissão for adicionada no backend mas esquecida no frontend, o menu aparece mas dá 403. O inverso também vale.

**Sugestão:** Manter o padrão atual (duplicação intencional para UX), mas documentar claramente que toda mudança de permissão deve ser aplicada em ambos os lugares. Adicionar comentário no `ModuleContext.jsx` e em `permissions.py`.

---

## ✅ Pontos positivos confirmados

- `PrivateRoute` com verificação de permissão granular (`permission` prop)
- `ModuleRoute` para controle de módulo ativo
- Gestor de área restrito à própria área (Operações/Comercial/Administrativo)
- Permissões individuais sobrescrevem o perfil padrão
- Fix do rate-limit do Asaas com lock entre workers + retry 429
- AccessDenied page clara quando usuário não tem permissão
- Perfis bem definidos: Admin, Gestor, Contas a Receber, Suporte Técnico
