# Gestão de Acessos — Regras de Negócio

## 1. Hierarquia de Perfis

**Ordem de autoridade:** Admin > Gestor > Analistas (Contas a Receber / Suporte Técnico / Logística / Backoffice / Comercial)

### O que cada perfil pode fazer

| Ação | Admin | Gestor | Contas a Receber | Suporte Técnico | Backoffice | Comercial |
|---|---|---|---|---|---|---|
| Ver Dashboard | ✓ | ✓ | ✓ | — | ✓ | ✓ |
| Ver Faturamento | ✓ | ✓ | ✓ | — | ✓ | ✓ |
| Editar Faturamento | ✓ | ✓ | ✓ | — | ✓ | — |
| Aprovar ciclos e ajustes | ✓ | ✓ | — | — | — | — |
| Criar ajustes manuais | ✓ | ✓ | ✓ | — | ✓ | — |
| Aprovar ajustes | ✓ | ✓ | — | — | — | — |
| Ver valores financeiros | ✓ | ✓ | ✓ | — | ✓ | ✓ |
| Exportar Excel/PDF | ✓ | ✓ | ✓ | — | ✓ | — |
| Ver Contestação | ✓ | ✓ | — | ✓ | — | — |
| Ver Comissionamento | ✓ | ✓ | — | — | — | ✓ |
| Ver Controladoria | ✓ | ✓ | — | — | — | — |
| Ver Guardião | ✓ | ✓ | — | — | — | — |
| Ver Estoque | ✓ | ✓ | — | — | — | — |
| Ver Organograma | ✓ | ✓ | — | — | — | — |
| **Gerenciar usuários** | ✓ | — | — | — | — | — |
| Ver Configurações | ✓ | ✓ | — | — | — | — |
| Ver Log de auditoria | ✓ | — | — | — | — | — |

**Perfil Admin:**
- Único com `can_manage_users`: só admin cria, edita e desativa usuários.
- Não pode ser criado pela tela de Acessos — apenas diretamente no banco ou via seed (`app/main.py`).
- Número mínimo recomendado: 1–2 pessoas (Miranda + backup).

**Gestor Geral vs. Gestor de Área:**
- **Gestor Geral** (`gestor` sem área definida): visão global de todos os módulos, pode aprovar qualquer ciclo.
- **Gestor de Área** (`gestor` com área definida + `can_manage_users=True`): visão global igual, mas gerenciamento de usuários restrito à própria área (ver seção 2).

---

## 2. Regra de Gestor de Área

### Mapa de áreas

| Área | Módulos sob gestão | Perfis analistas dessa área |
|---|---|---|
| `operacoes` | ORGANOGRAMA, GUARDIÃO, ESTOQUE | suporte_tecnico, logistica |
| `comercial` | COMISSIONAMENTO | comercial |
| `administrativo` | FATURAMENTO | contas_receber, backoffice |

### Restrição

Um gestor de área pode:
- **Ver** apenas usuários analistas da própria área.
- **Criar/editar** apenas usuários analistas da própria área.
- **Editar permissões** granulares dos módulos da própria área.

Um gestor de área **não pode:**
- Ver ou editar usuários Admin, Gestores ou analistas de outras áreas.
- Criar um perfil Admin ou Gestor Global.
- Alterar permissões de módulos de outras áreas.

### Exceção

Não existe módulo que todo gestor pode ver independente de área — a restrição é só no **gerenciamento de usuários**, não no acesso às telas. O Gestor (qualquer) vê todos os módulos normalmente; a área só limita o que ele pode fazer na tela de Acessos.

---

## 3. Permissões Granulares

### Ordem de precedência (da mais específica para a menos)

1. **Override individual por usuário** — campo booleano no model `User` para cada permissão. Se definido (true/false), prevalece sobre tudo.
2. **Perfil personalizado** (`custom_role_key`) — criado em Configurações, armazenado em `system_settings`. Sobrescreve o role base.
3. **Override do perfil** — edição manual do JSON do perfil em `system_settings` (`role_perm_{role}`).
4. **Padrão hardcoded** — tabela `ROLE_PERMISSIONS` no código.

### Quando usar permissão individual

Use quando um usuário específico precisa de acesso diferente do padrão do perfil dele:
- Dar ao analista X acesso temporário ao Comissionamento.
- Remover o acesso de um usuário a um módulo sem mudar o perfil dele.
- Situações de exceção pontual.

**Regra:** a permissão individual sobrescreve completamente o perfil naquele item. Se o perfil diz "não", e a permissão individual diz "sim", prevalece "sim" — e vice-versa.

**Atenção:** se o perfil do usuário mudar depois, as permissões individuais permanecem. Revisar as permissões individuais sempre que mudar o perfil de um usuário.

### Perfis personalizados

Criados em Configurações → Gestão de Acessos. Use quando vários usuários precisam do mesmo conjunto não-padrão de permissões — é mais fácil manter um perfil do que editar cada usuário individualmente.

---

## 4. Regras de Segurança

### Senha

- Hash: **bcrypt** (via `security.py`).
- Requisito mínimo: validação aplicada no frontend (a API não recusa senhas fracas — validar sempre pelo sistema, nunca direto na API).
- Expiração: não implementada automaticamente. Prática recomendada: troca a cada 90 dias.
- Troca de senha: `POST /auth/change-password` (qualquer usuário logado pode trocar a própria).

### JWT (token de sessão)

- Algoritmo: **HS256**.
- O TTL (tempo de validade) é configurado em `core/security.py`.
- O token é armazenado no `localStorage` do navegador (chaves `token` e `user`).
- Ao expirar: o frontend rejeita automaticamente as requisições e redireciona para o login.
- O Guardião usa a mesma `SECRET_KEY` (via `GESTORA_JWT_SECRET`) para validar sem login separado.

### Tentativas de login

- Bloqueio automático por tentativas não implementado no backend. Não existe rate limit configurado por IP no login.
- Recomendação operacional: se suspeitar de acesso indevido, desativar o usuário imediatamente na tela de Acessos.

### Compartilhamento de login

**Proibido.** Cada pessoa deve ter login próprio. Motivos:
- **Auditoria:** o log registra qual usuário fez o quê. Com login compartilhado, impossível saber quem aprovou, deletou ou alterou algo.
- **Responsabilidade:** ações críticas (aprovação de ciclo, criação de ajuste, desativação de acesso) ficam sem dono identificável.
- **Segurança:** ao desligar um colaborador, desativar o usuário dele não funciona se outros usam o mesmo login.

---

## 5. Auditoria de Acessos

### O que é registrado

Tabela `audit_log` — gravada em endpoints críticos:
- Criação de cobrança
- Aprovação de ciclo de faturamento
- Criação/aprovação de ajuste manual
- (demais ações críticas são registradas conforme implementação)

Cada registro contém: `action`, `entity`, dados JSON com o antes/depois, timestamp e usuário responsável.

Acesso ao log: apenas Admin (`GET /auth/audit-log`).

### Por que rever acessos mensalmente

- Colaboradores que saem: o acesso precisa ser desativado imediatamente, mas a revisão mensal serve como rede de segurança.
- Mudança de função: o perfil pode não refletir mais o que a pessoa faz.
- Acúmulo de permissões individuais: ao longo do tempo, exceções pontuais vão se acumulando — a revisão limpa o que não é mais necessário.

### Protocolo de desligamento de colaborador

Execute nesta ordem:

1. **Desativar imediatamente** o usuário na tela de Gestão de Acessos (`DELETE /auth/users/{id}` — desativa, não apaga do banco).
2. **Trocar a senha** de qualquer conta compartilhada que o colaborador pudesse conhecer (ex.: e-mail de suporte, integração).
3. **Verificar** se o colaborador tinha aprovações pendentes para reatribuir a outro gestor.
4. **Revogar** qualquer chave de API ou acesso externo que tenha sido concedido individualmente.
5. **Registrar** no log de RH que o acesso foi revogado e quando.

> **Importante:** "desativar" o usuário no sistema não apaga o histórico de ações dele no `audit_log`. O histórico permanece para fins de rastreabilidade.
