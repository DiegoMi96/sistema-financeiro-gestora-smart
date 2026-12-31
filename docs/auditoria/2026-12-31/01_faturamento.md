# Auditoria — Módulo de Faturamento
**Data:** 2026-12-31  
**Escopo:** Read-only. Nenhum arquivo do sistema foi modificado.  
**Arquivos auditados:** `docs/tecnica/01_faturamento.md`, `billing_engine.py`, `billing.py`, `excel_generator.py`, `pdf_generator.py`, `models/__init__.py` (tabelas billing_*), `BillingPage.jsx`, `BillingCyclePage.jsx`, `AttentionPage.jsx`

---

## Resumo Executivo

O módulo de Faturamento tem uma arquitetura sólida e bem documentada. O motor de processamento (billing_engine.py) lida corretamente com ~692k linhas via streaming, chunks e advisory locks. A separação de responsabilidades entre engine, router e geradores de exportação é clara. No entanto, foram encontrados **5 achados críticos** que podem causar valores cobrados incorretamente, dados divergentes entre summary e realidade, ou bloqueio do fluxo de aprovação. Dois achados críticos são de natureza comportamental (aprovação sem verificar ciclo FECHADO; ajuste com requires_approval afeta o total antes da aprovação), um é um bug de cálculo latente (_kb_to_mb), um é um furo de imutabilidade do ciclo fechado (Excel stale), e um é a pendência conhecida do CLAUDE.md (NotNullViolation em billing_adjustments.client_id).

---

## Achados

### 🔴 Crítico

---

**[C1] NotNullViolation latente em `billing_adjustments.client_id`**  
**Arquivo:** `backend/app/models/__init__.py:544`  
**Status:** Pendência já documentada no CLAUDE.md como "ainda não corrigido"

O modelo ORM declara `client_id = Column(Integer, ForeignKey("clients.id"), nullable=True)` (linha 544), mas o CLAUDE.md indica que a coluna no PostgreSQL ainda tem restrição `NOT NULL` de uma migração anterior — a alteração no modelo não foi espelhada em uma migration de banco. Qualquer tentativa de criar um ajuste manual dispara `NotNullViolation` e retorna HTTP 500 ao usuário.

**Impacto:** Funcionalidade de ajuste manual completamente inoperante em produção.  
**Correção:** Executar `ALTER TABLE billing_adjustments ALTER COLUMN client_id DROP NOT NULL;` no banco de produção. A correção no model.py sem a migration é ineficaz.

---

**[C2] `approve_adjustment` não verifica se o ciclo está FECHADO**  
**Arquivo:** `backend/app/routers/billing.py` (endpoint `PUT /cycles/{cycle_id}/adjustments/{adj_id}/approve`)

O endpoint de aprovação/rejeição de ajustes não verifica `cycle.status`. Um ciclo FECHADO deve ser imutável, mas um usuário com `can_approve_billing` pode aprovar ou rejeitar ajustes em ciclos FECHADOS, alterando `total_ajustes` e `total_final` do `BillingClientSummary` de um ciclo já encerrado. Os endpoints de criação e exclusão de ajustes verificam `FECHADO` corretamente; a aprovação não.

**Impacto:** Corrupção de dados de ciclo fechado. O total do cliente pode ser alterado retroativamente após o ciclo ter sido faturado.  
**Correção:** Adicionar no início do handler: `if cycle.status == BillingStatus.FECHADO: raise HTTPException(400, "Ciclo fechado")`.

---

**[C3] Ajuste com `requires_approval=True` afeta o summary imediatamente**  
**Arquivo:** `backend/app/routers/billing.py` (função `create_adjustment`)

Quando `valor_diferenca > 3000`, o campo `requires_approval` é marcado como `True`, sinalizando que o ajuste precisa ser aprovado. Porém, o código atualiza `summary.total_ajustes` e `summary.total_final` **imediatamente** na criação do ajuste, antes de qualquer aprovação. Somente quando o ajuste é **rejeitado** o summary é revertido.

**Impacto:** Durante a janela entre criação e aprovação/rejeição, o Excel de exportação, a tela de breakdown e a remessa Asaas refletem um valor que ainda não foi aprovado. Um ajuste de R$50.000 rejeitado na manhã seguinte terá sido exibido e potencialmente usado como base de remessa por horas.  
**Correção:** Manter `requires_approval=True` ajustes em estado "pendente" sem afetar o summary até a aprovação. Alternativamente, aplicar o delta somente no momento da aprovação.

---

**[C4] Excel pré-gerado fica obsoleto após ajustes em ciclo APROVADO**  
**Arquivo:** `backend/app/routers/billing.py` (funções `_bg_excel_pregenerate` e download do Excel)

Quando um ciclo é aprovado, o backend dispara `_bg_excel_pregenerate(cycle_id)` que gera e salva o Excel em `/tmp/gs_prebuilt_{cycle_id}.xlsx`. O endpoint de download serve esse arquivo cacheado se ele existir. O problema: ajustes são permitidos em ciclos APROVADOS (bloqueados apenas em FECHADOS). Qualquer ajuste criado, aprovado ou deletado após a pré-geração resulta em um Excel desatualizado sendo servido silenciosamente.

**Impacto:** O usuário faz download do Excel de um ciclo APROVADO com ajustes, mas recebe a versão sem eles. Remessa ou conferência feita com esse arquivo estará incorreta.  
**Correção:** Invalidar (deletar) o arquivo `/tmp/gs_prebuilt_{cycle_id}.xlsx` sempre que um ajuste for criado, atualizado ou deletado no ciclo. Ou, remover o cache e gerar sob demanda.

---

**[C5] Bug em `_kb_to_mb`: loop while sub-calcula excedente para valores >= 1 GB**  
**Arquivo:** `backend/app/services/billing_engine.py:25-29`

```python
def _kb_to_mb(v):
    if not v or v == 0: return 0.0
    x = float(v)
    while x >= 1024: x /= 1024  # BUG: divide N vezes até x < 1024
    return x
```

A função deve converter KB → MB dividindo por 1024 **uma vez**. O loop `while x >= 1024` divide repetidamente. Para valores >= 1.048.576 KB (1 GB), divide duas vezes, retornando o valor em GB em vez de MB. Exemplo: 2.097.152 KB (2 GB) retorna 2 em vez de 2048 MB, sub-calculando o excedente por fator de 1024.

**Impacto:** Clientes com consumo de dados acima de 1 GB são sub-cobrados no componente de excedente. Para IoT/M2M corporativo, 1 GB por SIM card é raro mas possível.  
**Correção:** Substituir o loop por `return x / 1024`.

---

### 🟡 Importante

---

**[I1] `asaas_customers_sync` carregado sem filtro na validação de remessa**  
**Arquivo:** `backend/app/routers/billing.py:2002` (função `_validar_core`)

```python
for r in db.execute(_t("SELECT ... FROM asaas_customers_sync")).fetchall():
```

A query não tem cláusula `WHERE`. Todos os registros da tabela são carregados em memória a cada chamada de validação de planilha. Conforme a base de clientes no Asaas cresce, essa operação se torna um full table scan e pode causar timeouts na validação.

**Impacto:** Degradação de performance crescente na aba Importação do ciclo.  
**Correção:** Filtrar apenas os CPF/CNPJs presentes na planilha em validação, ou criar um índice na coluna `cpf_cnpj` e usar `IN (...)` parametrizado.

---

**[I2] Task state do Excel em `/tmp` — incompatível com ambiente multi-worker**  
**Arquivo:** `backend/app/routers/billing.py:51-55`

```python
def _task_state_path(cycle_id): return f"/tmp/gs_billing_{cycle_id}_state.json"
def _task_xlsx_path(cycle_id):  return f"/tmp/gs_billing_{cycle_id}.xlsx"
def _prebuilt_excel_path(cycle_id): return f"/tmp/gs_prebuilt_{cycle_id}.xlsx"
```

Em Docker com múltiplos workers (Gunicorn/Uvicorn multi-process), cada processo tem seu próprio `/tmp`. Uma tarefa iniciada no worker 1 grava o estado em `/tmp` do worker 1; a poll do frontend pode cair no worker 2, que não encontra o arquivo e retorna "não iniciado". Resultado: o usuário vê que a exportação "falhou" ou fica em loop, mesmo com a geração concluída.

**Impacto:** Exportação de Excel inconsistente em produção com mais de um worker.  
**Correção:** Persistir o estado da task no banco de dados (tabela `billing_cycles` ou nova `billing_tasks`) ou usar Redis como store compartilhado.

---

**[I3] Rota legada `_load_base` usa `dayfirst=True` — inversão de dia/mês**  
**Arquivo:** `backend/app/services/billing_engine.py` (método `_load_base`, linha ~521)

O caminho legado de leitura da base usa `pd.to_datetime(..., dayfirst=True)`, o que pode trocar dia e mês em datas ambíguas (ex.: `01/02/2026` pode ser interpretado como 1 de fevereiro ou 2 de janeiro). O caminho atual (streaming) usa `format="ISO8601"`, que é correto. Se `run()` (método legado) for chamado com arquivos no formato ISO, as datas serão parseadas eroneamente.

**Impacto:** Cálculo de proporcional por dias incorreto para ciclos processados via rota legada.  
**Correção:** Remover a rota legada ou alinhar o parser para ISO8601.

---

**[I4] Pré-ativo promovido para Ativo pela presença de `data_ativacao` não nula**  
**Arquivo:** `backend/app/services/billing_engine.py:785-793`

```python
df.loc[mask_pre & ((_con_tmp > 0) | (_consumo_kb > 0) | _da_tmp.notna() | _sms_tmp), "Status"] = "Ativo"
```

Qualquer linha Pré-ativo com `data_ativacao` preenchida (`notna()`) é promovida para Ativo e cobrada mensalidade cheia. Se a operadora preenche `data_ativacao` com data futura (ativação programada), o SIM card é cobrado no mês anterior à ativação real.

**Impacto:** Cobrança antecipada de mensalidade para SIM cards com ativação futura programada.  
**Correção:** Filtrar `_da_tmp` para datas dentro do mês de referência do ciclo: `_da_tmp.notna() & (_da_tmp <= mes_fim_ts)`.

---

**[I5] Race condition na criação concorrente de ciclo para o mesmo mês**  
**Arquivo:** `backend/app/routers/billing.py` (endpoint `POST /cycles/process`)

A verificação de ciclo existente e a criação do novo ciclo não são atômicas. Sob duas requisições simultâneas para o mesmo ano/mês, ambas podem passar pelo `if cycle:` antes de qualquer `db.commit()`. A segunda INSERT falhará com `IntegrityError` (UniqueConstraint em `(year, month)`) e retornará HTTP 500.

**Impacto:** Usuário recebe erro 500 inesperado; a primeira requisição completa corretamente, mas a mensagem de erro do segundo worker pode confundir o operador.  
**Correção:** Envolver a criação em `try/except IntegrityError` e retornar 409 Conflict com mensagem clara, ou usar `SELECT ... FOR UPDATE` para serializar as verificações.

---

**[I6] `approve_adjustment` captura todas as exceções sem contexto**  
**Arquivo:** `backend/app/routers/billing.py` (endpoint `PUT /cycles/{cycle_id}/adjustments/{adj_id}/approve`)

No caminho de **rejeição** (`data.approved=False`), após deletar o ajuste e atualizar o summary, há um `except Exception:` amplo que levanta 500 sem preservar a exceção original. Se o `db.commit()` falhar após deletar o ajuste mas antes de confirmar a reversão do summary, o estado fica inconsistente e o erro original é mascarado.

**Impacto:** Perda de rastro de erro; possível inconsistência entre `billing_adjustments` e `billing_client_summaries` em falha de commit.  
**Correção:** Logar a exceção original; verificar se a operação de reversão do summary e a deleção do ajuste são atômicas no mesmo `db.commit()`.

---

### 🟢 Melhoria

---

**[M1] Arquivos `/tmp/gs_prebuilt_*.xlsx` nunca são explicitamente limpos**  
**Arquivo:** `backend/app/routers/billing.py`

Os arquivos de Excel pré-gerado em `/tmp/gs_prebuilt_{cycle_id}.xlsx` não têm TTL nem rotina de limpeza. Acumulam indefinidamente no container (ou até reinicialização). Para ~12 ciclos/ano com ~3000 clientes cada, o arquivo pode ter dezenas de MB.

**Sugestão:** Adicionar limpeza no `close_cycle` (quando o ciclo vai para FECHADO, o Excel pré-gerado já não é necessário) ou implementar TTL via cron.

---

**[M2] `delete_cycle` permite exclusão de ciclos em status REVISAO**  
**Arquivo:** `backend/app/routers/billing.py:226-237`

O endpoint `DELETE /cycles/{cycle_id}` aceita ciclos com status `RASCUNHO` e `REVISAO`. Um ciclo em revisão pode ter sido revisado pelo financeiro e aguardar aprovação. Permitir deleção nesse estado pode descartar trabalho realizado.

**Sugestão:** Restringir deleção apenas a status `RASCUNHO` e `ERRO`. Ciclos em `REVISAO` ou superiores devem exigir downgrade manual ou justificativa.

---

**[M3] `AttentionPage`: deleção sequencial por linha em vez de batch**  
**Arquivo:** `frontend/src/pages/billing/AttentionPage.jsx` (função `handleDelete`)

Para cada `r` nos rows de um grupo de cliente, o código chama `attentionApi.remove(r.id)` sequencialmente em um loop. Para um cliente com 10 motivos de atenção, são 10 requisições HTTP em série.

**Sugestão:** Implementar endpoint `DELETE /attention/bulk` que aceite lista de IDs, ou pelo menos executar as requisições em paralelo com `Promise.all`.

---

**[M4] `BillingPage`: status `rascunho` rotulado como "Processando" é ambíguo**  
**Arquivo:** `frontend/src/pages/billing/BillingPage.jsx`

O `STATUS_CFG` mapeia `rascunho` → "Processando". Porém, o status `rascunho` persiste mesmo após falha catastrófica do billing engine — até que o backend consiga atualizar para `ERRO`. Durante essa janela (que pode ser longa em falhas de DB), o usuário vê "Processando" para um ciclo que na verdade falhou.

**Sugestão:** Adicionar um campo `processing_started_at` no ciclo. Se o ciclo estiver em `rascunho` por mais de X minutos, exibir alerta de "Possível falha — verificar logs".

---

**[M5] `_boletos_do_ciclo` consulta todos os ciclos sem paginação**  
**Arquivo:** `backend/app/routers/billing.py` (função `_boletos_do_ciclo`, linha ~1049)

A função busca o "próximo ciclo" consultando todos os ciclos em status APROVADO/FECHADO sem LIMIT. Conforme o sistema acumula anos de ciclos, esta query cresce linearmente.

**Sugestão:** Adicionar `.order_by(BillingCycle.year.desc(), BillingCycle.month.desc()).limit(5)` para limitar o escopo da busca.

---

**[M6] Polling de exportação do Excel sem backoff**  
**Arquivo:** `frontend/src/pages/billing/BillingCyclePage.jsx`

O frontend consulta o status da exportação a cada 5 segundos por até 120 tentativas (10 minutos). Sem backoff exponencial, isso gera carga constante no backend durante toda a janela de espera, mesmo quando o Excel levará minutos para gerar.

**Sugestão:** Implementar backoff: começar com 2s, dobrar a cada tentativa, cap em 30s.

---

## Pontos Positivos

- **Deduplicação de ICCID** (`cancel_iccids_base`): a lógica de Ativo+Cancelamento para o mesmo SIM card no mesmo mês é bem implementada e documentada.
- **Advisory locks**: o uso de `pg_try_advisory_lock` antes do processamento previne execuções simultâneas do mesmo ciclo.
- **Streaming de Excel com openpyxl `read_only`**: adequado para arquivos de ~1,5 GB sem explodir a memória.
- **Idempotência no Asaas**: `externalReference = "<id_smart>|<AAAA-MM>"` garante que cobranças duplicadas sejam detectadas.
- **Regra `sem_arredondamento`**: bem isolada em `_calcular` via flag por cliente, sem poluir a lógica geral.
- **Endpoints de breakdown e exportação com permissões granulares**: uso de `require_permission` consistente em todo o router.
- **Documentação técnica** (`docs/tecnica/01_faturamento.md`): regras de negócio, golden rules e fluxos bem documentados e atualizados.

---

## Pendências Conhecidas (já documentadas no CLAUDE.md)

| ID  | Descrição | Status |
|-----|-----------|--------|
| C1  | `NotNullViolation` em `billing_adjustments.client_id` ao criar ajuste manual | Aberto |

---

## Resumo de Prioridades

| Prioridade | ID | Descrição resumida |
|------------|----|--------------------|
| 🔴 Alta | C1 | NotNullViolation: ajuste manual inoperante em produção |
| 🔴 Alta | C2 | approve_adjustment não bloqueia ciclo FECHADO |
| 🔴 Alta | C3 | Ajuste requires_approval altera summary antes da aprovação |
| 🔴 Alta | C4 | Excel pré-gerado stale após ajustes pós-aprovação |
| 🔴 Alta | C5 | _kb_to_mb sub-calcula excedente para consumo >= 1 GB |
| 🟡 Média | I1 | asaas_customers_sync full table scan na validação |
| 🟡 Média | I2 | /tmp task state incompatível com multi-worker Docker |
| 🟡 Média | I3 | _load_base legado usa dayfirst=True |
| 🟡 Média | I4 | Pré-ativo com data_ativacao futura promovido incorretamente |
| 🟡 Média | I5 | Race condition na criação concorrente de ciclo |
| 🟡 Média | I6 | approve_adjustment captura exceções sem contexto |
| 🟢 Baixa | M1 | Arquivos /tmp/gs_prebuilt_* sem limpeza |
| 🟢 Baixa | M2 | delete_cycle permite exclusão de REVISAO |
| 🟢 Baixa | M3 | AttentionPage: deleção sequencial em vez de batch |
| 🟢 Baixa | M4 | Status "rascunho" ambíguo como "Processando" |
| 🟢 Baixa | M5 | _boletos_do_ciclo sem paginação de ciclos |
| 🟢 Baixa | M6 | Polling de Excel sem backoff exponencial |
