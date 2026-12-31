# Auditoria — Módulo Comissionamento
**Data:** 31/12/2026
**Auditor:** Claude Sonnet 4.6 (sessão read-only — nenhum arquivo foi modificado)
**Escopo:** comissionamento de analistas e de vendedores; motor Clube Smart (parcelamento)

---

## Resumo Executivo

O módulo de **Comissionamento dos Analistas** (`/analyst-commission`) está operacional, com lógica bem testada e documentada (vencimento original Asaas, janela de fim de semana, margem 95%, fechamento automático no dia 28). O mecanismo de congelamento (`AnalystCommissionLock`) resolve o risco histórico de o Asaas sobrescrever dados de meses já encerrados.

Foram identificados **10 achados** distribuídos em três severidades. Nenhum é crítico ou de alta severidade. Três são de média severidade (risco operacional concreto); os demais são baixos ou muito baixos.

O **Comissionamento de Vendedores** existe como protótipo estático (HTML em `/comissionamento/`) com backend de persistência (`routers/comissionamento.py`). O cálculo real de comissão por vendedor não foi implementado no backend — situação documentada no CLAUDE.md como "Módulo 3 — NÃO INICIADO". As permissões granulares por painel estão corretamente implementadas no backend.

---

## Arquivos Auditados

| Arquivo | Função |
|---|---|
| `backend/app/routers/analyst_commission.py` | Cálculo e endpoints do comissionamento de analistas |
| `backend/app/services/analyst_commission_freeze.py` | Fechamento automático (congelamento) no dia 28 |
| `backend/app/services/clube.py` | Motor Clube Smart: parcelamento e desconto de frete |
| `backend/app/services/billing_engine.py` | Motor de faturamento (integra parcelamento) |
| `backend/app/services/asaas_sync.py` | Sincronização de pagamentos Asaas |
| `backend/app/models/__init__.py` | Modelos `BillingInstallment`, `AnalystCommissionLock`, etc. |
| `backend/app/routers/comissionamento.py` | API de extratos/estado do comissionamento de vendedores |
| `backend/app/utils/business_days.py` | `effective_due_date` / `effective_due_date_sql` |
| `backend/app/core/permissions.py` | Mapeamento de permissões por perfil |
| `frontend/src/pages/billing/AnalystCommissionPage.jsx` | Tela dos analistas |
| `comissionamento/` (HTML estáticos) | Protótipo de comissionamento de vendedores/dealers |

---

## Achados

---

### ACHADO 01 — Freeze: contador `boletos` sempre igual a `pagos` em mês fechado

**Severidade:** Média
**Arquivo:** `backend/app/services/analyst_commission_freeze.py` linhas 73–76
**Situação:** Bug confirmado por leitura de código

**Descrição:**
O método `fechar_mes` itera sobre `_boletos_detalhados()`, que retorna linhas de tipo `'recebido'` **apenas para boletos pagos dentro da janela** (`WHERE {pago_expr}`). Para cada linha `'recebido'`, o código faz:

```python
a["boletos"] += 1
a["pagos"] += 1
```

Isso faz com que `boletos == pagos` sempre em um mês fechado (os boletos emitidos mas não pagos no dia desaparecem da contagem).

Na consulta ao vivo (`comissionamento()`), a CTE `r` calcula:
- `boletos = COUNT(*)` — todos os boletos elegíveis (pagos e não pagos)
- `pagos = COUNT(*) FILTER (WHERE x.pago)` — só os pagos no dia

**Impacto:** O display de "boletos emitidos" vs "boletos pagos" fica incorreto no mês fechado (mostram o mesmo número). A adimplência financeira (`recebido / faturado`) e o valor da comissão **não são afetados** — esses usam `faturado` e `recebido`, que estão corretos.

**Proposta:** Em `fechar_mes`, adicionar uma segunda query agregada para contar o total de boletos elegíveis (pagos + não pagos), armazenando-o separadamente do `pagos`.

---

### ACHADO 02 — `billing_installments` sem UniqueConstraint em `(plano, parcela)`

**Severidade:** Média
**Arquivo:** `backend/app/models/__init__.py` linhas 481–484
**Situação:** Ausência de constraint confirmada por leitura de código

**Descrição:**
A tabela `billing_installments` define dois índices de performance, mas não tem UniqueConstraint em `(plano, parcela)`:

```python
__table_args__ = (
    Index("ix_inst_due", "due_ano", "due_mes", "status"),
    Index("ix_inst_cobrada", "cobrada_ano", "cobrada_mes"),
)
```

A proteção contra duplicidade é feita **somente em código** via `liberar_ciclo()`, chamada antes de `planejar()` em `billing.py:509`. Se dois workers processarem o mesmo ciclo simultaneamente (janela de concorrência antes do lock de BD ser adquirido), ambos podem chamar `planejar()` sem `liberar_ciclo` ter deletado os anteriores.

**Impacto:** Duplicidade silenciosa de parcelas: um cliente receberia, por exemplo, 6 linhas de parcela em vez de 3, com cobrança em dobro.

**Proposta:** Adicionar `UniqueConstraint("plano", "parcela", name="uq_installment_plano_parcela")` a `__table_args__` de `BillingInstallment`. Exige migration.

---

### ACHADO 03 — `original_due_date` só cobre 2 meses atrás (MONTHS_BACK=2)

**Severidade:** Média
**Arquivo:** `backend/app/services/asaas_sync.py` linha 18
**Situação:** Comportamento confirmado por leitura de código

**Descrição:**
A sincronização do Asaas busca apenas mês atual + anterior (`MONTHS_BACK = 2`). Boletos de meses anteriores sem `original_due_date` gravado não serão preenchidos retroativamente via sync normal. O UPSERT preserva o valor já gravado (`COALESCE(asaas_payments_sync.original_due_date, EXCLUDED.original_due_date)`), mas boletos antigos que nunca passaram pelo sync pós-coluna continuam com `NULL`.

O cálculo cai no fallback `COALESCE(original_due_date, due_date)`, usando o `due_date` atual (possivelmente prorrogado) — distorcendo o agrupamento por dia (10/15/20/25).

**Impacto:** Para meses já fechados pelo freeze (dia 28), o problema está mitigado — o snapshot foi tirado com os dados disponíveis à época. Para consultas retroativas de meses abertos (ex.: reabrir outubro para verificação), a coluna pode estar errada em boletos remarcados.

**Proposta:** Executar backfill pontual: `UPDATE asaas_payments_sync SET original_due_date = due_date WHERE original_due_date IS NULL` para boletos históricos onde o vencimento nunca foi prorrogado, ou aumentar `MONTHS_BACK` para 6 durante uma janela de recuperação.

---

### ACHADO 04 — Feriados não são considerados na janela de vencimento

**Severidade:** Baixa
**Arquivo:** `backend/app/utils/business_days.py`; comentário linha 14–15 de `analyst_commission.py`
**Situação:** Comportamento documentado e aceito

**Descrição:**
A janela "pago no dia" se estende para fins de semana (sábado → segunda), mas não para feriados nacionais. Um boleto vencendo na sexta antes de um feriado prolongado (ex.: 7 de setembro, feriado na segunda) encerra a janela no sábado — pagamento na terça-feira (primeiro dia útil real) não conta para a comissão.

A régua de cobrança (`services/cobranca.py`) já calcula feriados nacionais + Carnaval + Sexta Santa + Corpus Christi. O admin pode criar um override de janela pela tela de Comissionamento (cabeçalho editável da coluna) — essa é a mitigação atual.

**Proposta:** Importar o cálculo de feriados de `cobranca.py` para `business_days.py`. Se o custo de implementação for alto, manter o override manual como mitigação suficiente e documentar quais meses requerem ajuste manual.

---

### ACHADO 05 — Comissionamento de Vendedores: apenas persistência, sem cálculo no backend

**Severidade:** Baixa
**Arquivo:** `backend/app/routers/comissionamento.py`; `/comissionamento/*.html`
**Situação:** Situação documentada no CLAUDE.md como "Módulo 3 — NÃO INICIADO"

**Descrição:**
O router `comissionamento.py` persiste extratos (`ComissaoExtrato`), estado do sistema (`ComissaoEstado`), ciclos por perfil (`ComissaoCiclo`) e cadastros de parceiros. Toda a lógica de cálculo de comissão por vendedor vive no **protótipo estático** (HTML/JS em `/comissionamento/`), que calcula no navegador com base em planilhas importadas manualmente.

Não existe tabela `cliente_vendedor` nem campo `ss_ID` vinculando cliente a vendedor no banco.

**Impacto:** Sem risco imediato (o protótipo funciona de forma autônoma). Risco futuro: o estado salvo em `ComissaoEstado` / `ComissaoImportacao` pode acumular dados obsoletos sem governança de retenção. Dependência de o usuário manter o navegador aberto durante o processamento — perda de sessão perde o cálculo não persistido.

**Proposta:** Garantir que `ComissaoEstado` seja versionada por mês de referência e que haja rotina de limpeza de registros com mais de 12 meses. Planejar a migração do cálculo para o backend quando o volume de dados crescer.

---

### ACHADO 06 — `can_view_comissao` False para CONTAS_RECEBER cria documentação enganosa

**Severidade:** Baixa
**Arquivo:** `backend/app/core/permissions.py` linha 258; `backend/app/routers/analyst_commission.py` linhas 173–176
**Situação:** Comportamento intencional, mas implícito e frágil

**Descrição:**
A permissão `can_view_comissao` está configurada como `False` para `UserRole.CONTAS_RECEBER`, mas os analistas ainda acessam `/analyst-commission` via verificação direta `is_analyst(db, user.id)` dentro do endpoint:

```python
if not is_analyst(db, user.id):
    raise HTTPException(status_code=403, ...)
alvo_id = user.id
```

A tela de Configurações de Acesso pode mostrar `can_view_comissao = False` para um analista que de fato tem acesso à aba. Um desenvolvedor futuro pode remover `is_analyst` achando que a permissão `can_view_comissao` é suficiente (ou vice-versa).

**Proposta:** Adicionar comentário explícito em `permissions.py` explicando que o acesso dos analistas à aba `/analyst-commission` é controlado por `is_analyst`, não por `can_view_comissao`. Alternativa mais robusta: criar permissão separada `can_view_analyst_commission`.

---

### ACHADO 07 — Freeze parcialmente incompleto é indistinguível de completo

**Severidade:** Baixa
**Arquivo:** `backend/app/services/analyst_commission_freeze.py` linhas 48–50
**Situação:** Edge case em fechamento manual ou falha de commit parcial

**Descrição:**
`fechar_mes` verifica idempotência verificando se existe QUALQUER `AnalystCommissionLock` para o mês:

```python
ja_fechado = db.query(AnalystCommissionLock.id).filter_by(year=year, month=month).first()
if ja_fechado:
    return {"status": "skipped", "reason": "mês já fechado"}
```

Se o commit falhou após inserir apenas alguns dos 4 vencimentos (ex.: 10/15/20 mas não 25), `fechar_mes` retornaria `skipped` em qualquer retry, deixando o mês **parcialmente fechado**: dias 10/15/20 usariam o snapshot; dia 25 continuaria calculado ao vivo. A tela exibiria `fechado = True` (porque `bool(snap_rows)` é verdadeiro).

**Proposta:** Mudar a checagem de idempotência para verificar se **todos os 4 dias** estão presentes: `len(snap_rows) == 4`. Se incompleto, refazer o fechamento do que falta.

---

### ACHADO 08 — `staleTime: 0` causa recálculo a cada navegação na aba

**Severidade:** Baixa
**Arquivo:** `frontend/src/pages/billing/AnalystCommissionPage.jsx` linhas 139–140
**Situação:** Decisão de trade-off documentada no CLAUDE.md

**Descrição:**
A query principal usa `staleTime: 0` + `refetchOnMount: 'always'`. O CLAUDE.md documenta isso como fix para o problema de dados desatualizados após importação do Itaú. No entanto, isso faz a tela buscar e recalcular dados toda vez que o usuário navega para ela, mesmo que tenha saído por apenas 1 segundo.

O cálculo envolve CTEs encadeadas (bol0 → base → bol → elig → fat, r), cruzando `asaas_payments_sync` + `itau_boletos` + `billing_client_summaries`. Em meses com 2.500+ clientes e 3.000+ boletos, isso pode ser lento.

**Proposta:** `staleTime: 30_000` (30s) como compromisso; manter a invalidação explícita no upload do Itaú (que já existe). Isso evita o recálculo na navegação rápida mantendo a atualização após importação.

---

### ACHADO 09 — Cancelamento total antecipa parcelas sem alerta na tela de aprovação

**Severidade:** Baixa
**Arquivo:** `backend/app/services/clube.py` linhas 199–207
**Situação:** Comportamento correto pela regra de negócio, sem visibilidade para o gestor

**Descrição:**
Quando um cliente não tem mais nenhuma linha ativa (`p.id_smart not in vivos`), `planejar()` antecipa todas as parcelas pendentes para o ciclo corrente, cobrando na fatura daquele mês o saldo que seria das parcelas seguintes. A lógica é correta pela regra de negócio documentada. Porém, não há alerta na tela de aprovação do ciclo informando quantos clientes tiveram parcelas antecipadas e qual o valor adicional gerado.

**Impacto:** O gestor aprova o ciclo sem visibilidade sobre as antecipações. Pode causar surpresa em clientes que recebem uma cobrança maior que o esperado.

**Proposta:** Incluir no breakdown do ciclo (tela de aprovação) um bloco "Clube Smart — Antecipações" com a lista de clientes e valores antecipados. Os dados já estão disponíveis no retorno de `planejar()` (`n_antecipadas`).

---

### ACHADO 10 — Config de meta/percentual herdada sem alerta visual

**Severidade:** Muito Baixa
**Arquivo:** `backend/app/routers/analyst_commission.py` linha 140; `AnalystCommissionPage.jsx`
**Situação:** Comportamento funcional, UX fraca

**Descrição:**
Quando não há regra configurada para o mês atual, `_rule_do_mes` herda a mais recente anterior e retorna `"herdada": True`. O backend envia esse campo. Um gestor pode visualizar percentuais e metas de um mês sem perceber que são herdados de outro, e um esquecimento de atualizar a configuração passa despercebido.

**Proposta:** Exibir um aviso discreto ("Configuração herdada de MM/AAAA") em células com `herdada: true`, para que o admin perceba antes de salvar.

---

## Pontos Sem Achado (Confirmados Corretos)

| Área | O que foi verificado | Resultado |
|---|---|---|
| Janela fim de semana | Sábado → janela até terça; domingo → até terça; útil → vencimento + 1 dia; implementado em SQL (`effective_due_date_sql`) e Python (`effective_due_date`) | Correto |
| `original_due_date` UPSERT | `COALESCE(asaas_payments_sync.original_due_date, EXCLUDED.original_due_date)` — valor gravado na 1ª sync nunca é sobrescrito | Correto |
| Margem de 95% | `meta_atingida(meta, recebido, margem_pct)` usa `recebido + 1e-9 >= meta * (1 - margem_pct / 100)` — funciona para 95%, 100%, exatamente na fronteira | Correto |
| Margem configurável sem deploy | `_margem_meta(db)` lê `system_settings.analistas_margem_meta_pct` em cada request | Correto |
| Isolamento analista | `is_analyst` check força `alvo_id = user.id` para não-admin; analista nunca vê dados de outro analista | Correto |
| SQL Injection em `effective_due_date_sql` | Recebe apenas strings literais do código (ex: `"e.gdate"`) — nunca input do usuário | Sem risco |
| SQL Injection em `_janela_especial_sql` | Interpola datas Python (`ini.isoformat()`) e inteiros (`dia`) — sem risco de injeção | Sem risco |
| `liberar_ciclo` antes de `planejar` | `billing.py:509` chama `liberar_ciclo` antes de processar o motor; evita duplicidade em reprocessamento serial | Correto |
| Bloqueio reprocessar ciclo posterior | `liberar_ciclo` levanta `ValueError` se parcelas nascidas neste ciclo já foram cobradas num ciclo posterior | Correto |
| Freeze: advisory lock | `pg_try_advisory_lock` impede dois workers do Uvicorn de fechar o mesmo mês simultaneamente | Correto |
| Extrato de exportação XLSX | `_boletos_detalhados` é reutilizado no `/export`, garantindo consistência entre tela e planilha de conferência | Correto |
| Permissão de escrita (config/salary/window) | `_so_admin(user)` em todos os PUT/POST de configuração — apenas admin edita | Correto |
| AuditLog | `db.add(AuditLog(...))` em todas as operações de escrita de config, salário, janela e fechamento manual | Correto |
| Permissões granulares de vendedores | Router `comissionamento.py` protege todas as rotas com `dependencies=[Depends(require_permission("can_view_comissao"))]`; cada chave de estado tem verificação adicional por painel (`_areas_da_chave`) | Correto |
| Convites de parceiro: token seguro | `secrets.token_urlsafe(12)` — criptograficamente seguro | Correto |
| Recebido/faturado corretos | Campos `recebido` e `faturado` no freeze são calculados corretamente e refletem a adimplência financeira real | Correto |
| Antecipação de parcelas por saída do Clube | Motivo "Sem Clube Smart" na aba Atenção — parcelas já criadas continuam; novos parcelamentos não são criados | Correto |

---

## Priorização das Melhorias

| # | Achado | Severidade | Esforço | Prioridade |
|---|---|---|---|---|
| 01 | Freeze: boletos ≠ pagos | Média | Baixo | Alta |
| 02 | `billing_installments` sem UniqueConstraint | Média | Médio (migration) | Alta |
| 03 | `original_due_date` MONTHS_BACK=2 | Média | Baixo (backfill SQL) | Alta |
| 07 | Freeze parcialmente incompleto | Baixa | Baixo | Média |
| 06 | `can_view_comissao` vs `is_analyst` | Baixa | Muito Baixo (comentário) | Média |
| 09 | Antecipações sem alerta | Baixa | Médio | Baixa |
| 04 | Feriados na janela | Baixa | Alto | Baixa |
| 05 | Vendedores: sem cálculo no backend | Baixa | Alto (novo módulo) | Baixa |
| 08 | `staleTime: 0` | Baixa | Muito Baixo | Muito Baixa |
| 10 | Config herdada sem aviso | Muito Baixa | Muito Baixo | Muito Baixa |

---

## Conclusão

O comissionamento dos analistas é o componente mais maduro do módulo: a lógica de agrupamento por vencimento original, a janela de fim de semana, o fechamento automático no dia 28 e o isolamento entre analistas estão corretos. Os três achados de severidade média são técnicos e reparáveis sem mudança de regra de negócio (fix de contagem no freeze, constraint no banco, backfill de datas).

O comissionamento de vendedores está em estado de protótipo consciente — o risco é de acúmulo de dados de estado sem governança, não de bug ativo. As permissões granulares por painel estão corretamente implementadas no backend.

Nenhum achado compromete a integridade dos valores pagos aos analistas no estado atual. As adimplências e os valores calculados (`recebido`, `faturado`, `valor`) estão corretos. O maior risco imediato é a ausência de UniqueConstraint em `billing_installments`, que depende de proteção em nível de código para evitar duplicidade de parcelas do Clube Smart.

---

*Auditoria executada por Claude Sonnet 4.6 em 31/12/2026. Nenhum arquivo foi modificado.*
