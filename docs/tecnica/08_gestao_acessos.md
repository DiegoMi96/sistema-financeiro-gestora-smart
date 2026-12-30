# Gestão de Acessos — Documentação Técnica

## Visão geral

Sistema de autenticação JWT e controle de acesso baseado em perfis (roles) com suporte a permissões individuais por usuário e perfis personalizados. Gestores de área têm escopo restrito à própria área organizacional.

**Arquivos principais:**
- `backend/app/core/permissions.py` — lista de permissões, padrões por perfil, lógica de resolução
- `backend/app/core/security.py` — JWT, hash de senha
- `backend/app/routers/auth.py` — endpoints de autenticação e usuários
- `frontend/src/pages/acessos/AcessosPage.jsx` — tela de Gestão de Acessos

## Autenticação JWT

- **Algoritmo:** HS256
- **Secret:** variável de ambiente `SECRET_KEY`
- **Emissão:** `POST /auth/login` (OAuth2PasswordBearer)
- **Token:** enviado no header `Authorization: Bearer <token>`
- **Storage:** `localStorage` no frontend (chaves `token` e `user`)
- **TTL:** configurado em `security.py`

O Guardião usa a mesma `SECRET_KEY` via `GESTORA_JWT_SECRET` para validar tokens sem precisar de outro login.

## Perfis (roles)

| role (valor no banco) | Label exibido | Área | Tier |
|---|---|---|---|
| `admin` | Administrador | None (irrestrito) | admin |
| `gestor` | Diretoria / Analista Administrativo | None (global) | gestor |
| `contas_receber` | Analista Financeiro | administrativo | analista |
| `suporte_tecnico` | Suporte Técnico | operacoes | analista |
| `logistica` | Logística | operacoes | analista |
| `backoffice` | Backoffice | administrativo | analista |
| `comercial` | Comercial | comercial | analista |

**Perfis personalizados (custom_role_key):** criados pela admin na tela de Configurações, armazenados em `system_settings` chave `custom_roles` como JSON. Sobrescreve o role base na resolução de permissões.

## Áreas organizacionais

| Área | Módulos sob gestão |
|---|---|
| `operacoes` | ORGANOGRAMA, GUARDIÃO, ESTOQUE |
| `comercial` | COMISSIONAMENTO |
| `administrativo` | FATURAMENTO |

Um gestor de área (can_manage_users=True + area ≠ None) só pode gerenciar usuários/perfis do tipo "analista" da própria área. Não pode criar/editar Administrador ou Gestor global.

## Lista de permissões (ALL_PERMISSIONS)

### Módulos

| Permissão | Descrição |
|---|---|
| `can_view_dashboard` | Acessa o dashboard |
| `can_view_faturamento` | Acessa o módulo Faturamento |
| `can_edit_billing` | Edita faturamento (analista) |
| `can_view_contestacao` | Acessa Contestação |
| `can_view_comissao` | Acessa Comissionamento |
| `can_view_com_consolidado` | Comissionamento — Consolidado |
| `can_view_com_executivo` | Comissionamento — Executivo |
| `can_view_com_vendedor` | Comissionamento — Por Vendedor |
| `can_view_com_dealer` | Comissionamento — Dealer |
| `can_view_com_indicadores` | Comissionamento — Indicadores |
| `can_view_com_projeto_especial` | Comissionamento — Projeto Especial |
| `can_view_com_gestor_operacoes` | Comissionamento — Gestor Operações |
| `can_view_com_diretor_comercial` | Comissionamento — Diretor Comercial |
| `can_view_com_diretor_adm` | Comissionamento — Diretor Administrativo |
| `can_view_com_cadastro` | Comissionamento — Cadastro |
| `can_view_com_importar` | Comissionamento — Importar |
| `can_view_logistica` | Acessa Logística |
| `can_view_organograma` | Acessa Organograma |
| `can_edit_organograma` | Edita Organograma |
| `can_view_controladoria` | Acessa Controladoria |
| `can_manage_users` | Gerencia usuários |
| `can_view_configuracoes` | Acessa Configurações |
| `can_view_smt` | Acessa SMT Dashboard |
| `can_view_guardiao` | Acessa Guardião |
| `can_view_estoque` | Acessa Controle de Estoque |

### Ações de faturamento

| Permissão | Descrição |
|---|---|
| `can_approve_billing` | Aprova ciclos e ajustes (gestor/admin) |
| `can_create_adjustment` | Cria ajustes manuais |
| `can_approve_adjustment` | Aprova ajustes manuais |
| `can_upload_files` | Faz upload de arquivos (planilhas) |
| `can_sync_asaas` | Sincroniza dados do Asaas |
| `can_view_financial_values` | Vê valores financeiros |
| `can_export_excel` | Exporta Excel |
| `can_export_pdf` | Exporta PDF |

### Páginas de faturamento (granular)

| Permissão | Descrição |
|---|---|
| `can_view_fat_ciclos` | Lista de ciclos |
| `can_view_fat_ciclo_detalhe` | Detalhe do ciclo |
| `can_view_fat_cliente_detalhe` | Detalhe do cliente |
| `can_view_fat_clientes` | Aba Clientes (CNPJ, e-mail, telefone) |
| `can_view_fat_diagnostico_ia` | Diagnóstico IA (dormente) |

### Contestação (granular)

| Permissão | Descrição |
|---|---|
| `can_view_cont_ciclos` | Lista ciclos de contestação |
| `can_view_cont_ciclo_detalhe` | Detalhe do ciclo de contestação |
| `can_view_cont_allcom` | Allcom |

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

### Estoque (granular)

| Permissão | Descrição |
|---|---|
| `can_view_est_dashboard` | Estoque > Dashboard |
| `can_view_est_geral` | Estoque > Estoque Geral |
| `can_view_est_smart` | Estoque > Estoque SMART |
| `can_view_est_smt` | Estoque > Estoque SMT |
| `can_view_est_upload` | Estoque > Upload de planilhas |
| `can_view_est_saida_dashboard` | Controle de Saída > Dashboard |
| `can_view_est_saida_resumo` | Controle de Saída > Resumo por operadora |
| `can_view_est_saida_dia` | Controle de Saída > Saída do dia |
| `can_view_est_saida_retornos` | Controle de Saída > Retornos e Reenvios |
| `can_view_est_canc_dashboard` | Controle de Cancelamento > Dashboard |
| `can_view_est_canc_multa` | Controle de Cancelamento > Multa Contratual |
| `can_view_est_config` | Configurações do Estoque |

### Guardião (granular)

| Permissão | Descrição |
|---|---|
| `can_view_grd_dashboard` | Dashboard |
| `can_view_grd_importacoes` | Histórico de Importes |
| `can_view_grd_timeline` | Linha do Tempo |
| `can_view_grd_analises` | Consumo Crítico |
| `can_view_grd_envios` | Histórico de Envios |
| `can_view_grd_nao_acionados` | Não Acionados |
| `can_view_grd_upload` | Importar Planilha |
| `can_view_grd_alerts` | Acionamentos |
| `can_view_grd_history` | Histórico de Acionamentos |
| `can_view_grd_historico_mensal` | Histórico Mensal |
| `can_view_grd_clientes` | Cadastros > Clientes |
| `can_view_grd_configuracoes` | Regras de Consumo |

## Permissões padrão por perfil (resumo)

| Permissão | admin | gestor | contas_receber | suporte_tecnico | logistica | backoffice | comercial |
|---|---|---|---|---|---|---|---|
| can_view_dashboard | ✓ | ✓ | ✓ | — | — | ✓ | ✓ |
| can_view_faturamento | ✓ | ✓ | ✓ | — | ✓ | ✓ | ✓ |
| can_edit_billing | ✓ | ✓ | ✓ | — | — | ✓ | — |
| can_approve_billing | ✓ | ✓ | — | — | — | — | — |
| can_manage_users | ✓ | — | — | — | — | — | — |
| can_view_controladoria | ✓ | ✓ | — | — | — | — | — |
| can_view_guardiao | ✓ | ✓ | — | — | — | — | — |
| can_view_estoque | ✓ | ✓ | — | — | — | — | — |
| can_view_comissao | ✓ | ✓ | — | — | — | — | ✓ |
| can_view_contestacao | ✓ | ✓ | — | ✓ | — | — | — |
| can_view_financial_values | ✓ | ✓ | ✓ | — | — | ✓ | ✓ |

## Resolução de permissões (ordem de precedência)

1. **Override individual** no model `User` (campo booleano nullable por permissão)
2. **Perfil personalizado** (`custom_role_key` → `system_settings.custom_roles`)
3. **Override de perfil** em `system_settings` chave `role_perm_{role}` (JSON)
4. **Padrão hardcoded** do perfil em `ROLE_PERMISSIONS`

Permissões novas com padrão: `PERMISSOES_NOVAS_COM_PADRAO = {"can_view_fat_clientes"}` — se ausente do perfil salvo, cai no padrão do role (evita bloquear admin ao adicionar permissão nova).

## Endpoints da API

| Método | Rota | Permissão | Descrição |
|---|---|---|---|
| POST | `/auth/login` | — | Login (retorna token JWT + dados do usuário) |
| GET | `/auth/me` | logado | Dados do usuário atual |
| POST | `/auth/change-password` | logado | Trocar senha |
| GET | `/auth/users` | can_manage_users | Lista usuários |
| POST | `/auth/users` | can_manage_users | Cria usuário |
| PUT | `/auth/users/{id}` | can_manage_users | Atualiza usuário (perfil + permissões individuais) |
| DELETE | `/auth/users/{id}` | can_manage_users | Desativa usuário |
| GET | `/auth/audit-log` | admin | Log de auditoria |

**Restrições de gestão por área:** Ao criar/editar usuário, `get_manager_scope` verifica a área do gestor logado. Um gestor de área só pode ver/editar usuários da própria área com tier "analista". Pode editar permissões do `MODULE_PERMISSIONS[sua_area]`.

## Schemas dinâmicos

`UserCreate` e `UserUpdate` são gerados dinamicamente via `create_model` com um campo `Optional[bool] = None` para cada permissão em `ALL_PERMISSIONS`. Isso garante que novas permissões adicionadas à lista são automaticamente aceitas pela API sem código extra.

Bug corrigido em 27/09/2026: permissões granulares (Faturamento, Estoque, Guardião, Controladoria) não tinham campo no schema e eram descartadas em silêncio pelo FastAPI.

## Frontend

Tela `AcessosPage.jsx` com seções por módulo (`PERM_SECTIONS`):
- **Módulos:** FATURAMENTO, COMISSIONAMENTO, GUARDIÃO, CONTROLADORIA, ORGANOGRAMA, SMT, ESTOQUE
- Toggles por permissão dentro de cada seção
- Gestor de área vê apenas as seções dos módulos da própria área
- Perfis personalizados: podem ser criados e aplicados a usuários

## Notas importantes

- **Contestação e Logística removidas da UI de permissões** (28/09 e 27/09/2026): os cards foram tirados do menu, então as seções sumiram da tela de Acessos. As permissões `can_view_contestacao` e `can_view_logistica` existem no banco e no código, mas não aparecem mais na tela.
- O Admin não pode ser criado pela tela de Acessos — apenas diretamente no banco ou pelo seed (`app/main.py`).
- Senha: bcrypt via `security.py`. Mínimo de segurança não aplicado na API (validar no frontend).
- Log de auditoria: tabela `audit_log` com action, entity, dados JSON — gravado em endpoints críticos (criação de cobrança, aprovação de ciclo, etc.).
