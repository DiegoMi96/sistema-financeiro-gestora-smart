# Gestão de Acessos — Manual de Uso

> Para quem é: **Admin** (criar qualquer usuário) e **Gestores de Área** (criar analistas da própria área).
> Quando usar: ao contratar um novo colaborador, quando precisar ajustar permissões, ou ao desligar alguém.

---

## O que é a Gestão de Acessos

O sistema controla quem pode ver e fazer o quê através de **perfis** (roles) e **permissões individuais**. Cada usuário tem um perfil base, e as permissões podem ser ajustadas individualmente se necessário.

---

## 1. Criar um novo usuário

### Responsável: Admin (qualquer usuário) ou Gestor de Área (analistas da própria área)

1. Acesse **Gestão de Acessos** no menu lateral
2. Clique em **Novo Usuário**
3. Preencha:
   - **Nome completo**
   - **E-mail** (será o login)
   - **Senha inicial** (o usuário deve trocar no primeiro acesso)
   - **Perfil** (veja tabela abaixo)
4. Clique em **Salvar**

> O Admin não pode ser criado pela tela de Acessos — somente diretamente no banco ou pelo seed inicial.

---

## 2. Perfis disponíveis

| Perfil | O que pode acessar |
|---|---|
| **Administrador** | Tudo — sem restrições |
| **Gestor** (Diretoria/Analista Adm) | Tudo exceto Gestão de Acessos; aprova ciclos e ajustes |
| **Analista Financeiro** (Contas a Receber) | Faturamento, dashboard analista, régua de cobrança |
| **Backoffice** | Faturamento (edição) e dashboard |
| **Comercial** | Comissionamento e faturamento (somente visualização) |
| **Suporte Técnico** | Contestação |
| **Logística** | Faturamento (somente visualização) |

---

## 3. O que cada perfil pode fazer no Faturamento

| Ação | Admin | Gestor | Analista Financeiro | Backoffice |
|---|---|---|---|---|
| Processar ciclo | ✓ | ✓ | ✓ | ✓ |
| Editar (ajustes, atenção) | ✓ | ✓ | ✓ | ✓ |
| Aprovar ciclo | ✓ | ✓ | — | — |
| Aprovar ajustes | ✓ | ✓ | — | — |
| Ver valores financeiros | ✓ | ✓ | ✓ | ✓ |
| Exportar Excel/PDF | ✓ | ✓ | ✓ | ✓ |
| Configurar cobrança | ✓ | ✓ | — | — |

---

## 4. Ajustar permissões individuais

Quando um usuário precisa de acesso diferente do padrão do perfil:

1. Na lista de usuários, clique no usuário
2. Acesse a aba de **Permissões**
3. Veja as seções por módulo: FATURAMENTO, COMISSIONAMENTO, GUARDIÃO, CONTROLADORIA, ORGANOGRAMA, SMT, ESTOQUE
4. Ative ou desative cada permissão individualmente
5. Clique em **Salvar**

> Permissões individuais têm **prioridade sobre o perfil**. Se você desativar uma permissão que o perfil teria, o usuário perde. Se ativar uma que o perfil não teria, o usuário ganha.

---

## 5. Permissões granulares por módulo

### Faturamento (páginas)
| Permissão | O que permite |
|---|---|
| `can_view_fat_ciclos` | Ver a lista de ciclos |
| `can_view_fat_ciclo_detalhe` | Abrir o detalhe de um ciclo |
| `can_view_fat_cliente_detalhe` | Ver detalhes de um cliente |
| `can_view_fat_clientes` | Ver CNPJ, e-mail e telefone dos clientes |

### Controladoria (abas)
| Permissão | Aba |
|---|---|
| `can_view_ctrl_indicadores` | Resumo Executivo |
| `can_view_ctrl_dre` | Resumo Financeiro |
| `can_view_ctrl_sales` | Vendas & Performance |
| `can_view_ctrl_ops` | Operação |
| `can_view_ctrl_logistics` | Logística |
| `can_view_ctrl_rh` | RH |
| `can_view_ctrl_fluxo_caixa` | DFC Gerencial |

---

## 6. Perfis personalizados

Para criar um perfil com permissões diferentes do padrão (ex: um analista que pode aprovar só algumas coisas):

1. Acesse **Gestão de Acessos → Perfis personalizados** (disponível para admin)
2. Clique em **Novo perfil**
3. Dê um nome ao perfil
4. Configure as permissões do perfil
5. Clique em **Salvar**
6. Aplique o perfil personalizado ao usuário no cadastro dele

---

## 7. Gestores de área

Gestores de área têm acesso **restrito à própria área organizacional**:

| Área | Módulos sob gestão |
|---|---|
| Operações | Organograma, Guardião, Estoque |
| Comercial | Comissionamento |
| Administrativo | Faturamento |

Um gestor de área:
- Só vê e edita usuários analistas da própria área
- Não pode criar ou editar Administradores ou Gestores globais
- Não pode alterar permissões fora dos módulos da sua área

---

## 8. Desativar um usuário (desligamento)

Quando um colaborador sai da empresa:

1. Na lista de usuários, encontre o usuário
2. Clique no ícone de exclusão/desativação
3. Confirme a desativação

O usuário desativado **não consegue mais fazer login**, mas seus dados históricos (ajustes aprovados, ciclos processados) ficam registrados no sistema.

---

## 9. Trocar a própria senha

Qualquer usuário pode trocar sua senha:

1. Clique no seu nome/avatar no canto superior
2. Selecione **Alterar senha**
3. Digite a senha atual e a nova senha
4. Clique em **Salvar**

---

## 10. Log de auditoria (admin)

O admin pode ver o histórico completo de ações críticas:

1. Acesse **Gestão de Acessos → Auditoria**
2. Veja: criação de cobranças, aprovação de ciclos, alterações de usuários, etc.
3. Cada linha mostra: data/hora, usuário, ação, entidade afetada

---

## 11. Situações comuns

| Situação | O que fazer |
|---|---|
| Usuário não consegue acessar um módulo | Verifique se tem a permissão `can_view_<módulo>` ativa |
| Preciso que um analista aprove ciclos | Ative `can_approve_billing` individualmente (ou mude o perfil para Gestor) |
| Novo colaborador não vê valores financeiros | Ative `can_view_financial_values` |
| Esqueceu a senha | Admin redefine a senha diretamente no cadastro do usuário |
| Perfil errado atribuído | Edite o usuário e troque o perfil; revise as permissões individuais |

---

## Veja também

- [07_controladoria_manual.md](07_controladoria_manual.md) — permissões da Controladoria por aba
