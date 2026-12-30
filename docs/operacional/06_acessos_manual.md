# Manual Operacional — Gestão de Acessos

> Para: Administradores do sistema  
> Perfil necessário: **Admin**

---

## O que é

O módulo de Gestão de Acessos permite criar usuários, definir perfis e controlar quais módulos cada pessoa pode acessar no sistema.

---

## Perfis Padrão

| Perfil | O que pode fazer |
|---|---|
| **Admin** | Tudo — sem restrições |
| **Gestor** | Ver tudo + aprovar faturamento + configurar cobrança |
| **Contas a Receber** | Editar faturamento + criar ajustes + operar fila de cobrança |
| **Suporte Técnico** | Ver contestação apenas |

Permissões individuais podem **sobrescrever** o perfil padrão — um analista pode ter permissões extras ou restritas em relação ao seu perfil.

---

## Criar um Novo Usuário

1. Acesse **Gestão de Acessos** no menu lateral (disponível apenas para Admin)
2. Clique em **+ Novo Usuário**
3. Preencha:
   - **Nome completo**
   - **E-mail** (será usado como login)
   - **Senha provisória** (o usuário deve trocar no primeiro acesso)
   - **Perfil**: selecione o perfil base
   - **Área** (opcional): Operações, Comercial ou Administrativo

4. Revise as permissões individuais (herdadas do perfil)
5. Clique em **Criar usuário**

---

## Editar um Usuário Existente

1. Acesse **Gestão de Acessos**
2. Localize o usuário pela busca
3. Clique em **Editar**
4. Modifique os campos necessários:
   - Trocar o perfil base
   - Ativar ou desativar permissões individuais
   - Mudar a área
5. Salve as alterações

---

## Permissões Individuais

Além do perfil base, cada usuário pode ter permissões específicas habilitadas ou desabilitadas:

| Permissão | Descrição |
|---|---|
| `can_edit_billing` | Editar faturamento, criar ajustes, operar fila de cobrança |
| `can_approve_billing` | Aprovar ciclos, configurar régua, acessar Configuração |
| `can_view_fat_diagnostico_ia` | *Removida em outubro/2026 — dormente* |

---

## Gestores de Área

Um gestor de área tem acesso restrito: só pode gerenciar usuários e perfis **da própria área**.

As áreas são:
- **Operações**: equipe técnica e operacional
- **Comercial**: vendas e relacionamento
- **Administrativo**: financeiro, contábil, gestão

Ao criar um gestor de área, marque o campo **Área** e garanta que o perfil seja **Gestor**.

---

## Desativar um Usuário

Para revogar o acesso sem apagar o histórico:

1. Acesse o usuário em **Gestão de Acessos**
2. Clique em **Desativar**
3. Confirme — o usuário não conseguirá mais fazer login

> Para reativar, clique em **Reativar** no mesmo usuário.

---

## Redefinir Senha

Se um usuário esquecer a senha:

1. Acesse **Gestão de Acessos → (usuário)**
2. Clique em **Redefinir senha**
3. Informe uma nova senha provisória
4. O usuário deve trocar no próximo login

---

## Segurança

- Senhas são armazenadas com hash bcrypt — nenhum administrador pode ver a senha real
- Sessões expiram após inatividade (token JWT)
- Todas as ações de gestão de acesso ficam registradas no log de auditoria

---

## Perguntas Frequentes

**Posso criar um usuário sem área definida?**  
Sim. Área é opcional — só é relevante para gestores de área.

**Um gestor pode criar outro administrador?**  
Não. Apenas admins podem criar ou promover outros admins.

**Um usuário pode ter dois perfis?**  
Não, cada usuário tem um único perfil base. Use permissões individuais para ajustes finos.

**Usuário desativado aparece em relatórios?**  
Sim, o histórico de ações é preservado. O usuário só não consegue mais fazer login.
