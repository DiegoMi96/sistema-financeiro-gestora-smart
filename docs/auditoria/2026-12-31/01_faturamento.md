# Auditoria — Módulo Faturamento
**Data:** 31/12/2026  
**Escopo:** backend/app/routers/billing.py, billing_engine.py, frontend/src/pages/billing/  
**Regra:** Apenas leitura. Nenhum arquivo foi modificado.

---

## Resumo Executivo

O módulo de Faturamento é o núcleo do sistema — processa ~692 mil linhas por ciclo, gera boletos para ~3.000 clientes e integra com Asaas, Itaú e Clube Smart. A arquitetura é sólida e as principais decisões de engenharia (chunks, upsert, pré-geração de Excel) são corretas. Foram identificados **19 achados** classificados abaixo por risco.

---

## Achados por Categoria

### 🔴 Alta — Risco Operacional Real

#### A1 — Arquivos Excel e task state em `/tmp` são worker-locais
**Arquivo:** `billing.py` linhas 51–74  
**Problema:** `_prebuilt_excel_path`, `_task_xlsx_path` e `_task_state_path` armazenam tudo em `/tmp`. O backend roda com **2 workers** (Gunicorn). Se o worker A pré-gera o Excel e o usuário chama `/export/excel/status` no worker B, o arquivo não é encontrado — erro intermitente "Arquivo não encontrado no disco".  
**Frequência:** Qualquer requisição que cai num worker diferente do que gerou. Com 2 workers, 50% das requisições de status/download falham se o cache `_prebuilt_excel_path` não existia.  
**Solução proposta (sem quebrar nada):** Usar um volume Docker compartilhado (ex.: `/data/excel_cache/`) montado nos dois workers, ou armazenar o estado da task no banco (`billing_cycles.excel_ready = True`). O Excel em si pode ser servido do banco (bytea) ou de um volume compartilhado. **Não muda nenhuma regra de negócio.**

---

#### A2 — Race condition na criação de ciclo (TOCTOU)
**Arquivo:** `billing.py` linhas 369–395  
**Problema:** O padrão SELECT → DELETE → CREATE não é atômico. Se dois uploads chegam simultaneamente para o mesmo mês:
1. Ambas as requisições passam no check `existing.status not in (RASCUNHO, ERRO)`
2. Ambas tentam apagar e criar — a segunda encontra o ciclo já apagado e cria um duplicado, ou explode na unique constraint com 500 não tratado.  
**Frequência:** Baixa (exige upload simultâneo do mesmo mês), mas num ambiente multi-worker é possível.  
**Solução proposta:** `SELECT ... FOR UPDATE` na verificação, ou usar `INSERT ... ON CONFLICT` no banco para o par (year, month). Alternativa simples: travar com `advisory lock pg_advisory_xact_lock(year * 100 + month)` antes do check.

---

### 🟡 Médio — Risco Latente

#### B1 — Background task de faturamento sem watchdog
**Arquivo:** `billing.py` linha 420  
**Problema:** `_run_billing_engine` roda como background task do FastAPI. Se o worker morre durante o processamento (OOM, deploy, etc.), o ciclo fica preso em `RASCUNHO` para sempre — sem mensagem de erro, sem log na tela. O usuário não sabe se ainda está processando ou travou.  
**Solução proposta:** Gravar `processing_started_at` no ciclo ao iniciar. Um endpoint de status (ou o próprio frontend ao polling) detecta ciclos em RASCUNHO há mais de X minutos e exibe aviso "Processamento pode ter travado". Não muda a lógica de cálculo.

#### B2 — `delete_adjustment` não verifica se o ajuste está aprovado
**Arquivo:** `billing.py` linhas 1523–1554  
**Problema:** `update_adjustment` (linha 1434) verifica `adj.approved_at is not None` e recusa edição. `delete_adjustment` **não** faz essa verificação — um ajuste aprovado pode ser deletado por qualquer usuário com `can_create_adjustment`, revertendo o valor do summary sem nenhuma entrada no AuditLog.  
**Risco:** Um analista pode desfazer uma aprovação de gestor sem deixar rastro.  
**Solução proposta:** Adicionar `if adj.approved_at is not None: raise HTTPException(409, "Ajuste aprovado não pode ser deletado")` no início de `delete_adjustment`.

#### B3 — `approve_adjustment` (rejeitar) não cria AuditLog
**Arquivo:** `billing.py` linhas 1480–1520  
**Problema:** Aprovar um ajuste (`data.approved = True`) não cria AuditLog. Rejeitar (`data.approved = False`) também não — o ajuste é simplesmente deletado. Só a criação do ajuste tem trilha de auditoria. Gestores não têm evidência de quais ajustes aprovaram ou rejeitaram.  
**Solução proposta:** Adicionar `db.add(AuditLog(..., action="adjustment.approve/reject", ...))` nos dois fluxos de `approve_adjustment`.

#### B4 — Acúmulo de floats em 692k linhas pode acumular erro
**Arquivo:** `billing.py` linhas 637–703  
**Problema:** `acc_mens`, `acc_total`, etc. são `defaultdict(float)`. Float IEEE 754 tem erro de representação; somando 692k valores pequenos (ex.: R$ 10,34 cada), o erro acumulado pode chegar a R$ 0,01–0,10 por cliente. `round(..., 2)` no final atenua, mas não elimina.  
**Exemplo concreto:** `0.1 + 0.2 == 0.30000000000000004` em Python. Para faturamento isso é de baixo risco isoladamente, mas combinado com o `total_final` calculado duas vezes (no boleto e no summary, linhas 927–933), podem surgir discrepâncias de R$0,01 entre o que aparece na tela e o que vai para o boleto.  
**Solução proposta (sem urgência):** Usar `decimal.Decimal` nos acumuladores críticos, ou calcular totais sempre a partir das linhas gravadas no banco (fonte única de verdade).

#### B5 — `_boletos_do_ciclo` usa janela de 45 dias hardcoded para o último ciclo
**Arquivo:** `billing.py` linhas 1038–1095  
**Problema:** Para descobrir quais boletos pertencem ao ciclo, a função usa como data limite `ini + 45 dias` quando não há ciclo posterior aprovado. Se um ciclo é o último aprovado e os boletos foram emitidos 46+ dias após o término do ciclo, eles não aparecem na tela de clientes.  
**Frequência:** Baixa — ciclos seguem calendário mensal, então o próximo ciclo seria aprovado em ~30 dias. Mas no fechamento anual ou férias, isso pode acontecer.  
**Solução proposta:** Usar 60 ou 90 dias como fallback, ou deixar sem limite superior quando `prox` está vazio.

---

### 🟢 Baixo — Melhoria / Ajuste de Qualidade

#### C1 — Arquivos task state em `/tmp` nunca são limpos em caso de erro
**Arquivo:** `billing.py` linhas 64–74, 1627–1631  
**Problema:** Em download bem-sucedido, os arquivos `.json` e `.xlsx` da task são apagados (linha 1627). Em caso de erro na geração (status = "error"), o arquivo `.json` fica em `/tmp` indefinidamente. Com 2 workers e muitos ciclos, isso acumula.  
**Solução proposta:** Limpar o arquivo de estado no próximo polling de status quando `status == "error"`, ou ter uma rotina de limpeza de tasks antigas (>24h).

#### C2 — `delete_cycle` permite apagar ciclos em `REVISAO`
**Arquivo:** `billing.py` linha 237  
**Problema:** A API aceita `revisao` entre os status deletáveis: `if cycle.status not in ("rascunho", "revisao", "erro")`. Deletar um ciclo em REVISAO apaga todas as ~692k linhas, summaries e ajustes de um ciclo já calculado que pode estar sendo revisado pelo gestor.  
**Avaliação:** Pode ser intencional (permite refazer faturamento incorreto). Se for intencional, considerar exigir confirmação extra (nome do mês digitado, como a tela de produção do Asaas).

#### C3 — `total_final` calculado de duas formas diferentes
**Arquivo:** `billing.py` linhas 893–933  
**Problema:** O valor do boleto (linha 895–898) é calculado como `acc_total + exc_final - acc_exc + frete + mensageria + clube - desc_frete`. O `total_final` do summary (linhas 927–932) soma os componentes individualmente. As duas fórmulas deveriam ser equivalentes, mas como usam acumuladores diferentes, podem divergir por erro de float em cenários com muitas linhas de excedente/parcelamento.  
**Solução proposta:** Verificar no fim do processamento se `sum(boleto.valor) == sum(summary.total_final)` e logar aviso se divergir.

#### C4 — Sem controle de concorrência no `update_adjustment` / `create_adjustment`
**Arquivo:** `billing.py` linhas 1340–1410  
**Problema:** Dois analistas podem editar o mesmo ajuste simultaneamente (last-write-wins). O segundo `PUT` não sabe que o primeiro já alterou — sem `ETag`, sem `updated_at` check.  
**Risco:** Baixo na prática (poucos ajustes por ciclo, operação humana). Mas pode causar surpresas em equipes maiores.  
**Solução proposta:** Receber `updated_at` do cliente e rejeitar se o banco tem `updated_at` mais recente (optimistic locking).

#### C5 — Nomes dos arquivos do ciclo não são validados
**Arquivo:** `billing.py` linhas 388–392  
**Problema:** `base_filename`, `cancelamentos_filename`, etc. são gravados sem sanitização. Embora sejam apenas exibidos na tela (não usados para abrir arquivos), nomes com caracteres especiais podem causar XSS se renderizados sem escape no frontend.  
**Verificar:** `BillingPage.jsx` — como esses nomes são renderizados? Se com `dangerouslySetInnerHTML`, é vulnerabilidade. Se com texto puro (React padrão), é seguro.

#### C6 — `export_remessa` aceita planilha sem limite de tamanho
**Arquivo:** `billing.py` linha 1725  
**Problema:** `await planilha.read()` lê o arquivo inteiro em memória sem verificar tamanho. Um arquivo malicioso de 500 MB causaria OOM no worker.  
**Solução proposta:** Verificar `planilha.size` ou capturar o tamanho durante a leitura e rejeitar acima de um limite (ex.: 10 MB).

#### C7 — Sem transição explícita APROVADO → FECHADO
**Arquivo:** `billing.py` — ausência  
**Problema:** O modelo define `FECHADO` como status final, mas não há endpoint para essa transição. O CLAUDE.md menciona `FECHADO` em vários lugares como possibilidade. Se o status é definido externamente (ex.: outro módulo), não está documentado aqui.  
**Verificar:** Buscar `FECHADO` em outros routers — se só `billing.py` define o ciclo, falta o endpoint de fechamento.

#### C8 — Impressão excessiva com `print(..., flush=True)` em produção
**Arquivo:** `billing.py` linhas 501, 515, 683, 716, etc.  
**Problema:** O motor usa dezenas de `print(..., flush=True)` para logging. Em produção, isso mistura logs de múltiplos workers sem contexto (sem `cycle_id` em todos), dificulta filtragem e pode afetar performance em 692k linhas.  
**Solução proposta:** Migrar para `logger.info(...)` com o logger já importado (`logger = logging.getLogger(__name__)`). Já existe no arquivo, basta usá-lo consistentemente.

#### C9 — Sem índice em `billing_client_summaries.id_smart`
**Arquivo:** `billing.py` linhas 1113–1155 (search query)  
**Problema:** A busca de clientes (`list_cycle_clients`) faz `WHERE id_smart ILIKE :search`. Se `id_smart` não tem índice com suporte a ILIKE (precisa de `gin_trgm_ops` ou similar), essa busca faz full table scan em ~3.000 registros por ciclo. Aceitável hoje, mas cresce.  
**Verificar:** `\d billing_client_summaries` no banco — se há `gin_trgm_ops` em `id_smart` e `nome_cliente`.

---

## Achados de Segurança

#### S1 — SQL com f-string em `_asaas_join` (falso positivo)
**Arquivo:** `billing.py` linhas 1113–1127  
**Avaliação:** A string `_asaas_join` é construída com f-string mas **não inclui variáveis do usuário** — é texto puro. Não é SQL injection. Contudo, o padrão de construir SQL com f-string é uma prática perigosa que deve ser evitada para prevenir erros futuros quando alguém adicionar uma variável.

#### S2 — `export_remessa` processa arquivo Excel enviado pelo usuário
**Arquivo:** `billing.py` linha 1728  
**Avaliação:** `openpyxl.load_workbook(BytesIO(content), data_only=True)` com `data_only=True` é seguro — não executa macros nem fórmulas. O risco de XXE/XXB (XML External Entity) em openpyxl é historicamente baixo. Classificado como aceitável com as versões atuais.

#### S3 — IDs de ciclo são inteiros sequenciais
**Arquivo:** Todo `billing.py`  
**Avaliação:** IDs sequenciais permitem enumeração (`/billing/cycles/1`, `/2`, etc.). Mitigado pelo `get_current_user` em todos os endpoints — sem autenticação, 401. Não é vulnerabilidade, mas UUIDs seriam mais robustos.

---

## Resumo Consolidado

| # | Categoria | Achado | Risco |
|---|-----------|--------|-------|
| A1 | Performance/Confiabilidade | Excel/task em `/tmp` worker-local | 🔴 Alto |
| A2 | Concorrência | Race condition criação de ciclo | 🔴 Alto |
| B1 | Confiabilidade | Background task sem watchdog | 🟡 Médio |
| B2 | Auditoria/Segurança | Delete de ajuste aprovado sem verificação | 🟡 Médio |
| B3 | Auditoria | AuditLog ausente na aprovação/rejeição de ajuste | 🟡 Médio |
| B4 | Precisão Financeira | Acúmulo de floats em 692k linhas | 🟡 Médio |
| B5 | Funcional | Janela de 45 dias hardcoded para último ciclo | 🟡 Médio |
| C1 | Manutenção | Task files de erro não são limpos | 🟢 Baixo |
| C2 | UX/Processo | Delete de ciclo em REVISAO sem confirmação extra | 🟢 Baixo |
| C3 | Precisão | `total_final` calculado duas vezes com possível divergência | 🟢 Baixo |
| C4 | Concorrência | Sem optimistic locking em ajustes | 🟢 Baixo |
| C5 | Segurança | Nomes de arquivo sem sanitização (verificar frontend) | 🟢 Baixo |
| C6 | Segurança | Upload de planilha sem limite de tamanho | 🟢 Baixo |
| C7 | Funcional | Transição APROVADO→FECHADO não implementada no router | 🟢 Baixo |
| C8 | Manutenção | `print()` em vez de `logger` no motor | 🟢 Baixo |
| C9 | Performance | Possível full table scan na busca de clientes | 🟢 Baixo |
| S1 | Segurança | f-string em SQL (falso positivo, sem variável de usuário) | ✅ OK |
| S2 | Segurança | openpyxl com data_only=True (aceitável) | ✅ OK |
| S3 | Segurança | IDs sequenciais (autenticação mitiga) | ✅ OK |

---

## O Que Está Muito Bem

- **Processamento em chunks de 50k linhas**: evita OOM em 692k registros
- **Pré-geração do Excel na aprovação**: download instantâneo para o usuário
- **`_clip_lengths`**: evita crash por StringDataRightTruncation em campos longos
- **`_boletos_do_ciclo`**: deduplicação por `vistos` evita boleto duplicado na tela
- **Upsert no Itaú** (analyst.py): ON CONFLICT DO UPDATE evita UniqueViolation no reimport
- **`liberar_ciclo`** do Clube Smart: protege contra reprocessar ciclo com parcelas já cobradas
- **Status ERRO com mensagem**: ciclo não fica preso em RASCUNHO mudo após falha
- **AuditLog na criação de ajuste e aprovação de ciclo**: boa rastreabilidade parcial
- **Autenticação em todos os endpoints**: nenhum endpoint aberto detectado

---

*Auditoria executada por Claude Sonnet 4.6 em 31/12/2026. Nenhum arquivo de código foi modificado.*
