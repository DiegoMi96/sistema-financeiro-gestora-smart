# Faturamento — Documentação Técnica

## Visão geral

O módulo de Faturamento calcula automaticamente o que cobrar de cada cliente por mês, com base em ~692 mil linhas de SIM cards. Substitui o processo manual em Excel. Processa 7 arquivos de entrada, aplica todas as regras de negócio (proporcional, reajuste, excedente, multa, Clube Smart), gera o resumo por cliente e exporta a remessa para o Asaas.

**Arquivos principais:**
- `backend/app/services/billing_engine.py` — motor de cálculo
- `backend/app/routers/billing.py` — endpoints da API
- `backend/app/services/excel_generator.py` — exportação Excel
- `backend/app/services/pdf_generator.py` — exportação PDF (ReportLab)
- `backend/app/services/clube.py` — regras do Clube Smart
- `frontend/src/pages/billing/` — telas

## Tabelas do banco

| Tabela | Descrição |
|---|---|
| `billing_cycles` | Um ciclo por mês/ano. Campos: id, year, month, status, data_inicio, data_fim, created_at |
| `billing_lines` | Uma linha por SIM card por ciclo (~692 mil). Índices compostos: `ix_bl_cycle_smart(cycle_id, id_smart)` e `ix_bl_cycle_status(cycle_id, status)` |
| `billing_client_summaries` | Totais pré-calculados por cliente: mensalidade, ativação, excedente, multa, SMS, frete, mensageria, qtd_linhas_ativas, qtd_cancelamentos, qtd_suspensoes, due_date |
| `billing_adjustments` | Ajustes manuais com trilha de aprovação (criador, aprovador, justificativa) |
| `billing_installments` | Parcelas do Clube Smart (excedente/multa parcelados em 3x) |
| `client_attention` | Regras especiais por cliente (motivos: ativacao, cancelamento, desconto, sem_arredondamento, sem_clube_smart) |
| `client_profiles` | Cadastro de clientes (CNPJ, e-mail, telefone, banco) |

## Arquivos de entrada (7)

O ciclo processa os 7 arquivos enviados pelo usuário:
1. **Base crua** — inventário completo de SIM cards com status
2. **Cancelamentos** — lista de cancelamentos do mês
3. **Fretes** — planilha de fretes (colunas: REMETENTE, DESCRIÇÃO, DESTINATARIO, CNPJ, ID_CNPJCPF, PEDIDO, VALOR TOTAL, Categoria)
4. **Vencimentos** — dia de vencimento por cliente
5. **Atenção** — clientes com regras especiais (proporcional, desconto)
6. **SMS** — consumo de SMS
7. **Mensageria** — consumo de mensageria (R$9,90/entrada)

## Regras de status

| Status | Dias cobrados |
|---|---|
| Qualquer `Aguardando...` | Trata como Ativo (mês cheio) |
| Ativo | Todos os dias do mês |
| Pré-ativo | 0 dias (não fatura) |
| Suspenso (antes do mês) | 0 dias |
| Suspenso (durante o mês) | DAY(data_início_bloqueio) — usa data_bloqueio_rede como fallback |
| Cancelamento (regra geral) | Todos os dias do mês |
| Cancelamento (lista Atenção) | DAY(data_cancelamento) |
| Ativação (lista Atenção) | total_dias - DAY(data_ativacao) + 1 |

**Exceções de exclusão:**
- `CNPJ_EXCLUIDOS = {"22222222222", "24152616000146"}` — excluídos de todo faturamento
- Nomes começando com "ANUIDADE" também são excluídos

## Fórmulas de cálculo

```
Mensalidade reajustada = Mensalidade × (1 + reajuste%)
Mensalidade cobrada    = ROUNDUP(mens_reaj / dias_no_mês × dias, 2)
                         (clientes em client_attention com sem_arredondamento usam round(2))
Excedente              = (Crédito_Simcard_KB / 1024) × Preço_MB_Excedente
TOTAL linha            = Mensalidade + Ativação + Excedente + Multa + SMS
```

**Janela de ativação (desde 18/11/2026):** Usa a janela real do ciclo (`data_inicio`/`data_fim`) quando preenchida, em vez do mês-calendário puro. Corrige ativações entre dia 20 e fim do mês que caíam fora dos dois ciclos vizinhos no ciclo rolante (20→19). Ciclos antigos (campos vazios) continuam usando o comportamento original.

## Fluxo do ciclo

```
RASCUNHO → REVISAO → APROVADO → FECHADO
```

- **RASCUNHO/REVISAO**: pode ser deletado ou reprocessado
- **APROVADO**: banner verde com links para Remessa Asaas e Excel. Habilita aba Importação
- **FECHADO**: somente leitura

Reprocessar ciclo RASCUNHO/ERRO apaga os ajustes automáticos do ciclo (descontos da aba Atenção e Clube Smart). Bloqueia se parcelas do Clube Smart desses planos já foram cobradas em ciclo posterior.

## Clube Smart

Regras de negócio do Clube Smart (`backend/app/services/clube.py`):

**Desconto de frete:**
- Categorias `simcard` / `sim card` / `software` recebem 20% de desconto, limitado a R$100 por frete
- Aparece como linha separada (status "Desconto Frete Clube Smart", valor negativo)
- `hardware` ou categoria vazia = sem desconto

**Parcelamento (excedente e multa):**
- Automático em 3x quando total >= R$10
- Parcela 1 no ciclo atual, 2 e 3 nos ciclos seguintes (`billing_installments`)
- Formato do nome no remessa: `Parcela 1/3 – MB total 12.340 – Consumo set/26 – Total R$ 90,00`
- Cancelamento total do cliente = cobra saldo pendente inteiro (parcelas antecipadas)
- Motivo "Sem Clube Smart" na aba Atenção = sem desconto, sem novos parcelamentos

**Linha Clube Smart:**
- Uma linha por cliente com linha viva (status "Clube Smart")
- R$0,00 até jan/2027; R$9,90 a partir do ciclo de fevereiro/2027
- Config em `system_settings`: `clube_primeira_cobranca`, `clube_valor`, `clube_frete_pct`, `clube_frete_limite`, `clube_parcelas`, `clube_parcela_minimo`

## Exportações

### Remessa Asaas
`GET /billing/cycles/{id}/export/remessa`
CSV com id_smart, CNPJ, valor, vencimento. Exclui clientes marcados como banco Itaú.

### Excel
`GET /billing/cycles/{id}/export/excel`
Arquivo .xlsx com 2 abas: Boletos por cliente + Resumo por Status.
- Gerado por `services/excel_generator.py` via summaries (não as 692k linhas, evita timeout)
- Colunas Data início/Data término (AH e AI) mostram o período do ciclo
- Coluna V: em linhas Suspenso, mostra data_início_suspensão ou data_bloqueio_rede como fallback

### PDF por cliente
`GET /billing/cycles/{id}/clients/{id_smart}/pdf`
- Implementado em `services/pdf_generator.py` com ReportLab
- Layout: tabela SIMCARDs Ativos (só operadoras com linha ativa/ativação > 0), Outros Serviços com coluna Categoria (Padrão | Clube Smart)
- Linhas Clube Smart em verde claro, item = texto do "Nome do pedido" sem o "– Total R$ ..."
- Desconto de frete: uma linha só (soma de fretes, sem nº do pedido no PDF)

## Endpoints da API

| Método | Rota | Permissão | Descrição |
|---|---|---|---|
| POST | `/billing/cycles/process` | can_upload_files | Processa ciclo (upload 7 arquivos) |
| GET | `/billing/cycles` | can_view_fat_ciclos | Lista ciclos paginada |
| GET | `/billing/cycles/{id}` | can_view_fat_ciclo_detalhe | Detalhe do ciclo |
| POST | `/billing/cycles/{id}/approve` | can_approve_billing | Aprova ciclo |
| DELETE | `/billing/cycles/{id}` | can_approve_billing | Deleta ciclo (RASCUNHO ou REVISAO) |
| GET | `/billing/cycles/{id}/clients` | can_view_fat_ciclo_detalhe | Lista clientes paginada (busca por id_smart) |
| GET | `/billing/cycles/{id}/clients/{id_smart}/summary` | can_view_fat_cliente_detalhe | Totais do cliente (rápido) |
| GET | `/billing/cycles/{id}/clients/{id_smart}/lines` | can_view_fat_cliente_detalhe | Linhas paginadas 200/página |
| GET | `/billing/cycles/{id}/breakdown` | can_view_fat_ciclo_detalhe | Resumo por status (SQL agregado) |
| GET | `/billing/cycles/{id}/export/remessa` | can_export_excel | CSV remessa Asaas |
| GET | `/billing/cycles/{id}/export/excel` | can_export_excel | Excel (.xlsx) |
| GET | `/billing/cycles/{id}/clients/{id_smart}/pdf` | can_export_pdf | PDF por cliente |
| POST | `/billing/cycles/{id}/import/validate` | can_approve_billing | Valida planilha de importação Asaas |
| POST | `/billing/cycles/{id}/import/remessa` | can_approve_billing | Gera remessa filtrada |

### Endpoints do Analyst (dashboard operacional)

| Método | Rota | Descrição |
|---|---|---|
| GET | `/analyst/weekly-agenda` | Agenda da semana + projeção diária de vencimentos |
| GET | `/analyst/alerts` | Alertas prioritários (vencidos críticos, ajustes pendentes) |
| POST | `/analyst/payments` | Registrar pagamento manual (PIX, boleto, depósito, negociação) |
| PUT | `/analyst/due-date` | Alterar vencimento de boleto |
| GET | `/analyst/payments/{cycle}/{id_smart}` | Histórico de pagamentos do cliente |

## Aba Importação (substitui Remessa Asaas)

Localização: ao lado de Ajustes na tela do ciclo. Permissão: `can_approve_billing`.

**Fluxo:**
1. Upload da planilha no modelo de importação do Asaas (`Importacao_Cobrancas_ASAAS_v4_ID+CPF-CNPJ.xlsx`)
2. `POST /billing/cycles/{id}/import/validate` — valida linha a linha
3. Usuário marca/desmarca linhas
4. Botão "Remessa Asaas" (`POST /billing/cycles/{id}/import/remessa`) — devolve a mesma planilha sem as linhas desmarcadas

**Validações (Erro — checkbox travado):** sem identificador, cliente fora do ciclo, vencimento ausente/passado, valor ausente/zero, cliente repetido.

**Avisos (nasce desmarcado):** valor diferente do ciclo (>R$0,01), já tem boleto do Itaú no mês, já existe cobrança no Asaas no mês, cliente não cadastrado no Asaas.

### Criação de cobranças no Asaas (Etapa 2)

Modal com três ações: Gerar planilha, Simular, Criar cobranças no Asaas.

- **Ambiente:** padrão sandbox (`asaas_sandbox_api_key` em Configurações). Produção exige `asaas_criar_modo = producao` + usuário admin + ciclo APROVADO/FECHADO + digitar confirmação.
- **Idempotência:** `externalReference = "<id_smart>|<AAAA-MM>"` — repetir a planilha não duplica.
- **Tabelas de execução:** `asaas_remessa_jobs` / `asaas_remessa_itens`
- **Payload Asaas:** `customer`, `billingType=BOLETO`, `value`, `dueDate`, `description` (≤500), `externalReference`, `interest.value`, `fine.value + fine.type`

## Aba Atenção

Tabela `client_attention` (model `ClientAttention`, única por id_smart+motivo).
- CRUD em `routers/attention.py` (`/attention`)
- Tela: `pages/billing/AttentionPage.jsx`
- Permissão: `can_edit_billing`

**Motivos disponíveis:**
| Motivo | Efeito |
|---|---|
| `ativacao` | Proporcional por data de ativação |
| `cancelamento` | Proporcional por data de cancelamento |
| `desconto` | Desconto percentual ou valor fixo (cria BillingAdjustment automático) |
| `sem_arredondamento` | Usa `round(2)` em vez de `ROUNDUP` na mensalidade reajustada |
| `sem_clube_smart` | Sem desconto de frete, sem novos parcelamentos, sem linha do Clube |

Importação via botão "Importar planilha" na aba. Um cliente pode ter vários motivos (1 linha por motivo); edição com `substituir=true` remove a regra anterior.

## Ajustes manuais

Tabela `billing_adjustments`.
- Campos: cycle_id, id_smart, type (desconto/acréscimo), valor, justificativa, criado_por, aprovado_por
- Ajustes da aba Atenção são criados pelo sistema ("Sistema (aba Atenção)") com o motivo na justificativa
- Reprocessar ciclo apaga ajustes automáticos do ciclo atual

## Período do ciclo (ciclo rolante 20→19)

Campos `billing_cycles.data_inicio` / `data_fim` (nulos = mês-calendário). No modal "Novo faturamento" há campos Data início e Data término com padrão 1º ao último dia do mês. As datas aparecem no cabeçalho do ciclo e nas colunas AH/AI do Excel.

## Integração Asaas

Hoje: apenas leitura (`services/asaas_client.py`).
- `GET /asaas/boletos` — lista boletos de um cliente
- `GET /asaas/status` — status de pagamento
- Chave: `ASAAS_API_KEY` em `.env` / `system_settings`
- Sincronização: `asaas_payments_sync` (mês atual + anterior, `MONTHS_BACK=2`)
- Campo `original_due_date` gravado em `asaas_payments_sync.original_due_date` para o Comissionamento

## Frontend

Telas em `frontend/src/pages/billing/`:

| Arquivo | Tela |
|---|---|
| `BillingPage.jsx` | Lista de ciclos com status e ações |
| `BillingCyclePage.jsx` | Detalhe do ciclo: abas Clientes, Breakdown, Ajustes, Atenção, Importação |
| `ClientDetailPage.jsx` | Detalhe do cliente (totais + linhas paginadas 200/página) |
| `AttentionPage.jsx` | Aba Atenção: CRUD de regras especiais |
| `AnalystCommissionPage.jsx` | Comissionamento dos analistas (vencimentos 10/15/20/25) |

Dashboard (`pages/dashboard/`):
- `AdminDashboard.jsx` — 4 KPIs, gráfico de barras histórico, gráfico de linhas por status, pie de boletos Asaas
- `AnalystDashboard.jsx` — alertas, agenda semanal, registrar pagamento manual, lista de vencidos com filtros (banco, período, valor mínimo, exportar CSV)
