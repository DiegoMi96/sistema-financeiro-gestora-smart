# Auditoria — Módulo Organograma
**Data:** 2026-12-31  
**Auditor:** Sistema automatizado  
**Status:** Concluída  
**Arquivos analisados:**
- `backend/app/routers/organograma.py`
- `frontend/src/pages/organograma/OrganoPage.jsx`
- `backend/app/core/permissions.py` (permissões do módulo)
- `backend/app/main.py` (montagem dos routers)

---

## Resumo executivo

O módulo de Organograma tem uma postura de segurança globalmente satisfatória. Todos os endpoints de leitura e escrita exigem JWT válido, e a escrita (criar/editar/excluir membros e fotos) é bloqueada por permissão granular (`can_edit_organograma`). O único risco concreto identificado é uma ausência de sanitização do parâmetro `filename` no endpoint público de fotos, que pode ser explorado para path traversal — acesso a arquivos fora do diretório de fotos sem nenhuma autenticação.

---

## Achados

### 🟡 Importante — Path traversal no endpoint público de fotos

**Arquivo:** `backend/app/routers/organograma.py`, linhas 181–186  
**Rota:** `GET /api/organograma/photos/{filename}` (router público, sem autenticação)

```python
@public_router.get("/photos/{filename}")
def get_photo(filename: str):
    path = os.path.join(PHOTOS_DIR, filename)   # PHOTOS_DIR = "/app/uploads/org_photos"
    if not os.path.exists(path):
        raise HTTPException(404, "Foto não encontrada")
    return FileResponse(path)
```

`os.path.join` não impede segmentos `../`. Uma requisição como:

```
GET /api/organograma/photos/../../etc/passwd
```

resolve para `/etc/passwd` dentro do container. Embora o impacto no container Docker isolado seja limitado (os arquivos sensíveis ficam em variáveis de ambiente ou volumes, não em `/etc`), o vetor existe e não requer autenticação.

**Exploração concreta:** `GET /api/organograma/photos/../../app/app/config.py` poderia expor o código-fonte. `../../proc/1/environ` pode expor variáveis de ambiente do processo (incluindo `SECRET_KEY`, `DATABASE_URL`, `ASAAS_API_KEY`).

**Correção sugerida (sem alterar código agora):**
```python
# Adicionar antes de FileResponse:
safe = os.path.realpath(path)
if not safe.startswith(os.path.realpath(PHOTOS_DIR)):
    raise HTTPException(404, "Foto não encontrada")
```

---

### 🟢 Melhoria — Validação de tipo de arquivo por MIME type apenas

**Arquivo:** `backend/app/routers/organograma.py`, linha 145  

```python
if not (file.content_type or "").startswith("image/"):
    raise HTTPException(400, "Envie uma imagem (JPG ou PNG)")
```

O `content_type` vem do cabeçalho HTTP enviado pelo cliente e pode ser forjado. Um arquivo com conteúdo malicioso (HTML/SVG com script, por exemplo) pode ser enviado com `content-type: image/jpeg`. O risco é baixo porque: (a) requer `can_edit_organograma`, (b) o arquivo é servido com `FileResponse` que usa o Content-Type do sistema operacional, não o do upload. Mesmo assim, recomenda-se inspecionar os primeiros bytes (magic bytes) ou usar uma biblioteca como `python-magic`.

---

### 🟢 Melhoria — Extensão do arquivo derivada do nome enviado pelo usuário sem allowlist

**Arquivo:** `backend/app/routers/organograma.py`, linha 148

```python
ext = file.filename.rsplit(".", 1)[-1].lower() if "." in (file.filename or "") else "jpg"
filename = f"{member_id}_{uuid.uuid4().hex[:8]}.{ext}"
```

Sem um allowlist de extensões (`jpg`, `jpeg`, `png`, `webp`), um usuário pode enviar um arquivo com extensão `.svg`, `.html` ou `.php`. SVG pode conter JavaScript que executa no navegador quando carregado diretamente. Sugestão: `ext = ext if ext in {"jpg","jpeg","png","webp","gif"} else "jpg"`.

---

## Pontos positivos

- **Autenticação obrigatória em todos os endpoints de dados:** o `router` principal tem `dependencies=[Depends(get_current_user)]` na linha 20, cobrindo todos os GETs (`/members`, `/tree`) e todos os métodos de escrita em uma única declaração — sem risco de esquecer a dependência em um endpoint individual.
- **Permissão granular para escrita:** criação, edição, exclusão e upload de foto exigem `can_edit_organograma` via `Depends(require_permission(...))` declarado individualmente (linhas 104, 113, 126, 136, 167). O padrão da maioria dos perfis é `False`.
- **Soft-delete:** a exclusão de membro apenas marca `is_active = False` (linha 131) — sem perda de histórico.
- **Nenhum dado financeiro ou sensível exposto:** o serializer `_out()` (linhas 61–76) retorna apenas: id, nome, cargo, departamento, tipo, parent_id, photo_url, flags de visibilidade e notas. Nenhum salário, CPF, e-mail corporativo ou dado financeiro.
- **Frontend controla canEdit corretamente:** `OrganoPage.jsx` linha 783 deriva `canEdit` de `can('can_edit_organograma')` vindo do `AuthContext` — o botão Editar só aparece para quem tem a permissão real.
- **Nome de arquivo gerado pelo sistema:** o filename salvo é sempre `{member_id}_{uuid4().hex[:8]}.{ext}`, tornando imprevisível para um atacante externo adivinhar URLs de fotos de membros específicos.

---

## Pendências conhecidas

- O endpoint de fotos tem um risco de path traversal (descrito acima) que deve ser corrigido antes de considerar o módulo auditado como seguro.
- Não foi localizado o arquivo `docs/tecnica/07_organograma.md` — documentação técnica do módulo ausente.
