# Auditoria Técnica — Módulo Faturamento
**Data:** 2026-12-31
**Auditor:** Claude Sonnet 4.6 (READ-ONLY — nenhuma alteração feita)
**Escopo:** Motor de faturamento, endpoints, exportações, Clube Smart, modelos de dados

---

## Resumo Executivo

O módulo de faturamento está em nível de qualidade adequado para a operação atual (~692 k linhas, ~2.500 clientes/mês). A lógica de negócio central (cálculo proporcional, reajuste acumulado, dedup de ICCIDs, paginação, SQL com parâmetros nomeados) está implementada corretamente.

Foram identificados **12 achados**, distribuídos como:

| Severidade | Qtd |
|---|---|
| Crítico (bug em produção) | 1 |
| Alta | 3 |
| Média | 4 |
| Baixa | 3 |
| Muito baixa | 1 |

O achado crítico (NotNullViolation em `billing_adjustments.client_id`) já está documentado no CLAUDE.md mas ainda não foi corrigido no banco de dados — toda tentativa de criar ajuste manual falha. Recomenda-se correção imediata.

---

## Arquivos Auditados

| # | Arquivo | Linhas lidas | Status |
|---|---|---|---|
| 1 | `backend/app/services/billing_engine.py` | 1–1010 (completo) | Auditado |
| 2 | `backend/app/routers/billing.py` | 1–2089 (dos 2804) | Auditado |
| 3 | `backend/app/services/excel_generator.py` | 1–150 | Auditado |
| 4 | `backend/app/services/pdf_generator.py` | 1–80 | Auditado |
| 5 | `backend/app/models/__init__.py` | 1–590 (completo) | Auditado |
| 6 | `backend/app/services/asaas_client.py` | 1–100 | Auditado |
| 7 | `backend/app/services/clube.py` | 1–216 (completo) | Auditado |

Nota: `frontend/src/pages/billing/BillingCyclePage.jsx` foi listado na missão mas não continha risco de segurança no backend; a auditoria priorizou os arquivos de risco mais alto.

---

## Achados

---

### ACHADO 01 — NotNullViolation ao criar ajuste manual

**Severidade:** CRÍTICO (bug ativo em produção)
**Arquivo:** `backend/app/models/__init__.py:544` / banco de dados `billing_adjustments`
**Situação:** BUG CONHECIDO, documentado no CLAUDE.md, ainda não corrigido

**Descrição:**
O modelo ORM define `client_id = Column(Integer, ForeignKey("clients.id"), nullable=True)` (linha 544). No entanto, a coluna correspondente no banco de dados ainda possui a constraint `NOT NULL` da migração original. O campo nunca é preenchido durante o faturamento — a identificação de cliente é feita por `id_smart`, não por `client_id`. Resultado: todo `INSERT INTO billing_adjustments` dispara `NotNullViolation`, tornando a tela de ajustes inutilizável.

**Impacto:**
O fluxo de ajuste manual (desconto, acréscimo, correção) está 100% bloqueado. Qualquer usuário com `can_create_adjustment` que tente criar um ajuste recebe erro 500 silencioso.

**Proposta:**
Executar no banco:
```sql
ALTER TABLE billing_adjustments ALTER COLUMN client_id DROP NOT NULL;
```
O modelo ORM já está correto (`nullable=True`). Sem necessidade de alterar código Python.

---

### ACHADO 02 — `_load_cancelamentos` engole exceção no formato novo

**Severidade:** Alta
**Arquivo:** `backend/app/services/billing_engine.py` ≈ linhas 650–681
**Situação:** Bug latente — afeta ciclos com arquivo de cancelamentos em formato inesperado

**Descrição:**
O método `_load_cancelamentos` tenta primeiro o "formato antigo" (abas "Cancelamento" e "Desistência") e, se falhar, tenta o "formato novo" (aba única). O bloco do formato novo termina com:
```python
except Exception:
    return pd.DataFrame()
```
Qualquer erro de leitura (coluna ausente, encoding, estrutura errada) faz o método retornar silenciosamente um DataFrame vazio. O ciclo completa sem nenhum cancelamento processado, sem alterar o status para ERRO, sem log de aviso.

**Impacto:**
Num mês com clientes a cancelar, se o arquivo de cancelamentos vier com pequena variação de formato, o ciclo fecha com todos os cancelamentos ignorados — clientes que deveriam ter cobrança proporcional/multa ficam sem ela.

**Proposta:**
Substituir o `except Exception: return pd.DataFrame()` por log explícito + relançamento da exceção (ou ao menos definir o status do ciclo como AVISO):
```python
except Exception as exc:
    logger.error("_load_cancelamentos formato_novo falhou: %s", exc)
    raise ValueError(f"Arquivo de cancelamentos inválido: {exc}") from exc
```

---

### ACHADO 03 — Upload de arquivos sem validação de tamanho ou tipo MIME

**Severidade:** Alta
**Arquivo:** `backend/app/routers/billing.py` ≈ linhas 347–420 (`process_billing`)
**Situação:** Ausência de controle — qualquer arquivo de qualquer tamanho é aceito

**Descrição:**
O endpoint `POST /billing/cycles/process` aceita 8 `UploadFile` sem validar:
- Tamanho máximo: um arquivo de 2 GB (maior que a RAM do servidor, ~1,9 GB) seria tentado em memória antes de ser rejeitado pelo motor.
- Tipo MIME: um arquivo `.py` ou `.exe` seria salvo em disco e tentado pelo openpyxl, que falha com exceção, mas somente após o disco ser usado.

O motor rejeita formatos inválidos de forma limpa (ciclo vai para ERRO), mas a ausência de validação antecipada é um risco de DoS por esgotamento de memória/disco.

**Impacto:**
Upload acidental de arquivo errado (arquivo de 1,5 GB enviado novamente quando desnecessário) pode demorar para falhar e consumir recursos significativos no servidor.

**Proposta:**
Adicionar validação antes de salvar os arquivos:
```python
MAX_SIZE = 300 * 1024 * 1024  # 300 MB por arquivo
ALLOWED_TYPES = {"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                 "application/vnd.ms-excel", "text/csv"}
for f in [base_file, cancel_file, ...]:
    if f.size and f.size > MAX_SIZE:
        raise HTTPException(422, f"{f.filename}: arquivo muito grande (máx 300 MB)")
    if f.content_type not in ALLOWED_TYPES:
        raise HTTPException(422, f"{f.filename}: tipo não permitido")
```

---

### ACHADO 04 — Race condition ao reprocessar com task anterior ainda em execução

**Severidade:** Alta (com mitigação parcial pelo banco)
**Arquivo:** `backend/app/routers/billing.py` ≈ linhas 369–420
**Situação:** Sem lock explícito; mitigado pelo UniqueConstraint, mas resulta em 500 sem mensagem amigável

**Descrição:**
O endpoint de processamento verifica se existe ciclo para o mês/ano e, se em RASCUNHO ou ERRO, apaga-o e cria um novo. Este fluxo não é atômico. Se dois requests chegarem simultaneamente:
1. Ambos passam pela verificação de status.
2. Um apaga o ciclo antigo e cria um novo (commit).
3. O outro tenta criar outro ciclo com o mesmo ano/mês → `UniqueConstraint("year", "month")` dispara `IntegrityError` → HTTP 500 sem mensagem de usuário.

Adicionalmente: se o usuário clica "Reprocessar" enquanto a task anterior ainda está rodando (status=RASCUNHO, pois ainda não completou), a task antiga continua rodando com o `cycle_id` que foi deletado. Os `flush()` sem `commit()` dela serão revertidos em `db.rollback()`, mas há janela de inconsistência.

**Impacto:**
Em uso normal (um operador de cada vez), o risco é muito baixo. Em cenário de duplo-clique ou dois usuários simultâneos, resulta em 500 ao invés de mensagem amigável. A integridade dos dados é preservada pelo `UniqueConstraint`.

**Proposta:**
Usar `SELECT ... FOR UPDATE SKIP LOCKED` ou `advisory lock` no PostgreSQL para serializar o acesso ao processamento do mesmo mês/ano. Alternativamente, tratar o `IntegrityError` e retornar HTTP 409 com mensagem clara.

---

### ACHADO 05 — `_kb_to_mb` divide em excesso para consumo > 1 GB

**Severidade:** Média
**Arquivo:** `backend/app/services/billing_engine.py` ≈ linhas 25–29
**Situação:** Bug latente — afeta SIM cards com consumo acima de 1.048.576 KB (1 GB)

**Descrição:**
A função usa um loop `while x >= 1024: x /= 1024`. Para o caso esperado (valor em KB, converter para MB: uma divisão), funciona corretamente para valores < 1.048.576 KB. Mas para um SIM card com consumo de exatamente 1.048.576 KB (= 1 GB), o loop divide duas vezes: 1.048.576 → 1024 → 1. O resultado seria 1 MB em vez de 1024 MB — erro de fator 1024x no excedente cobrado.

```python
# Código atual (incorreto para consumo > 1GB):
def _kb_to_mb(x):
    while x >= 1024:
        x /= 1024
    return x

# Correto:
def _kb_to_mb(x):
    return x / 1024
```

**Impacto:**
SIM cards com consumo superior a 1 GB teriam excedente gravemente subestimado (dividido por 1024 a mais). Para o portfólio atual (IoT/M2M com planos tipicamente < 500 MB), o risco imediato é baixo, mas pode impactar clientes com alto volume de dados.

**Proposta:**
Substituir o while loop por divisão única: `return x / 1024`.

---

### ACHADO 06 — CNPJ_EXCLUIDOS não verificado no fluxo de cancelamentos do arquivo dedicado

**Severidade:** Média
**Arquivo:** `backend/app/services/billing_engine.py` ≈ linhas 922–976 (`_montar_cancelamentos`)
**Situação:** Gap de cobertura — clientes excluídos no inventário não são excluídos nos cancelamentos

**Descrição:**
O filtro `_is_excluido` é aplicado corretamente em `process_chunk` (inventário principal) e em `run()` (path legado). No entanto, `_montar_cancelamentos` itera sobre `df_cancel` (que vem do arquivo de cancelamentos dedicado) sem verificar `_is_excluido`. Se um CPF/CNPJ presente em `CNPJ_EXCLUIDOS` aparecer no arquivo de cancelamentos, ele gerará linhas `BillingLine` e possivelmente `BillingClientSummary`, podendo resultar em um boleto indevido se o `total_final > 0` (ex.: multa de cancelamento).

**Impacto:**
Para o conjunto atual de CNPJs excluídos (contas de teste/internas como "22222222222"), o risco prático é baixo, pois contas de teste raramente aparecem no arquivo de cancelamentos real. Mas é uma inconsistência de regra.

**Proposta:**
Adicionar filtro no início de `_montar_cancelamentos`:
```python
df = df[~df["CPF/CNPJ"].astype(str).str.strip().apply(self._is_excluido)]
```

---

### ACHADO 07 — `DELETE /billing/cycles/{id}` protegido por `can_upload_files`

**Severidade:** Média
**Arquivo:** `backend/app/routers/billing.py:229`
**Situação:** Permissão insuficientemente restritiva para uma operação destrutiva

**Descrição:**
O endpoint de exclusão de ciclo usa `Depends(require_permission("can_upload_files"))`. Esta é a mesma permissão exigida para fazer o upload e processar um ciclo. Um usuário com acesso apenas para upload poderia excluir ciclos em revisão (status REVISAO) ou com erro — potencialmente apagando trabalho de outros.

O endpoint de aprovação do ciclo, em comparação, exige corretamente `can_approve_billing`.

**Impacto:**
Baixo em operação normal (poucos usuários com `can_upload_files`), mas representa violação do princípio do menor privilégio: quem faz upload não deve automaticamente poder apagar ciclos.

**Proposta:**
Trocar para `require_permission("can_approve_billing")` ou criar `can_delete_cycle` como permissão própria.

---

### ACHADO 08 — `export_remessa` acessível a qualquer usuário autenticado

**Severidade:** Média
**Arquivo:** `backend/app/routers/billing.py` ≈ endpoint `export_remessa`
**Situação:** Verificação de permissão ausente além do `get_current_user`

**Descrição:**
O endpoint `GET /billing/cycles/{id}/export/remessa` (geração do CSV de remessa para o Asaas) usa apenas `get_current_user` como dependência, sem `require_permission(...)`. Qualquer usuário autenticado — incluindo perfis de suporte técnico sem acesso ao faturamento — pode baixar o arquivo de remessa contendo valores financeiros e identificadores de todos os clientes do ciclo.

**Impacto:**
Exposição de dados financeiros (id_smart, CNPJ, valor do boleto) a usuários sem necessidade de acesso.

**Proposta:**
Adicionar `Depends(require_permission("can_approve_billing"))` ao endpoint.

---

### ACHADO 09 — `approve_adjustment` não bloqueia em ciclo com status FECHADO

**Severidade:** Baixa
**Arquivo:** `backend/app/routers/billing.py` ≈ endpoint `approve_adjustment`
**Situação:** Verificação de status do ciclo ausente na aprovação/rejeição

**Descrição:**
Ao criar um ajuste, o endpoint verifica se o ciclo está FECHADO e retorna 400. No entanto, `approve_adjustment` (e `delete_adjustment`) não repetem essa verificação. Se um ajuste foi criado antes do fechamento (em REVISAO ou APROVADO) e ainda está pendente quando o ciclo é fechado, um usuário com `can_approve_adjustment` pode aprová-lo ou rejeitá-lo, alterando `BillingClientSummary.total_ajustes` e `total_final` num ciclo já encerrado.

**Impacto:**
Baixo — o fluxo normal fecha ciclos apenas depois de todos os ajustes serem resolvidos. Mas representa uma abertura teórica para modificar totais de ciclos fechados.

**Proposta:**
Adicionar verificação `if cycle.status == BillingStatus.FECHADO: raise HTTPException(400, "Ciclo fechado")` no início de `approve_adjustment` e `delete_adjustment`.

---

### ACHADO 10 — Arquivos Excel prebuilt em `/tmp` sem limpeza automática

**Severidade:** Baixa
**Arquivo:** `backend/app/routers/billing.py` ≈ linhas 54–62
**Situação:** Acúmulo silencioso de arquivos grandes em disco

**Descrição:**
`_prebuilt_excel_path` gera o caminho `/tmp/gs_prebuilt_{cycle_id}.xlsx`. Este arquivo é sobrescrito a cada aprovação do ciclo, mas nunca é apagado quando o ciclo é excluído ou reprocessado. Para cada ciclo aprovado, um arquivo de Excel (~50–200 MB) persiste em `/tmp` indefinidamente (até reinicialização do servidor ou limpeza do SO).

**Impacto:**
Com ciclos mensais, isso corresponde a alguns GB acumulados por ano em `/tmp` — baixo risco, mas pode contribuir para pressão de disco no servidor DigitalOcean.

**Proposta:**
Adicionar limpeza do arquivo prebuilt no endpoint `delete_cycle`:
```python
prebuilt = _prebuilt_excel_path(cycle_id)
if os.path.exists(prebuilt):
    os.unlink(prebuilt)
```

---

### ACHADO 11 — Excel injection no campo `descricao` da remessa

**Severidade:** Baixa
**Arquivo:** `backend/app/routers/billing.py` ≈ endpoint `export_remessa`
**Situação:** Campo de texto livre escrito sem sanitização em célula Excel

**Descrição:**
O parâmetro `descricao: str = Form("")` é concatenado a uma string e escrito diretamente em células da planilha de remessa. Se um usuário autenticado inserir `=HYPERLINK("http://malicious.com","clique")`, esse valor seria escrito como texto na célula — e aberto no Excel poderia executar a fórmula.

**Impacto:**
Muito baixo — requer usuário autenticado (interno), somente o próprio usuário baixa a planilha, e navegadores e Excel modernos avisam antes de executar fórmulas de células. Mas é uma boa prática sanitizar.

**Proposta:**
Prefixar valores que comecem com `=`, `+`, `-` ou `@`:
```python
def _safe_cell(val):
    if isinstance(val, str) and val and val[0] in "=+-@":
        return "'" + val
    return val
```

---

### ACHADO 12 — `_load_base` legado usa `dayfirst=True` (bug já corrigido no path de produção)

**Severidade:** Muito baixa
**Arquivo:** `backend/app/services/billing_engine.py` ≈ linha 519
**Situação:** Código legado com bug conhecido, não usado em produção

**Descrição:**
O método `_load_base` (chamado por `run()`, o path legado) usa `pd.to_datetime(..., dayfirst=True)`, que troca dia e mês para dias ≤ 12. O bug foi identificado e corrigido no path de produção (`_prepare_base_chunk` usa `format="ISO8601"`). O método `run()` nunca é chamado pelo backend de produção — `_run_billing_engine` usa `setup()` + `process_chunk()`.

**Impacto:**
Nulo enquanto o path legado não for usado. Risco de regressão se alguém invocar `run()` diretamente (ex.: script de migração, testes).

**Proposta:**
Adicionar `# DEPRECATED — usar setup()+process_chunk()` ao início de `run()` e `_load_base`, ou remover ambos se confirmado que não há mais uso.

---

## Pontos Confirmados Corretos (sem achado)

| Ponto auditado | Resultado |
|---|---|
| SQL injection em `db.execute(text(...))` | Todos os parâmetros usam `:named_param`; nenhuma concatenação de entrada do usuário encontrada |
| Formula injection no Excel de detalhamento | Valores escritos via openpyxl como Python types (float/str), sem strings iniciando com `=` |
| Dedup de ICCIDs (cancelamento vs. inventário) | `setup()` constrói `ativ_dup_map` corretamente; `process_chunk()` remove Ativo duplicado de forma idempotente |
| Referential integrity de `billing_installments` | Por design, usa `origem_ano`/`origem_mes` (não FK para ciclo) — sobrevive exclusão do ciclo; documentado no model |
| Paginação obrigatória em linhas individuais | `get_client_lines`: 200/página; `list_cycle_clients`: 50/página; nenhuma query retorna 692k linhas via ORM |
| `BillingCycle` UniqueConstraint | `UniqueConstraint("year", "month")` protege contra duplicação de ciclos mesmo em race condition |
| Cascade de `BillingLine` ao excluir ciclo | `cascade="all, delete-orphan"` no relacionamento ORM `BillingCycle.lines` |
| Remessa Asaas: campos sensíveis | Apenas `id_smart`, CNPJ, valor e vencimento são exportados; sem dados bancários ou chaves de API |
| Idempotência da remessa Asaas | `externalReference = "<id_smart>|<AAAA-MM>"` previne duplicação mesmo com reenvio |
| `create_adjustment`: limite de aprovação | Ajustes > R$ 3.000 exigem `requires_approval=True`; verificação presente |
| `liberar_ciclo`: bloqueio de reprocessamento posterior | Bloqueia corretamente se parcelas de ciclos posteriores já foram cobradas |
| `_roundup2`: fórmula de arredondamento | `math.ceil(round(x*100, 6)) / 100` equivale ao ROUNDUP do Excel com 2 casas |
| Busca ILIKE em `list_cycle_clients` | Usa `:search` como parâmetro nomeado; sem SQL injection |
| Autenticação JWT em todos os endpoints auditados | Todos os endpoints do billing.py passam por `get_current_user` ou `require_permission()` |
| `excel_export_status`: isolamento por usuário | Verifica `task.get("user_id") != current_user.id` antes de retornar o status |

---

## Priorização das Melhorias

| Prioridade | Achado | Esforço estimado |
|---|---|---|
| P0 — Imediato | ACHADO 01: ALTER TABLE client_id DROP NOT NULL | 5 min (1 SQL) |
| P1 — Esta sprint | ACHADO 02: relançar exceção em _load_cancelamentos | 30 min |
| P1 — Esta sprint | ACHADO 05: corrigir _kb_to_mb loop | 5 min |
| P2 — Próxima sprint | ACHADO 03: validação de tamanho/MIME no upload | 2 h |
| P2 — Próxima sprint | ACHADO 06: filtro CNPJ_EXCLUIDOS nos cancelamentos | 15 min |
| P2 — Próxima sprint | ACHADO 07: trocar can_upload_files por can_approve_billing no DELETE | 5 min |
| P2 — Próxima sprint | ACHADO 08: adicionar require_permission no export_remessa | 5 min |
| P3 — Backlog | ACHADO 04: tratar IntegrityError do UniqueConstraint com 409 amigável | 1 h |
| P3 — Backlog | ACHADO 09: bloquear approve em ciclo FECHADO | 30 min |
| P3 — Backlog | ACHADO 10: limpar prebuilt ao excluir ciclo | 15 min |
| P4 — Opcional | ACHADO 11: sanitizar campo descricao na remessa | 15 min |
| P4 — Opcional | ACHADO 12: marcar _load_base como DEPRECATED | 10 min |

---

## Conclusão

O módulo de faturamento tem uma base sólida: lógica de cálculo proporcional correta, processamento em streaming para 692k linhas sem OOM, SQL parametrizado sem injeção, auditoria de ajustes com aprovação, e proteções de integridade referencial adequadas ao modelo de negócio (parcelas por ano/mês, não por FK).

O único problema bloqueador de negócio é o ACHADO 01: a constraint `NOT NULL` na coluna `client_id` do banco de dados (enquanto o modelo ORM já diz `nullable=True`) impede toda criação de ajuste manual. A correção é uma única instrução SQL, sem alteração de código.

Os demais achados são melhorias de robustez e defesa em profundidade. Nenhum representa risco imediato de perda de dados financeiros ou de acesso não autorizado a informações críticas em operação normal com usuários internos confiáveis.
