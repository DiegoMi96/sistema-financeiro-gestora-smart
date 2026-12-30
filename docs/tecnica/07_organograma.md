# Módulo 06 — Organograma

## O que é

Módulo de estrutura organizacional da empresa. Exibe a hierarquia de membros, cargos e departamentos. Permite upload de fotos e tem duas visões: Institucional e Comercial.

---

## Arquivos principais

| Arquivo | Responsabilidade |
|---------|-----------------|
| `backend/app/routers/organograma.py` | API REST (`/organograma/*`) |
| `backend/app/models/__init__.py` (model `OrgMember`) | Tabela `org_members` |
| `frontend/src/pages/organograma/OrganoPage.jsx` | Tela principal do organograma |

---

## Tabela do banco

**`org_members`**

| Campo | Tipo | Descrição |
|-------|------|-----------|
| `id` | int | PK |
| `name` | str | Nome completo |
| `role_title` | str | Cargo |
| `department` | str (opcional) | Departamento |
| `member_type` | str | Tipo: `CLT`, `PJ`, `Estágio`, etc. |
| `parent_id` | int (FK) | Superior hierárquico |
| `is_active` | bool | Ativo no organograma |
| `is_vacancy` | bool | Vaga em aberto (não é pessoa real) |
| `show_in_institucional` | bool | Aparece na visão Institucional |
| `show_in_comercial` | bool | Aparece na visão Comercial |
| `sort_order` | int | Ordem de exibição entre irmãos |
| `photo_url` | str (opcional) | Caminho da foto |
| `notes` | str (opcional) | Observações internas |

---

## Endpoints

```
GET  /organograma/members                 → lista todos os membros ativos (requer login)
GET  /organograma/members/{id}            → detalhe do membro (requer login)
POST /organograma/members                 → cria membro (requer can_edit_organograma)
PUT  /organograma/members/{id}            → edita membro (requer can_edit_organograma)
DELETE /organograma/members/{id}          → remove membro (requer can_edit_organograma)
POST /organograma/members/{id}/photo      → faz upload da foto (requer can_edit_organograma)
DELETE /organograma/members/{id}/photo    → remove foto (requer can_edit_organograma)
GET  /organograma/photos/{filename}       → serve a foto (público — sem auth — para usar em <img src>)
```

---

## Fotos

Armazenadas em `/app/uploads/org_photos/` dentro do container backend.  
Servidas pelo router público (sem autenticação) para funcionar como atributo `src` de `<img>`.

---

## Permissões

| Permissão | Acesso |
|-----------|--------|
| `can_view_organograma` | Ver o organograma (todos os logados com essa permissão) |
| `can_edit_organograma` | Criar, editar, excluir membros e fazer upload de fotos |

Leitura = qualquer usuário logado com `can_view_organograma`.  
Escrita = rota `/organograma/gerenciar` no frontend, exige `can_edit_organograma`.

---

## Visões disponíveis

- **Institucional**: membros com `show_in_institucional = true`
- **Comercial**: membros com `show_in_comercial = true`

Um membro pode aparecer nas duas visões simultaneamente.
