# Organograma — Documentação Técnica

## Visão geral

Módulo para exibição e gestão do organograma da empresa Gestora Smart. Suporta dois modos de visualização: institucional (estrutura interna) e comercial (times comerciais). Permite gerenciar membros, cargos, fotos, hierarquia e vagas.

**Acesso:** Menu "Organograma" no sistema principal.

**Permissões:** `can_view_organograma` (visualização) e `can_edit_organograma` (edição)

## Stack

- **Backend:** FastAPI (`backend/app/routers/organograma.py`)
- **Fotos:** armazenadas em `/app/uploads/org_photos` (dentro do container)
- **Frontend:** React (`frontend/src/pages/organograma/`)

## Modelo de dados (OrgMember)

Tabela `org_members` — um registro por membro ou vaga.

| Campo | Tipo | Descrição |
|---|---|---|
| `id` | int (PK) | Identificador |
| `name` | str | Nome completo |
| `role_title` | str | Cargo / título |
| `department` | str | Departamento / área |
| `member_type` | str | Tipo: `employee`, `vacancy`, `partner`, etc. |
| `parent_id` | int (FK) | ID do gestor imediato (hierarquia) |
| `photo_path` | str | Caminho relativo da foto em `org_photos/` |
| `is_active` | bool | Ativo no organograma |
| `is_vacancy` | bool | Indica que é uma vaga (posição aberta) |
| `show_in_institucional` | bool | Aparece no modo institucional |
| `show_in_comercial` | bool | Aparece no modo comercial |
| `sort_order` | int | Ordem de exibição entre irmãos |
| `notes` | str | Observações internas |

## Endpoints da API

| Método | Rota | Permissão | Descrição |
|---|---|---|---|
| GET | `/organograma/members` | logado | Lista todos os membros (ativos e inativos) |
| GET | `/organograma/tree?view=...` | logado | Árvore hierárquica (view=institucional \| comercial) |
| POST | `/organograma/members` | can_edit_organograma | Cria membro |
| PUT | `/organograma/members/{id}` | can_edit_organograma | Atualiza membro |
| DELETE | `/organograma/members/{id}` | can_edit_organograma | Remove membro (soft delete via is_active=false ou deleção) |
| POST | `/organograma/members/{id}/photo` | can_edit_organograma | Faz upload de foto (multipart/form-data) |
| DELETE | `/organograma/members/{id}/photo` | can_edit_organograma | Remove foto do membro |
| GET | `/photos/{filename}` | **público** | Serve a foto (rota pública — não exige login) |

## Visualizações

**`GET /organograma/tree?view=institucional`** — retorna a árvore filtrando membros com `show_in_institucional=true`.

**`GET /organograma/tree?view=comercial`** — retorna a árvore filtrando membros com `show_in_comercial=true`.

A árvore é construída recursivamente a partir dos membros sem `parent_id` (raiz) e ordenada por `sort_order`.

## Fotos

- Upload: `POST /organograma/members/{id}/photo` — recebe arquivo de imagem via multipart
- Salvas em: `/app/uploads/org_photos/{id}_{nome_original}.{ext}` (dentro do container Docker)
- Servidas em: `GET /photos/{filename}` — rota pública no nginx/FastAPI, sem autenticação
- **Atenção:** a rota de fotos é pública — qualquer pessoa com o URL direto vê a foto, mesmo sem login no sistema

## Hierarquia

- Hierarquia definida pelo campo `parent_id`
- Raiz do organograma: membros sem `parent_id`
- Profundidade ilimitada (recursivo)
- `sort_order` define a ordem entre irmãos do mesmo pai

## Tipos de membro

- `employee` — colaborador ativo
- `vacancy` — vaga aberta (`is_vacancy = true`)
- `partner` — parceiro externo
- Outros tipos personalizados podem ser usados

## Frontend

Tela em `frontend/src/pages/organograma/OrganoPage.jsx`:
- Toggle entre visualização Institucional e Comercial
- Modo edição: adicionar, editar, reordenar, fazer upload de foto
- Visualização em árvore hierárquica
- Cards de vaga com indicação visual diferenciada

## Notas

- O volume de fotos (`/app/uploads/org_photos`) precisa ser persistido no Docker Compose para sobreviver a rebuilds — verificar `volumes:` no docker-compose.yml
- O roteador `/photos/{filename}` é registrado fora do prefixo `/organograma` (rota raiz do router) para permitir acesso público sem o prefixo do módulo
- Soft delete não está implementado como padrão: `DELETE` pode remover fisicamente ou pode ser adaptado para setar `is_active=false` dependendo da versão
