# Módulo 07 — Gestão de Acessos

## O que é

Sistema de autenticação e controle de permissões do sistema. Gerencia usuários, papéis (roles), permissões granulares por módulo e emite os tokens JWT usados por todos os módulos (incluindo Guardião e Estoque).

---

## Arquivos principais

| Arquivo | Responsabilidade |
|---------|-----------------|
| `backend/app/routers/auth.py` | API de autenticação e gestão de usuários (`/auth/*`) |
| `backend/app/core/security.py` | JWT, hash de senha (bcrypt) |
| `backend/app/core/permissions.py` | Lista `ALL_PERMISSIONS` e decorator `require_permission` |
| `backend/app/models/__init__.py` (model `User`) | Tabela `users` |
| `frontend/src/pages/acessos/AcessosPage.jsx` | Tela de gestão de usuários |
| `frontend/src/contexts/AuthContext.jsx` | Estado global de autenticação (React) |

---

## Tabela `users`

| Campo | Tipo | Descrição |
|-------|------|-----------|
| `id` | int | PK |
| `name` | str | Nome do usuário |
| `email` | str | E-mail (login) |
| `hashed_password` | str | Senha bcrypt |
| `role` | enum | Papel padrão (ver abaixo) |
| `custom_role_key` | str (opcional) | Papel customizado (substitui o `role` para permissões) |
| `is_active` | bool | Usuário ativo |
| `ultimo` | datetime | Último login |
| `can_*` (colunas) | bool (nullable) | Permissão individual — `null` = herda do perfil |

---

## Papéis (roles) e acessos padrão

| `role` | Label | Acesso padrão |
|--------|-------|--------------|
| `admin` | Administrador | Todas as permissões |
| `gestor` | Gestor / Diretoria | Dashboard, Faturamento (aprovar), Controladoria, Comissionamento |
| `contas_receber` | Analista Financeiro | Faturamento (editar), Cobrança, Comissão analistas |
| `suporte_tecnico` | Suporte Técnico | Contestação, Logística |
| `logistica` | Logística | Upload de planilhas, fretes |
| `backoffice` | Backoffice | Operações internas, faturamento, ajustes |
| `comercial` | Comercial | Comissionamento, painel de resultados |

---

## Permissões individuais

Cada usuário pode ter permissões individuais que **sobrescrevem** o padrão do perfil.

```python
# backend/app/core/permissions.py
ALL_PERMISSIONS = [
    # Dashboard
    "can_view_dashboard",

    # Faturamento
    "can_view_faturamento",
    "can_edit_billing",
    "can_approve_billing",
    "can_view_fat_ciclos",
    "can_view_fat_ciclo_detalhe",
    "can_view_fat_cliente_detalhe",
    "can_view_fat_clientes",          # Aba Clientes (CNPJ, e-mail, telefone)
    "can_create_adjustment",
    "can_approve_adjustment",
    "can_upload_files",
    "can_sync_asaas",
    "can_view_financial_values",
    "can_export_excel",
    "can_export_pdf",

    # Contestação
    "can_view_contestacao",
    "can_view_cont_ciclos",
    "can_view_cont_ciclo_detalhe",
    "can_view_cont_allcom",

    # Comissionamento de executivos/vendedores
    "can_view_comissao",
    "can_view_com_consolidado",
    "can_view_com_executivo",
    "can_view_com_vendedor",
    "can_view_com_dealer",
    "can_view_com_indicadores",
    "can_view_com_projeto_especial",
    "can_view_com_gestor_operacoes",
    "can_view_com_diretor_comercial",
    "can_view_com_diretor_adm",
    "can_view_com_cadastro",
    "can_view_com_importar",

    # Logística
    "can_view_logistica",

    # Organograma
    "can_view_organograma",
    "can_edit_organograma",

    # Controladoria (dashboard gerencial)
    "can_view_controladoria",
    "can_view_ctrl_indicadores",
    "can_view_ctrl_dre",
    "can_view_ctrl_sales",
    "can_view_ctrl_ops",
    "can_view_ctrl_logistics",
    "can_view_ctrl_rh",
    "can_view_ctrl_fluxo_caixa",

    # Gestão de usuários
    "can_manage_users",
    "can_view_configuracoes",

    # SMT / Guardião
    "can_view_smt",
    "can_view_guardiao",

    # Controle de Estoque
    "can_view_estoque",
    "can_view_est_dashboard",
    "can_view_est_geral",
    "can_view_est_smart",
    "can_view_est_smt",
    "can_view_est_upload",
    "can_view_est_saida_dashboard",
    "can_view_est_saida_resumo",
    "can_view_est_saida_dia",
    "can_view_est_saida_retornos",
    "can_view_est_canc_dashboard",
]
```

**Bug corrigido em 27/09/2026**: metade das permissões não tinha campo no schema Pydantic. O FastAPI descartava esses campos silenciosamente, e as permissões nunca eram salvas. Corrigido com geração dinâmica dos campos via `create_model` a partir de `ALL_PERMISSIONS`.

---

## Endpoints

```
POST /auth/login                 → faz login, retorna JWT
GET  /auth/me                    → retorna dados do usuário logado
GET  /auth/verify                → verifica token + retorna permissões atualizadas
GET  /auth/users                 → lista usuários (requer can_manage_users)
POST /auth/users                 → cria usuário
PUT  /auth/users/{id}            → edita usuário (pode editar e-mail desde 27/09/2026)
DELETE /auth/users/{id}          → desativa usuário
PUT  /auth/users/{id}/password   → altera senha
```

---

## Autenticação JWT

- Algoritmo: **HS256**
- Expiração: configurável via `ACCESS_TOKEN_EXPIRE_MINUTES` (padrão 60 min)
- Chave: `SECRET_KEY` (`.env`)
- O **mesmo token** é aceito pelo Guardião (`GESTORA_JWT_SECRET`) e pelo Estoque

### Storage no frontend

```javascript
localStorage.setItem('token', jwtToken)
localStorage.setItem('user', JSON.stringify({ id, nome, email, role, perfil, pages, ... }))
```

O Guardião e o Estoque leem essas chaves diretamente (mesma origem).

---

## Gestão de Acessos por Área

Gestores de área têm acesso restrito:
- Podem ver e editar apenas usuários da **própria área** (mapa Operações/Comercial/Administrativo).
- Permissão: `can_manage_users` com escopo de área.

---

## Tela de Gestão de Acessos (`AcessosPage.jsx`)

- Lista todos os usuários com nome, e-mail, perfil e permissões.
- Permite criar, editar e desativar usuários.
- Para cada permissão: toggle individual — `true` força "sim", `false` força "não", `null` herda do perfil.
- Mostra badge de páginas da Controladoria por usuário.

---

## Seed inicial

O usuário admin padrão é criado automaticamente em `app/main.py` ao subir o backend:
```
E-mail: admin@gestorasmart.com.br
Senha:  Gestora@2024
```
Alterar imediatamente em produção.
