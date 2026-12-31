# Auditoria — Módulo Organograma
**Data:** 31/12/2026
**Escopo:** backend/app/routers/organograma.py, backend/app/models/__init__.py (OrgMember), frontend/src/pages/organograma/OrganoPage.jsx
**Regra:** Apenas leitura. Nenhum arquivo foi modificado.

---

## Resumo Executivo

O Organograma é um módulo nativo do sistema principal (FastAPI + PostgreSQL), sem dependência de serviços externos. A autenticação foi corretamente implementada: o router exige login em todos os endpoints, e as operações de escrita exigem adicionalmente a permissão `can_edit_organograma`. O endpoint público de fotos é a única exceção intencional e justificada.

Há um risco de path traversal no endpoint público de fotos que merece correção pontual. O modelo de dados não contém campos salariais ou de CPF, mantendo exposição de dados pessoais em nível aceitável para um organograma corporativo interno.

---

## Arquivos Auditados

| Arquivo | Situação |
|---|---|
| `backend/app/routers/organograma.py` | Lido integralmente |
| `backend/app/models/__init__.py` (classe `OrgMember`, linhas 601–638) | Lido |
| `backend/app/main.py` (registro de routers + seed, linhas 25, 160, 288–374) | Lido |
| `frontend/src/pages/organograma/OrganoPage.jsx` | Lido (parcialmente — layout e uso de orgApi) |
| `frontend/src/contexts/ModuleContext.jsx` (card Organograma) | Verificado |

---

## Achados

### ACHADO O-01 — Path traversal no endpoint público de fotos
**Severidade:** MÉDIO
**Situação:** Plausível. O endpoint público `/api/organograma/photos/{filename}` resolve o arquivo assim:

```python
path = os.path.join(PHOTOS_DIR, filename)   # PHOTOS_DIR = "/app/uploads/org_photos"
if not os.path.exists(path):
    raise HTTPException(404, "Foto não encontrada")
return FileResponse(path)
```

O parâmetro `filename` vem diretamente da URL sem sanitização. O FastAPI/Starlette não bloqueia `..` em path parameters simples (apenas `/` não é permitido por padrão). Uma requisição como:

```
GET /api/organograma/photos/../../../../etc/passwd
```

Resultaria em `os.path.join("/app/uploads/org_photos", "../../../../etc/passwd")` = `/etc/passwd`, e `FileResponse` serviria o arquivo se ele existir.

**Mitigação parcial existente:** (a) O nginx pode normalizar o caminho antes do `proxy_pass` dependendo da configuração. (b) Em prática, `photo_path` é sempre gravado no banco com formato controlado (`{member_id}_{uuid8}.{ext}`) — um atacante precisaria chamar o endpoint diretamente com um caminho malicioso. (c) O sistema roda em container Docker: um `../../../../etc/passwd` só acessa arquivos dentro do container, não do host.

**Impacto potencial dentro do container:** arquivos de configuração, secrets em variáveis de ambiente gravadas em arquivos temporários, chaves privadas se houver.

**Proposta:** Adicionar sanitização antes de resolver o path:
```python
import os, pathlib

@public_router.get("/photos/{filename}")
def get_photo(filename: str):
    # Rejeita qualquer componente ".." ou "/" no nome do arquivo
    if ".." in filename or "/" in filename or "\\" in filename:
        raise HTTPException(400, "Nome de arquivo inválido")
    path = os.path.join(PHOTOS_DIR, filename)
    # Verificação extra: confirma que o path final está dentro de PHOTOS_DIR
    if not pathlib.Path(path).resolve().is_relative_to(PHOTOS_DIR):
        raise HTTPException(400, "Nome de arquivo inválido")
    if not os.path.exists(path):
        raise HTTPException(404, "Foto não encontrada")
    return FileResponse(path)
```

---

### ACHADO O-02 — Sem limite de tamanho no upload de fotos
**Severidade:** BAIXO
**Situação:** Confirmado. O endpoint `POST /organograma/members/{id}/photo` não verifica o tamanho do arquivo:

```python
content = await file.read()
with open(os.path.join(PHOTOS_DIR, filename), "wb") as f:
    f.write(content)
```

O FastAPI tem limite de corpo padrão configurável, mas não há limite explícito no código nem verificação do tamanho de `content`. Um arquivo muito grande (ex.: vídeo enviado como JPEG) passaria na checagem de MIME type (`file.content_type.startswith("image/")`) e seria gravado em disco.

**Impacto:** Baixo — a rota exige `can_edit_organograma`, que é uma permissão administrativa restrita. O abuso precisaria de um usuário admin mal-intencionado ou de uma conta comprometida.

**Proposta:** Adicionar verificação de tamanho após o `await file.read()`:
```python
MAX_PHOTO_SIZE = 5 * 1024 * 1024  # 5 MB
if len(content) > MAX_PHOTO_SIZE:
    raise HTTPException(400, "Imagem muito grande. Limite: 5 MB.")
```

---

### ACHADO O-03 — Campo `notes` expõe informações internas a qualquer usuário logado
**Severidade:** BAIXO (decisão de design)
**Situação:** Confirmado. O campo `notes` (500 chars) é retornado pela API para qualquer usuário autenticado que tenha `can_view_organograma`. O campo pode conter observações internas sobre colaboradores (motivo de saída, contrato especial, etc.).

**Impacto:** Qualquer usuário do sistema com acesso ao Organograma pode ver as `notes` de todos os membros. Não há granularidade — ou se vê tudo ou não se vê nada.

**Proposta de curto prazo:** Orientar quem preenche `notes` a não colocar informações que não deveriam ser vistas por todos os usuários do sistema. No `OrganoPage.jsx`, verificar se `notes` é exibido para todos ou apenas para administradores (não foi verificado no frontend — a lógica de exibição depende da implementação da tela).

---

## Pontos Confirmados Corretos

- **Autenticação obrigatória em todos os endpoints de dados**: o router é declarado com `dependencies=[Depends(get_current_user)]`. Nenhum endpoint de leitura ou escrita é acessível sem login. Correto — isso resolve o problema anterior documentado na memória do projeto ("achado /clientes sem permissão no App.jsx:148" do relatório de auditoria de 08/08/2026, onde `organograma.py` constava como pendência).

- **Permissão granular para escrita**: `POST /members`, `PUT /members/{id}`, `DELETE /members/{id}`, `POST /members/{id}/photo`, `DELETE /members/{id}/photo` — todos exigem `can_edit_organograma` via `_require_edit_org = Depends(require_permission("can_edit_organograma"))`. Leitura (`GET /members`, `GET /tree`) requer apenas login.

- **Endpoint público de fotos é uma exceção intencional**: `public_router` sem dependência de auth serve `GET /api/organograma/photos/{filename}` para que `<img src>` funcione sem enviar cabeçalhos de autorização. Isso é correto pelo design do navegador. O risco (O-01) é de path traversal, não de exposição indevida das fotos dos colaboradores.

- **Sem dados sensíveis no modelo**: `OrgMember` não contém CPF, CNPJ, salário, dados bancários ou qualquer PII além de nome e cargo. O campo `member_type` (CLT/PJ/Parceiro/etc.) revela o vínculo trabalhista, mas isso é informação do organograma corporativo — aceitável para usuários logados.

- **Soft delete implementado**: `DELETE /members/{id}` não apaga o registro — seta `is_active = False`. Dados históricos são preservados. Correto.

- **Fotos antigas removidas no upload**: ao fazer upload de nova foto, a anterior é deletada do disco para não acumular arquivos órfãos. Correto.

- **Nomes de arquivo gerados com UUID**: `{member_id}_{uuid.uuid4().hex[:8]}.{ext}` — nomes não previsíveis. Correto.

- **Seed de organograma inicial protegido contra reexecução**: `seed_organograma()` só roda se a tabela estiver vazia. Correto.

- **Visões `institucional` e `comercial` funcionando**: `GET /tree?view=institucional` filtra por `show_in_institucional`, `GET /tree?view=comercial` por `show_in_comercial`. Correto.

- **Hierarquia recursiva via `parent_id`**: `OrgMember` tem auto-referência com `parent_id` e relationships `children`/`parent`. O frontend computa o layout de árvore client-side (Reingold-Tilford simplificado). A API retorna lista plana — sem recursão no backend. Correto.

---

## Priorização

| # | Achado | Urgência |
|---|---|---|
| 1 | O-01: Path traversal no endpoint de fotos | Alta — correção pontual, 10 minutos |
| 2 | O-02: Sem limite de tamanho no upload | Baixa |
| 3 | O-03: `notes` visível para todos os usuários logados | Baixa — decisão de design |

---

## Conclusão

O Organograma é o módulo com melhor postura de segurança dos três auditados neste bloco: autenticação e permissões estão corretas, sem dados sensíveis no modelo, soft delete preserva histórico. O único problema de segurança real (path traversal em fotos) é de baixo impacto prático dado o contexto Docker, mas deve ser corrigido por boas práticas. A correção é trivial e não requer redesign.
