# Módulo Faturamento

> Motor completo de cálculo de faturas mensais para ~3.000 clientes, ~692k linhas de SIM card.
> Status: ✅ Completo e em produção (v1.2, junho/2026)

---

## 1. Visão Geral

O faturamento substitui uma planilha Excel de 669k+ linhas. Processa 7 arquivos de entrada, aplica todas as regras de negócio e gera ciclos que passam pelo fluxo `RASCUNHO → REVISAO → APROVADO → FECHADO`.

**Arquivos principais:**
- `backend/app/services/billing_engine.py` — motor de cálculo
- `backend/app/routers/billing.py` — endpoints REST
- `backend/app/services/excel_generator.py` — exportação Excel
- `backend/app/services/pdf_generator.py` — PDF por cliente (ReportLab)
- `frontend/src/pages/billing/` — interface

---

## 2. Motor de Cálculo (`billing_engine.py`)

### 7 Arquivos de Entrada

| # | Arquivo | Conteúdo |
|---|---|---|
| 1 | Base crua | Inventário de SIM cards com status |
| 2 | Cancelamentos | Linhas canceladas no período |
| 3 | Fretes | Remessas de hardware com categoria |
| 4 | Vencimentos | Data de vencimento por cliente |
| 5 | Atenção | Clientes com regras especiais |
| 6 | SMS | Consumo de SMS |
| 7 | Mensageria | Consumo de mensageria |

### Regras de Status

| Status | Dias faturados |
|---|---|
| Qualquer `Aguardando...` | Mês cheio (trata como Ativo) |
| Ativo | Total do mês |
| Pré-ativo | 0 (não fatura) |
| Suspenso (antes do mês) | 0 |
| Suspenso (durante o mês) | DAY(data_início_bloqueio) |
| Cancelamento (regra geral) | Total do mês |
| Cancelamento (lista atenção) | DAY(data_cancelamento) |
| Ativação (lista atenção) | total_dias - DAY(data_ativacao) + 1 |

### Fórmulas de Cálculo

```
Mensalidade reajustada = Mensalidade × (1 + reajuste%)
Mensalidade cobrada    = ROUNDUP(mens_reaj / dias_no_mês × dias, 2)
Excedente              = (Crédito_Simcard_KB / 1024) × Preço_MB_Excedente
TOTAL linha            = Mensalidade + Ativação + Excedente + Multa + SMS
```

**Exceção de arredondamento:** CNPJs em `cnpj_sem_arredondamento` (ou motivo `sem_arredondamento` na aba Atenção) usam `round(2)` em vez de `ROUNDUP` — ex.: 10 × 1,0333 = 10,33 em vez de 10,34.

### CNPJs e Prefixos Excluídos
- `CNPJ_EXCLUIDOS = {"22222222222", "24152616000146"}` — excluídos de todo faturamento
- Nomes começando com `ANUIDADE` também são excluídos
- Configurável em `system_settings.cnpj_excluidos` e `prefixos_excluidos`

### Janela do Ciclo (desde 18/11/2026)
- Ciclo tem `data_inicio` e `data_fim` (padrão = 1º ao último dia do mês)
- Ativações entre dia 20 e fim do mês são verificadas contra a janela real (não só o mês-calendário)
- Suspenso/cancelamento proporcional e denominador de dias continuam no mês-calendário

---

## 3. Fluxo do Ciclo

```
RASCUNHO → REVISAO → APROVADO → FECHADO
```

- **RASCUNHO/ERRO**: pode ser deletado ou reprocessado
- **Ao aprovar**: banner verde com links para Remessa Asaas (CSV) e Excel
- Reprocessar apaga ajustes automáticos antigos do ciclo (evita duplicar descontos da aba Atenção)

---

## 4. Aba Atenção (`client_attention`)

Regras especiais por cliente. Um cliente pode ter vários motivos (1 linha por motivo).

| Motivo | Efeito |
|---|---|
| `ativacao` | Proporcional da ativação (sim/não) |
| `cancelamento` | Proporcional do cancelamento (sim/não) |
| `desconto` | Desconto percentual ou valor fixo |
| `sem_arredondamento` | Usa round(2) em vez de ROUNDUP para o reajuste |

**API:** `POST /attention/lote` (grava vários motivos de uma vez; `substituir=true` remove os que foram desmarcados)

---

## 5. Clube Smart

### Desconto de Frete
- Planilha de frete precisa da coluna **Categoria** (simcard / sim card / software → 20% de desconto, limitado a R$ 100 por frete)
- Hardware/vazio = sem desconto
- Desconto em linha própria (status "Desconto Frete Clube Smart", valor negativo)
- **Para sair do Clube:** motivo `sem_clube_smart` na aba Atenção

### Parcelamento (Excedente e Multa)
- Automático em 3x quando total >= R$ 10
- Parcela 1 no ciclo atual; parcelas 2 e 3 nos ciclos seguintes
- Tabela: `billing_installments`
- Linhas de origem mostram o valor mas **não entram no Total** (quem cobra é a linha de parcela)
- Cancelamento total (cliente sem nenhuma linha ativa): não parcela, cobra tudo de uma vez

### Linha "Clube Smart"
- Uma linha por cliente com linha viva
- Status "Clube Smart", valor na coluna Mensalidade
- R$ 0,00 até jan/2027; **R$ 9,90 a partir do ciclo de fevereiro/2027** (fatura de fevereiro, boleto vence em março)
- Config em `system_settings`: `clube_primeira_cobranca`, `clube_valor`, `clube_frete_pct`, `clube_frete_limite`, `clube_parcelas`, `clube_parcela_minimo`

---

## 6. Aba Importação do Ciclo

### Fluxo
1. Upload do modelo Asaas (`Importacao_Cobrancas_ASAAS_v4_ID+CPF-CNPJ.xlsx`)
2. `POST /billing/cycles/{id}/import/validate` — valida linha a linha
3. Usuário marca/desmarca linhas
4. **Remessa Asaas** (`POST /billing/cycles/{id}/import/remessa`) — devolve a planilha sem linhas desmarcadas

### Validações
| Tipo | Condição |
|---|---|
| **Erro** (travado) | Sem identificador, cliente fora do ciclo, vencimento ausente/passado, valor zero, cliente repetido |
| **Atenção** (desmarcado) | Valor diferente do ciclo (>R$0,01), já tem boleto Itaú no mês, já existe no Asaas no mês, cliente não cadastrado no Asaas |

### Criação de Cobranças no Asaas
- **Padrão:** sandbox (`asaas_sandbox_api_key`, URL `https://api-sandbox.asaas.com/v3`)
- **Produção:** requer admin + ciclo APROVADO/FECHADO + digitar confirmação
- Idempotência: `externalReference = "<id_smart>|<AAAA-MM>"` — repetir planilha não duplica
- Execução em background com progresso (`asaas_remessa_jobs` / `asaas_remessa_itens`)
- ~4 cobranças/s, retry automático em 429, uma execução por ciclo

---

## 7. Comissionamento dos Analistas (aba no Faturamento)

### Vencimentos e Janela
- Vencimentos: 10 / 15 / 20 / 25
- Janela de "Recebido no dia": vencimento + 1 dia depois do primeiro dia útil
- Sábado/domingo não são dia útil (pago no fim de semana conta, mas segunda não entra)
- Vencimento original do Asaas: `asaas_payments_sync.original_due_date` (via `COALESCE`)

### Meta e Comissão
- Tabela: `analyst_commission_config` (mês + dia → percentual e meta R$)
- Mês sem config herda o anterior
- Meta atingida a partir de **95%** (margem configurável em `system_settings.analistas_margem_meta_pct`, padrão 5)
- Meta 0 = não definida, não libera comissão
- Valor = percentual × recebido (só se meta atingida)
- Salário base em bloco separado

### Cache
- `staleTime: 0` + `refetchOnMount: 'always'` na query `['analyst-commission', …]`
- Upload do Itaú invalida também `analyst-commission`

---

## 8. Endpoints Principais

| Método | Path | Descrição |
|---|---|---|
| POST | `/billing/cycles/process` | Processa ciclo (upload 7 arquivos) |
| GET | `/billing/cycles` | Lista ciclos |
| GET | `/billing/cycles/{id}` | Detalhe do ciclo |
| POST | `/billing/cycles/{id}/approve` | Aprova ciclo |
| DELETE | `/billing/cycles/{id}` | Deleta ciclo (RASCUNHO ou REVISAO) |
| GET | `/billing/cycles/{id}/clients` | Lista clientes paginada |
| GET | `/billing/cycles/{id}/clients/{id_smart}/summary` | Totais do cliente |
| GET | `/billing/cycles/{id}/clients/{id_smart}/lines` | Linhas paginadas (200/página) |
| GET | `/billing/cycles/{id}/breakdown` | Resumo por status (SQL agregado) |
| GET | `/billing/cycles/{id}/export/remessa` | CSV remessa Asaas |
| GET | `/billing/cycles/{id}/export/excel` | Excel (.xlsx) |
| POST | `/billing/cycles/{id}/import/validate` | Valida planilha de importação |
| POST | `/billing/cycles/{id}/import/remessa` | Gera remessa filtrada |
| GET | `/attention` | Lista regras de atenção |
| POST | `/attention/lote` | Cria/atualiza regras em lote |

---

## 9. Tabelas do Banco

| Tabela | Descrição |
|---|---|
| `billing_cycles` | Um ciclo por mês/ano; campos `data_inicio`, `data_fim`, status |
| `billing_lines` | Uma linha por SIM card por ciclo (~692k); índices em `cycle_id+id_smart` e `cycle_id+status` |
| `billing_client_summaries` | Totais por cliente: mensalidade, ativação, excedente, multa, SMS, frete, mensageria, qtd_linhas |
| `billing_adjustments` | Ajustes manuais com trilha de aprovação |
| `billing_installments` | Parcelas Clube Smart (1 linha por parcela) |
| `client_attention` | Única por `id_smart + motivo` |

---

## 10. Exportações

| Tipo | Endpoint | Detalhe |
|---|---|---|
| Remessa CSV | `GET /billing/cycles/{id}/export/remessa` | id_smart, CNPJ, valor, vencimento |
| Excel | `GET /billing/cycles/{id}/export/excel` | 2 abas: Boletos por cliente + Resumo por Status; usa `summaries` (evita timeout) |
| PDF por cliente | `GET /billing/cycles/{id}/clients/{id_smart}/pdf` | ReportLab; layout com tabela SIMCARDs Ativos por operadora; linhas Clube Smart em verde |

---

## 11. Frontend

```
pages/billing/
├── BillingPage.jsx          # Lista de ciclos
├── BillingCyclePage.jsx     # Detalhe: clientes + breakdown + abas
│   ├── Aba Ajustes          # Ajustes manuais
│   ├── Aba Importação       # Upload + validação + remessa Asaas
│   ├── Aba Atenção          # Regras especiais por cliente
│   └── Aba Comissionamento  # Comissão dos analistas por vencimento
└── ClientDetailPage.jsx     # Totais + linhas paginadas + PDF
```

---

## 12. Regras de Ouro

- **Nunca ORM em `billing_lines`** — sempre `db.execute(text("SELECT ... GROUP BY ..."))`
- **`billing_client_summaries`** é a fonte de verdade para totais por cliente
- **Paginação obrigatória**: 200 linhas/página em qualquer endpoint de linhas individuais
- Reprocessar ciclo RASCUNHO/ERRO **apaga** ajustes automáticos antigos (evita duplicar)
- Excluir ciclo com parcelas cobradas em ciclo posterior é **bloqueado** (erro explícito)
