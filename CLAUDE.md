# Gestora Smart — Contexto do Projeto

## O que é este sistema

Sistema financeiro web da Gestora Smart, empresa B2B de conectividade que vende SIM cards e soluções M2M/IoT (rastreamento veicular, terminais POS, etc.) com operadoras Vivo, Tim e Claro.

O sistema substitui um processo 100% manual em Excel com 669k+ linhas e ~3.000 boletos mensais.

**Responsável:** Miranda — Controller Financeiro

---

## Arquitetura

```
backend/   → FastAPI (Python 3.12) + PostgreSQL 16
frontend/  → React 18 + Vite + Tailwind CSS
docker-compose.yml → orquestra tudo
```

### Rodar com Docker (padrão)

```bash
docker compose up -d --build
# Frontend: http://localhost:3000
# Backend:  http://localhost:8000
# API docs: http://localhost:8000/docs
```

### Rodar localmente (sem Docker)

```bash
# Backend
cd backend && pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000

# Frontend (outro terminal)
cd frontend && npm install && npm run dev
```

### Credenciais padrão (desenvolvimento)

```
URL:   http://localhost:3000
Admin: admin@gestorasmart.com.br / Gestora@2024
```

---

## Estado atual do sistema — v1.2 (Junho/2026)

### Módulo 1 — Faturamento ✅ COMPLETO

Tudo abaixo está construído, testado e funcionando com dados reais (Ciclo 13 = Maio/2026, ~692k linhas, 2.547 clientes).

#### Motor de cálculo (`billing_engine.py`)
- Recebe 7 arquivos de entrada: base crua, cancelamentos, fretes, vencimentos, atenção, SMS, mensageria
- Aplica todas as regras de negócio (dias proporcionais, reajuste, excedente, multa, ativação)
- Gera 4 DataFrames: inventário principal, cancelamentos, fretes, mensageria (R$9,90/entrada)
- Processamento em batch de 5.000 linhas
- `CNPJ_EXCLUIDOS = {"22222222222", "24152616000146"}` — excluídos de todo faturamento
- Nomes começando com "ANUIDADE" também são excluídos

#### Regras de status
| Status | Regra |
|---|---|
| Qualquer `Aguardando...` | → trata como **Ativo** (mês cheio) |
| Ativo | dias = total do mês |
| Pré-ativo | dias = 0 (não fatura) |
| Suspenso (antes do mês) | dias = 0 |
| Suspenso (durante o mês) | dias = DAY(data_início_bloqueio) |
| Cancelamento (regra geral) | dias = total do mês |
| Cancelamento (lista atenção) | dias = DAY(data_cancelamento) |
| Ativação (lista atenção) | dias = total_dias - DAY(data_ativacao) + 1 |

#### Fórmulas
```
Mensalidade reajustada = Mensalidade × (1 + reajuste%)
Mensalidade cobrada    = ROUNDUP(mens_reaj / dias_no_mês × dias, 2)
Excedente              = (Crédito_Simcard_KB / 1024) × Preço_MB_Excedente
TOTAL linha            = Mensalidade + Ativação + Excedente + Multa + SMS
```

#### Fluxo do ciclo
`RASCUNHO` → `REVISAO` → `APROVADO` → `FECHADO`

Ao aprovar: banner verde com links para Remessa Asaas (CSV) e Excel.

#### Exportações
- **Remessa Asaas** (`GET /billing/cycles/{id}/export/remessa`): CSV com id_smart, CNPJ, valor, vencimento
- **Excel** (`GET /billing/cycles/{id}/export/excel`): 2 abas — Boletos por cliente + Resumo por Status
  - Gerado em `services/excel_generator.py` — usa summaries (não as 692k linhas, evita timeout)
- **PDF por cliente**: stub criado em `services/pdf_generator.py` — **ainda não implementado**

#### Banco de dados — tabelas do faturamento
- `billing_cycles` — um ciclo por mês/ano
- `billing_lines` — uma linha por SIM card por ciclo (~692k linhas)
  - Índices compostos: `ix_bl_cycle_smart(cycle_id, id_smart)` e `ix_bl_cycle_status(cycle_id, status)`
- `billing_client_summaries` — totais por cliente: mensalidade, ativação, excedente, multa, SMS, frete, mensageria, qtd_linhas_ativas, qtd_cancelamentos, qtd_suspensoes
- `billing_adjustments` — ajustes manuais com trilha de aprovação
  - **BUG CONHECIDO:** `NotNullViolation` no campo `client_id` ao criar ajuste — ainda não corrigido

#### Endpoints principais (`billing.py`)
```
POST /billing/cycles/process          → processa ciclo (upload 7 arquivos)
GET  /billing/cycles                  → lista ciclos
GET  /billing/cycles/{id}             → detalhe do ciclo
POST /billing/cycles/{id}/approve     → aprova ciclo
DELETE /billing/cycles/{id}           → deleta ciclo (RASCUNHO ou REVISAO)
GET  /billing/cycles/{id}/clients     → lista clientes paginada (busca por id_smart)
GET  /billing/cycles/{id}/clients/{id_smart}/summary  → totais do cliente (rápido)
GET  /billing/cycles/{id}/clients/{id_smart}/lines    → linhas paginadas 200/página
GET  /billing/cycles/{id}/breakdown   → resumo por status (SQL agregado)
GET  /billing/cycles/{id}/export/remessa → CSV remessa
GET  /billing/cycles/{id}/export/excel   → Excel (.xlsx)
```

---

### Dashboard ✅ COMPLETO — dois modos por perfil

`DashboardPage.jsx` roteia automaticamente:
- **Admin/Gestor** → `AdminDashboard.jsx` (gerencial)
- **Contas a Receber/Suporte** → `AnalystDashboard.jsx` (operacional)

#### AdminDashboard
- 4 KPI cards: faturamento, boletos, ciclos pendentes, ajustes pendentes
- Gráfico de barras histórico de faturamento
- **Gráfico de linhas: evolução por status** (Ativo/Pré-ativo/Suspenso/Cancelamento/Frete/Mensageria) com toggle Qtd ↔ Valor R$
- Mini cards com totais do último mês por status
- Status dos boletos Asaas (pie chart)

#### AnalystDashboard
- Alertas prioritários (vencidos críticos, vencendo hoje, ajustes pendentes)
- Agenda semanal: boletos vencendo nos próximos 7 dias + projeção diária
- **Registrar pagamento manual** (PIX, boleto, depósito, negociação)
- **Atualizar vencimento** de boleto pelo dashboard

#### Novos endpoints
```
GET  /dashboard/summary               → KPIs + histórico + status boletos
GET  /dashboard/status-evolution      → evolução por status mês a mês
GET  /dashboard/cycles/{id}/breakdown → breakdown agregado por ciclo
GET  /analyst/weekly-agenda           → agenda da semana + projeção diária
GET  /analyst/alerts                  → alertas prioritários
POST /analyst/payments                → registrar pagamento manual
PUT  /analyst/due-date                → alterar vencimento
GET  /analyst/payments/{cycle}/{id_smart} → histórico de pagamentos
```

#### Novos modelos
- `payment_records` — pagamentos manuais fora do Asaas
- `ai_analyses` — (tabela antiga do Diagnóstico IA, REMOVIDO em 07/10/2026; os dados ficam guardados, nenhum código usa)

---

### Módulo 2 — Contestação 🚧 NÃO INICIADO
- Comparação linha a linha: o que foi cobrado do cliente vs. o que a operadora cobrou da Smart
- Vai consumir `billing_lines` do faturamento

### Módulo 3 — Comissionamento 🚧 NÃO INICIADO
- Calculado por vendedor, por linha individual
- Vinculação cliente-vendedor via `ss_ID` (tabela `cliente_vendedor` a criar)
- Banco já tem todos os dados necessários

---

## O que está pendente (por ordem de prioridade)

### 🔴 Alta prioridade
1. **Bug: ajuste manual** — `NotNullViolation` no campo `client_id` da tabela `billing_adjustments` ao criar ajuste via tela. Campo `client_id` nunca é populado durante o faturamento (identidade é por `id_smart`). Solução: tornar `client_id` nullable no model ou remover FK.
2. **PDF por cliente** — `services/pdf_generator.py` implementado com ReportLab (v1.2). Endpoint `GET /billing/cycles/{id}/clients/{id_smart}/pdf` precisa ser criado no `billing.py`.
3. ~~Diagnóstico IA~~ — **removido em 07/10/2026** (pedido do Diego: deixava o sistema mais pesado, sem ganho na operação). Tela, rota, menu, endpoints `/ai/*` e o campo da chave em Configurações saíram; as tabelas `ai_analyses`/`operational_diagnoses` e a permissão `can_view_fat_diagnostico_ia` ficam dormentes no banco.

### 🟡 Média prioridade
3. **Validar discrepância Ciclo 11** — diferença residual de ~R$27k entre sistema e Excel manual da Miranda. Investigação parcial feita: causa principal é normalização "Aguardando→Ativo" (regra confirmada correta). Diferença residual não totalmente explicada.
4. **Integração Asaas completa** — hoje só leitura. Implementar criação de cobranças em lote e sincronização automática de status.

### 🟠 Próximos módulos
5. Módulo de Contestação
6. Módulo de Comissionamento
7. Deploy DigitalOcean + domínio + HTTPS

---

## Perfis de acesso

| Perfil | Pode |
|---|---|
| Admin | Tudo |
| Gestor | Ver tudo + aprovar faturamento |
| Contas a Receber | Editar faturamento + criar ajustes |
| Suporte Técnico | Ver contestação apenas |

Permissões individuais no modelo `User` sobrescrevem o perfil padrão.

---

## Integração Asaas

- **Apenas leitura** hoje — consulta boletos existentes, sincroniza status
- Chave da API em `.env` → `ASAAS_API_KEY`
- Cliente identificado por CPF/CNPJ (sem prefixo `ss_`)

---

## Estrutura de arquivos

```
backend/app/
├── main.py                    # entry point FastAPI + seed admin
├── config.py                  # variáveis de ambiente (ANTHROPIC_API_KEY ficou no código só por compatibilidade com o .env; ninguém usa)
├── models/
│   ├── __init__.py            # todos os modelos principais + índices compostos
│   └── extra.py               # PaymentRecord + AIAnalysis (dormente) (v1.2)
├── core/
│   ├── security.py            # JWT, hash de senha
│   └── permissions.py         # permissões por perfil
├── routers/
│   ├── auth.py                # login, usuários
│   ├── billing.py             # faturamento completo
│   ├── dashboard.py           # KPIs, histórico, evolução por status
│   ├── analyst.py             # agenda semanal, alertas, pagamentos manuais, vencimentos
└── services/
    ├── billing_engine.py      # motor de cálculo principal
    ├── excel_generator.py     # gerador de Excel com branding verde
    ├── pdf_generator.py       # PDF por cliente (ReportLab) — endpoint pendente no billing.py
    └── asaas_client.py        # integração Asaas (leitura)

frontend/src/
├── App.jsx                    # roteamento principal
├── contexts/
│   ├── AuthContext.jsx        # estado de autenticação global
│   └── ModuleContext.jsx      # módulo ativo + navegação dinâmica
├── pages/
│   ├── WelcomePage.jsx        # seleção de módulo
│   ├── auth/                  # login, usuários
│   ├── billing/
│   │   ├── BillingPage.jsx         # lista de ciclos
│   │   ├── BillingCyclePage.jsx    # detalhe do ciclo + clientes + breakdown
│   │   └── ClientDetailPage.jsx    # detalhe do cliente (totais + linhas paginadas)
│   └── dashboard/
│       ├── DashboardPage.jsx       # roteador: Admin vs Analista por role
│       ├── AdminDashboard.jsx      # visão gerencial: gráficos + diagnóstico IA
│       └── AnalystDashboard.jsx    # visão operacional: agenda + alertas + pagamentos
└── services/api.js            # todas as chamadas à API
```

---

## Notas técnicas importantes

- **Nunca carregar billing_lines via ORM para agregação** — são 692k registros. Sempre usar `db.execute(text("SELECT ... GROUP BY ..."))` direto.
- **Summaries são a fonte de verdade para totais por cliente** — `billing_client_summaries` tem todos os campos breakdown pré-calculados.
- **Paginação obrigatória** em qualquer endpoint que retorne linhas individuais (200/página).
- **React Query v5** (`@tanstack/react-query@^5.40.0`) — sintaxe `queryFn` obrigatória (sem `useQuery([key], fn)`).
- **recharts** já instalado no frontend — usar para todos os gráficos.

## Faturamento — Aba "Atenção" (09/10/2026)
- Tabela `client_attention` (model `ClientAttention`, única por id_smart+motivo). CRUD em `routers/attention.py` (`/attention`), tela `pages/billing/AttentionPage.jsx`, permissão `can_edit_billing`.
- Motivos: `ativacao` / `cancelamento` (proporcional sim/não) e `desconto` (percentual ou valor fixo).
- Motor (`_run_billing_engine`): `load_attention_rules` alimenta `atencao_cancel`/`atencao_ativ` (somados ao proporcional vindo das planilhas) e `aplicar_descontos` cria `BillingAdjustment` automáticos (analista "Sistema (aba Atenção)") com o motivo na justificativa; o remessa Asaas escreve o motivo na coluna Descrição.
- O upload "Atenção Clientes" foi removido do modal Novo Faturamento. Antes do 1º ciclo real, importar a planilha antiga pelo botão "Importar planilha" da aba.
- Reprocessar ciclo RASCUNHO/ERRO apaga os ajustes antigos do ciclo (evita duplicar descontos).

## Faturamento — Aba "Comissionamento" dos analistas (09/10/2026)
- Comissão de contas a receber por adimplência, por vencimento ORIGINAL (10/15/20/25). Router `analyst_commission.py` (`/analyst-commission`), tabela `analyst_commission_config` (mês+dia → percentual e meta R$; mês sem config herda o anterior), tela `AnalystCommissionPage.jsx`, permissão `can_edit_billing`.
- Vencimento original = dia de `billing_client_summaries.due_date` do ciclo; recebido/faturado vêm de `asaas_payments_sync` cruzado por CNPJ (o `boleto_status` do resumo NÃO é preenchido). Valor = percentual × recebido, liberado só se recebido >= meta (meta 0 = sem meta).
- Pendente (evolução): percentuais por analista (ainda não há carteira de clientes por analista no sistema).
- (10/10/2026) Aba Comissionamento dos analistas: o **recebido** conta só boleto pago NO DIA do vencimento ou no dia seguinte (10/11, 15/16, 20/21, 25/26), por `payment_date` (Asaas) / `data_pagamento` (Itaú) — pago antes (antecipado) ou depois não conta; é a base da meta. Meta 0 = não definida, não libera. Salário base fica num bloco separado.
- (12/10/2026) Aba Atenção: o **Motivo** virou caixinhas (um cliente pode ter vários; 1 linha em `client_attention` por motivo, gravadas juntas por `POST /attention/lote`, com `substituir` na edição = desmarcado remove a regra). Novo motivo **`sem_arredondamento`** ("Não arredondar reajuste"): o motor (`_run_billing_engine`) soma esses clientes a `cnpj_sem_arredondamento` (a mesma exceção de Configurações), então a mensalidade reajustada usa `round(2)` em vez de `_roundup2` (ex.: 10 × 1,0333 = 10,33 em vez de 10,34).
- (12/10/2026) Detalhamento do cliente (Excel): em linha **Suspenso** com "Data de início da suspensão" vazia, a coluna V mostra a "Data de início do bloqueio de rede" (já preenchida = mantém). Aplicado em `excel_generator._row_from_line` (vale para ciclos antigos e novos) e gravado em `BillingLine.data_inicio_suspensao` nos ciclos novos (`_inv_line` em billing.py). Só a data exibida/gravada — o cálculo dos dias já usava esse fallback desde 05/08/2026 (`db_susp.fillna(db_bloq)` em `_calcular`), nenhum valor cobrado muda. Outros status (Ativo, Cancelamento…) não são afetados.
- (19/10/2026) **Período do ciclo** (mudança do ciclo de faturamento para 20→19; transição 01/10→20/10): no "Novo faturamento" há **Data início** e **Data término** (padrão = 1º ao último dia do mês; deixam de acompanhar o mês depois que o usuário edita). Gravadas em `billing_cycles.data_inicio/data_fim` (nulas = mês-calendário) e exibidas no cabeçalho do ciclo e em **duas colunas novas no fim** das planilhas de detalhamento/Excel do ciclo (AH "Data início", AI "Data término"; as 33 colunas de antes não mudaram — `excel_generator.periodo_do_ciclo`).
- **(18/11/2026) Ativação passou a usar a JANELA real, não mais só o mês-calendário.** Auditoria com o Diego achou uma brecha estrutural: com o ciclo rolante (20→19), toda ativação entre o dia 20 e o fim de cada mês caía fora dos dois ciclos vizinhos (não batia no mês-calendário de nenhum dos dois) — outubro/2026 perdeu ativação + excedente desse jeito. Corrigido em `BillingEngineService` (`janela_inicio`/`janela_fim`, de `data_inicio`/`data_fim` do ciclo, repassadas em `_run_billing_engine`): os 2 pontos que decidem "esta ativação pertence a este ciclo?" (dedup scan em `setup()` e `_ativacao` em `_calcular()`) agora comparam contra a janela real quando as duas datas vêm preenchidas; sem elas (ciclo antigo, ou campo vazio), cai 100% no comportamento de sempre — nenhum ciclo já fechado muda sozinho. **Escopo combinado com o Diego, só isso por ora:** suspensão/cancelamento proporcional e o denominador de dias (`total_dias`) continuam no mês-calendário puro — não foram tocados (ficaram de fora de propósito, menor risco antes do faturamento de 19-20/11/2026; revisar depois se precisar que o proporcional também acompanhe a janela quando o evento cai na ponta do período, ex. suspensão nos últimos dias do mês anterior ao mês-calendário do ciclo).

## Faturamento — Clube Smart no motor (19/10/2026)
Regras combinadas com o Diego (código em `backend/app/services/clube.py`; integração em `_run_billing_engine`, `routers/billing.py`):
- **Frete:** planilha de frete ganha a coluna **Categoria** (valores aceitos para desconto: `simcard`, `sim card` ou `software`, sem diferenciar maiúsculas/espaços; `hardware`/vazio = sem desconto). A coluna é lida na aba "Resumo" (formato do frete de outubro/2026: REMETENTE, DESCRIÇÃO, DESTINATARIO, CNPJ, ID_CNPJCPF, PEDIDO, VALOR TOTAL, Categoria). Só SIM card recebe **20% de desconto, limitado a R$ 100 por frete**, em linha própria (status "Desconto Frete Clube Smart", total negativo, OBS no "Nome do pedido" com o nº do pedido). Sem categoria = sem desconto. O `total_frete` do cliente continua bruto; o desconto vai em `total_desc_clube` e abate do `total_final`. NÃO vincula o pedido à base.
- **Parcelamento (excedente e multa de cancelamento):** automático em 3x para todos, quando o total do cliente por tipo é **>= R$ 10**. Parcela 1 no ciclo da dívida; 2 e 3 nos ciclos seguintes (tabela `billing_installments`, uma linha por parcela). Linhas de origem seguem mostrando o valor apurado (colunas Excedente/Multa), mas **não entram no Total**; o que cobra é a linha de parcela (status "Parcela Excedente"/"Parcela Multa", info no **Nome do pedido**: `Parcela 1/3 – Multa total R$ 120,00 – 8 linhas – Cancelamento set/26` e `Parcela 1/3 – MB total 12.340 – Consumo set/26 – Total R$ 90,00`). O parcelamento incide só sobre excedente e multa, nunca sobre mensalidade.
- **Cancelamento total** (cliente sem nenhuma linha que não seja Cancelamento no inventário): não parcela dívida nova e cobra o saldo pendente inteiro (parcelas restantes viram "antecipada").
- **Sair do Clube:** motivo **"Sem Clube Smart"** na aba Atenção → sem desconto de frete, sem novos parcelamentos, sem linha do Clube. Parcelas já criadas continuam normalmente.
- **Linha "Clube Smart":** uma por cliente com linha viva; status "Clube Smart", valor na coluna Mensalidade (base e calculada). **R$ 0,00 até o ciclo anterior à 1ª cobrança; R$ 9,90 a partir do ciclo de fevereiro/2027** (fatura de fevereiro, boleto vence em março). Config em `system_settings`: `clube_primeira_cobranca` (AAAA-MM, padrão 2027-02), `clube_valor`, `clube_frete_pct`, `clube_frete_limite`, `clube_parcelas`, `clube_parcela_minimo`.
- **Reprocessar/excluir ciclo:** `liberar_ciclo` devolve as parcelas cobradas ali a "pendente" e apaga os planos nascidos ali; **bloqueia** (erro explícito) se parcelas desses planos já foram cobradas num ciclo posterior — exclua/reprocesse o posterior primeiro.
- Prazo de ativação estendido, 20% de SMS massivo (Simples Envio) e SIM com valor exclusivo são tratados pelo comercial/plataformas — **não passam pelo motor**.
- PDF (aprovado 19/10): layout atual (Competência na barra abaixo de Dados do Cliente, como sempre foi) com **Outros Serviços com coluna Categoria** (`Padrão` | `Clube Smart`). Em Outros Serviços o **Item não é negrito**; negrito só no Subtotal (a categoria "Clube Smart" também não é negrito). Linhas Clube Smart (linha inteira em verde claro, o mesmo verde da coluna Subtotal — um verde só, sem sobrepor tons) usam como item o texto do "Nome do pedido" do detalhamento, **sem o `– Total R$ ...` da parcela de excedente** (o valor vai em Valor/Subtotal): `Parcela 1/3 – MB total 250 – Consumo out/26`, `Parcela 1/3 – 8 linhas – Cancelamento out/26` (sem o "Multa total R$ ...", que fica só no Excel), e o desconto de frete em **uma linha só** (soma, qtd = nº de fretes): `Desconto Frete 20%` — sem o nº do pedido no PDF (o Excel mantém o pedido no Nome do pedido). No Excel o texto completo continua no Nome do pedido e a linha **`Clube Smart`** (mensalidade: R$ 0,00 até jan/2027, R$ 9,90 a partir de fev/2027) logo abaixo do Pacote Mensageria, primeira das linhas do Clube; só aparece para quem tem a linha do Clube (só a partir de fev/2027, com valor). O que está em parcela sai das linhas Excedente/Cancelamento (não conta em dobro). Cliente sem benefício = só linhas Padrão.
- Excel de detalhamento: colunas Data início/Data término agora logo depois de "Nome do pedido" (só ordem de saída).
- PDF: a tabela **SIMCARDs Ativos mostra só as operadoras em que o cliente tem linha** (qtd, valor ou ativação > 0); cliente sem nenhuma linha ativa mostra uma linha zerada ("—"). Testar sempre os dois lados (com e sem benefício; ciclo antigo) antes de publicar mudança de PDF.
- Dashboard do analista, "Lista de vencidos do mês" (`frontend/src/pages/dashboard/AnalystDashboard.jsx`): botão **Filtro** (banco Asaas/Itaú, período de **vencimento** de/até sobre o 1º vencimento — limites inclusivos —, valor mínimo; badge com nº de filtros, contador "x de y", "Limpar filtros"); filtra no navegador, junto com a busca, e o "Exportar" CSV respeita o filtro. Descrição dos boletos do Itaú = `[ Competência MÊS ]` (mês anterior ao vencimento; `_descricao_itau` em `routers/analyst.py`); Asaas usa a descrição exata da API.
- Dashboard do analista, cards de KPI (`KPICard`): o **valor nunca quebra de linha** (`whitespace-nowrap`); fica em 18px e só encolhe (mín. 11px) quando não cabe no card. A linha de 5 cards só vale a partir de 1280px (`xl:grid-cols-5`); abaixo disso são 3 colunas. Testado com R$ 2.882.598,56 em 1100/1280/1600px.
- **Aba Clientes removida do menu (21/10/2026)** a pedido do Diego (pouco usada; o botão de remessa do Asaas também não é usado). `/clientes` redireciona para `/dashboard`. NADA foi apagado do backend: tabela `client_profiles` e rotas `/clients/*` seguem, porque nomes nas telas de faturamento e a busca da Atenção usam o cadastro. A página continua em `frontend/src/pages/clients/ClientsPage.jsx` (basta recolocar o item no `ModuleContext` e a rota no `App.jsx` para restaurar). Atenção: o campo Banco do cadastro só importa se alguém voltar a usar a remessa do Asaas (ela exclui só quem está marcado como Itaú).

## Faturamento — aba "Importação" do ciclo (21/10/2026)
Fica ao lado de Ajustes na tela do ciclo (permissão `can_approve_billing`) e substitui o botão "Remessa Asaas" que ficava no topo (o modal antigo de remessa gerada pelo sistema continua acessível por um link discreto dentro da aba).
- Fluxo: sobe a planilha no **modelo de importação do Asaas** (`Importacao_Cobrancas_ASAAS_v4_ID+CPF-CNPJ.xlsx`: cabeçalho na linha que começa com "Identificador único do CLIENTE…", dados abaixo) → `POST /billing/cycles/{id}/import/validate` valida linha a linha → o usuário marca/desmarca → botão **Remessa Asaas** (`POST /billing/cycles/{id}/import/remessa`) devolve a **mesma planilha** sem as linhas desmarcadas (formato preservado).
- **Etapa 1 (no ar): nada é enviado ao Asaas.** Etapa 2 (futura, só com sandbox testado e confirmação do Diego): lançar as cobranças pela API do Asaas (hoje `AsaasClient` só lê; não existe criação de cobrança), com `externalReference` único por cliente+ciclo contra duplicidade, lotes, log e reenvio dos que falharam.
- Regras: **erro** (não vai na remessa, checkbox travado): sem identificador, cliente fora do ciclo, vencimento ausente/passado, valor ausente/zero, cliente repetido. **Atenção**: valor diferente do ciclo (>R$ 0,01), já tem boleto do Itaú no mês (nasce desmarcado), já existe cobrança no Asaas no mês (nasce desmarcado), cliente não cadastrado no Asaas. Também mostra totais (planilha × ciclo) e os clientes do ciclo que ficaram fora da planilha.
- **Etapa 2 (21/10/2026): "Criar cobranças no Asaas" pela API.** Botão **Remessa Asaas** da aba Importação abre o modal "Exportar Remessa Asaas" (descrição pré-preenchida com a competência, forma de pagamento, % juros, multa e tipo da multa — valem para as linhas marcadas e substituem os da planilha) com três ações: **Gerar planilha** (download), **Simular** (confere clientes e duplicidade, não cria nada) e **Criar cobranças no Asaas**.
  - **Ambiente separado da chave de produção** (`services/asaas_client.py::get_asaas_creation_client`): padrão **sandbox**, com chave própria `asaas_sandbox_api_key` (Configurações → Integrações → Asaas) e URL `https://api-sandbox.asaas.com/v3`. Só vai para **produção** se `asaas_criar_modo = producao` em Configurações; aí exige: usuário admin, ciclo APROVADO/FECHADO e digitar `CRIAR COBRANÇAS EM PRODUÇÃO`. A chave de produção NUNCA é usada em modo sandbox. Sem chave do sandbox, o botão avisa e não faz nada.
  - Idempotência: `externalReference = "<id_smart>|<AAAA-MM>"`; antes de criar, procura item já criado em outra execução e cobrança existente no Asaas com a referência. Repetir a planilha não duplica.
  - Cliente: produção só usa quem já está cadastrado no Asaas (não cria cliente); sandbox cria o cliente (sem notificações) se não existir, só para permitir o teste.
  - Execução em segundo plano com progresso no banco (`asaas_remessa_jobs` / `asaas_remessa_itens`, o backend tem 2 workers): ~4 cobranças/s, repete sozinho no limite de ritmo (429), uma execução por ciclo, botões **Tentar novamente os que falharam**, **Cancelar** e **Baixar erros (CSV)**. Execução parada >15 min é considerada interrompida e pode ser retomada.
  - Payload (documentação Asaas): `customer`, `billingType=BOLETO`, `value`, `dueDate`, `description` (≤500), `externalReference`, `interest.value`, `fine.value` + `fine.type` (`PERCENTAGE`/`FIXED`). Só Boleto é suportado na criação.
  - **Validação (21/10/2026):** primeiro contra um Asaas SIMULADO (erro de validação e 429) e depois no **sandbox REAL** (conta nova do Diego, chave `$aact_hmlg_` salva em Configurações): conexão 200; **Simular** sem criar nada; **criar 5 cobranças** da planilha real (BOLETO, valor/vencimento/descrição corretos, `interest 1% PERCENTAGE`, `fine 2% PERCENTAGE`, `externalReference` `<id>|2026-10`, clientes criados com `notificationDisabled`); repetir a planilha = 5 existentes, 0 duplicadas; conferido também no painel sandbox.asaas.com. Ainda **não testado em escala** (a lista cheia leva ~35–40 min em produção, ~90 min no sandbox com criação de clientes) nem em produção.

## Comissionamento dos analistas — margem de 5% no time (22/10/2026)
Pedido do Diego: a meta (R$) de cada vencimento (10/15/20/25) passa a contar como **atingida a partir de 95%** dela ("em vez de 100%, considerar 95%"). Só o gatilho muda: o percentual sobre o salário e a Previsão continuam iguais. Código: `routers/analyst_commission.py` (`meta_atingida`, `_margem_meta`; campos novos `margem_meta_pct` e `meta_minima` na resposta) e `AnalystCommissionPage.jsx` (Realizado, cor do Alcance e selo "Atingida" usam a mesma margem; rótulo "Meta atingida (a partir de 95%)"). Margem configurável sem deploy em `system_settings.analistas_margem_meta_pct` (padrão 5; 0 = comportamento antigo). Testado: 96% e exatamente 95% = atingida; 94,9% = não; 100% = atingida; margem 0 e margem 10 conferidas. Vale para todos os analistas (Brenda, Carlo…) e meses abertos; o cálculo é feito na hora (não há extrato gravado por mês nessa aba).
- **Comissionamento dos analistas — "Recebido no dia" desatualizado (22/10/2026):** a tela guardava os dados por 5 min (staleTime global do react-query em `App.jsx`) e o upload do Itaú no Painel só invalidava `analyst-operational`, então quem importava o Itaú e abria o Comissionamento via o recebido antigo. Corrigido: a consulta `['analyst-commission', …]` usa `staleTime: 0` + `refetchOnMount: 'always'` e o upload do Itaú também invalida `analyst-commission`. Testado (R$ 197,05 → R$ 247,38 ao voltar à aba depois de entrar um pagamento do Itaú).
- **Vencimento em fim de semana (22/10/2026, decidido e aplicado):** sábado e domingo NÃO são dia útil, mas o Pix pago no fim de semana conta. Janela do "Recebido no dia" = do **vencimento real até 1 dia depois do primeiro dia útil** (`analyst_commission.py`, via `effective_due_date_sql`). Venc. sábado 10 → vale pago de sáb 10 a ter 13; domingo 25 → dom 25 a ter 27; dia útil comum → vencimento e dia seguinte, como sempre. Feriados não entram (sem calendário). Efeito esperado em 10/2026 (Asaas+Itaú): dia 10 de ≈R$ 12,4 mil para ≈R$ 104,3 mil; dias 15 e 20 não mudam por esta regra. Ponto aberto: sexta-feira também só soma até sábado (pagamento de segunda não entra) — não foi pedido mudar.
- **Recebido no dia — cada boleto vale no dia do SEU vencimento (22/10/2026, conferido contra as planilhas do Diego `15102026.xlsx` e `20102026.xlsx`):** o cálculo antigo atribuía o pagamento ao dia que o CLIENTE tinha no ciclo (`billing_client_summaries.due_date`). Isso errava por dois motivos: (1) no ciclo de setembro **500 clientes (R$ 731 mil) estão sem `due_date`** (não vieram no arquivo de Vencimentos) e todos os seus pagamentos do Asaas ficavam de fora (≈R$ 106 mil entre dias 15 e 20); (2) clientes com ciclo no dia 10 mas boleto vencendo dia 15/20 (ex.: Escudo Clube) caíam na coluna errada. Agora (`analyst_commission.py`): universo = boletos Asaas+Itaú com vencimento no mês; **dia do boleto = dia do próprio vencimento (10/15/20/25); vencimento deslocado 1 dia (16) vale no dia anterior (15)**; base = clientes do ciclo (Asaas e Itaú) + boletos do Itaú de clientes fora do ciclo; cliente do ciclo com vencimento mas sem boleto entra só no faturado (valor do ciclo); janela de "pago no dia" = do vencimento do grupo até 1 dia depois do 1º dia útil (sáb/dom não são dia útil). Cliente do Asaas fora do ciclo continua não entrando (ex.: Ricardo Barbosa, R$ 43,50, que aparece na planilha do Diego). Testado no ambiente isolado (11 cenários) e comparado com as planilhas.
- **Pendência de dados (não é do código):** conferir por que 500 clientes do ciclo de setembro ficaram sem vencimento (arquivo `10 - VENCIMENTOS.xlsx` de setembro) e garantir que o de outubro (`11 - VENCIMENTOS.xlsx`) traga todos.
- **Vencimento ORIGINAL do Asaas, só para o Comissionamento dos analistas (22/10/2026, pedido do Diego):** nova coluna `asaas_payments_sync.original_due_date` (`originalDueDate` da API do Asaas), gravada na sincronização (`asaas_sync.py::_upsert_payments`; reenvio sem o campo não apaga o já gravado). `analyst_commission.py` usa `COALESCE(original_due_date, due_date)` para boletos do Asaas (agrupa, define a janela e o filtro do mês por ele); Itaú só tem o vencimento atual. Nenhuma outra tela usa a coluna. A sincronização cobre mês atual + anterior (`MONTHS_BACK=2`), então boletos antigos só ganham a data original se estiverem nesses meses. Também: o Comissionamento calcula mesmo que nenhum cliente do ciclo tenha vencimento (antes mostrava vazio se houvesse boletos nos bancos).

## Faturamento — Régua de cobrança (aba "Cobrança", 24/10/2026)
E-mail + WhatsApp (Umbler) para boletos em aberto (Asaas + Itaú). Código: `backend/app/services/cobranca.py` (núcleo), `services/umbler.py`, `services/devolucoes.py`, `routers/cobranca.py`; tabelas `cobranca_etapas`, `cobranca_envios` (fila + histórico), `cobranca_pausas`, `cobranca_whatsapp_consent`, `cobranca_emails_invalidos`, `cobranca_devolucoes_lidas`; telas em `frontend/src/pages/cobranca/` (Fila, Régua, WhatsApp, E-mails devolvidos, Pausas, Configuração). Permissões: `can_edit_billing` (analista: fila, aprovar, pausar) e `can_approve_billing` (gestor/admin: etapas, chaves, e-mail, Umbler). Publicada com TUDO DESLIGADO.
- **Gerar × enviar são separados.** Gerar a fila só cria linhas (`/cobranca/gerar`; a geração automática diária às 07:00 nasce DESLIGADA — `regua_geracao_automatica`). Nada sai sem aprovação do analista, sem a chave geral `regua_envio_ativo = 1` e, para WhatsApp, sem `whatsapp_ativo = 1`. **Modo teste** (`regua_modo_teste`, padrão ligado): e-mails vão para `regua_email_teste` e WhatsApp para `whatsapp_telefone_teste`; respostas de WhatsApp em modo teste NÃO alteram autorizações e devoluções de envios de teste NÃO invalidam endereços de clientes.
- **Remetente/teste de e-mail hoje: `financeiro@gestorasmart.com.br`** (o Diego vai trocar depois para `contasareceber@gestorasmart.com.br` em Configuração; padrões em `_DEFAULTS_CFG`). SMTP, IMAP e token da Umbler são digitados pelo Diego na tela (nunca pedir/ver); ficam em `system_settings`, mascarados na API.
- **Janela de envio:** dias úteis, 09:00–18:00 (`regua_horario_inicio/fim`), sem sábado, domingo e feriados (nacionais + Carnaval seg/ter + Sexta Santa + Corpus Christi, calculados; extras municipais/estaduais em `regua_feriados_extra`). Vale para e-mail e WhatsApp; não existe opção de enviar em fim de semana. Aprovado fora da janela espera a próxima.
- **Etapas** (padrão, prazos editáveis): lembrete −5, vence hoje 0, atraso +3, bloqueio +7, tarefa +10 (só lista interna, desligada). Cada boleto recebe só a etapa de e-mail MAIS AVANÇADA que já vale (janela de tolerância de 3 dias). `boleto_ref` inclui o vencimento (mudou o vencimento → etapas voltam a valer). Idempotência: unique (etapa, boleto_ref, canal).
- **Antes de enviar** reconfere se o boleto segue em aberto com o mesmo vencimento, se o cliente não foi pausado e se os dados de pagamento estão frescos (Asaas ≤ 12 h, planilha do Itaú ≤ 3 dias — senão aquela origem não gera nem envia). Limite diário de e-mails (`regua_limite_diario`).
- **WhatsApp:** e-mail é sempre obrigatório; WhatsApp é adicional e só para quem autorizou. Antes da 1ª mensagem vai UM pedido de autorização (etapa `consentimento`, template com botões Sim/Não); resposta lida por consulta periódica (sim → `aceitou`; não/sair → `recusou`; outra → `respondeu_outro`, o analista decide na aba WhatsApp). Só template aprovado (ID por etapa + ordem dos campos). Limites: `whatsapp_limite_5min` (100, máx. 100), `whatsapp_limite_diario` (começa em 30), 1 WhatsApp por cliente por dia, um sender por vez (advisory lock em conexão dedicada). **Disjuntor:** 3 falhas seguidas, ≥30% de falha de entrega nas últimas 20, ou canal restrito/desativado (`checar_canal`) → pausa o canal sozinho (`whatsapp_pausado_motivo`); só admin religa. Estados de entrega (Enviada → Entregue → Lida / Falhou) por `GET /v1/messages/{id}/states/`, a cada ~5 min. WhatsApp nunca é aprovado automaticamente. O número do canal é o OFICIAL do financeiro da Smart — não pode ser perdido.
- **E-mails devolvidos:** leitura IMAP SOMENTE LEITURA (`INBOX` readonly, `BODY.PEEK`) da caixa do remetente; reconhece devolução padrão (RFC 3464) e texto livre, acha o envio pelo Message-ID, marca `devolvido` e registra o endereço em `cobranca_emails_invalidos` (falha permanente 5.x; 4.x/“delayed” é ignorada); a régua não gera nem envia para endereço inválido até um analista liberar (aba “E-mails devolvidos”). Precisa de IMAP configurado (usa usuário/senha do envio se em branco).
- Rotina em background (`regua_loop`, a cada 5 min, nos 2 workers; tudo idempotente): gera fila (se automática), confere canal, estados e respostas, lê devoluções (a cada 15 min), aprova etapas automáticas de e-mail (se houver) e envia o que está aprovado dentro da janela.
- Descartados/adiados nesta fase: conferência automática do ciclo, painel “Ciclo mais recente” e avisos do ciclo (código dos dois últimos em `~/projetos/_guardado_avisos_ciclo`). Pendente: ponto 4 (visualização de clientes por vencimento), webhook da Umbler (hoje consulta periódica) e a aba Clientes foi RESTAURADA (fonte dos e-mails/telefones da régua).
- **Revisão independente (24/10/2026, antes de publicar) e correções:** (1) devoluções só valem com o Message-ID ORIGINAL exato (e o endereço citado tem de ser um dos do envio) — devolução forjada/curinga é ignorada; só falha **5.1.x** invalida o endereço (5.2.2 caixa cheia, 5.7.x política não); IMAP valida certificado. (2) Trocar servidor/usuário do SMTP (ou IMAP de outro provedor) **exige digitar a senha de novo**; hosts com IP interno são recusados; portas restritas (SMTP 587/465/25/2525, IMAP 993); SMTP sem criptografia não é aceito; o endereço da Umbler é **fixo** (`umbler.BASE_PADRAO`). (3) Autorização manual de WhatsApp exige **motivo** (auditoria guarda a situação anterior); quem recusou só volta a “autorizou” pela mão de um gestor/admin. (4) **Modo teste não consome a cobrança real:** itens enviados em modo teste ficam `modo_teste=true` e, ao desligar o modo teste (`PUT /config`), a chave (etapa+boleto+canal) deles é liberada (`#teste`). (5) Envio de e-mail passa a ter trava de **um por vez** (advisory lock 7731002; WhatsApp 7731001), conexões de lock em AUTOCOMMIT, e relê chave geral/horário/modo teste/limite a CADA item; reservas usam `reservado_em`. (6) **Validade da etapa:** “vence hoje” só no dia (offset 0), lembrete só antes do vencimento, atraso/bloqueio com folga; na aprovação e no envio item fora do prazo, etapa desligada ou superada por etapa mais avançada vira `resolvido`. (7) `externalReference` do Asaas (`ss_X|AAAA-MM`) é normalizado para `ss_<cnpj>` (`id_canonico`). (8) Pagamento manual (`payment_records`, últimos 3 dias) impede a cobrança. (9) Resultado de envio já feito é gravado de forma resistente — nunca vira `falhou` (evita o “Reenviar” duplicar); 2xx da Umbler sem ID = `enviado`/entrega `desconhecido`. (10) Disjuntor por taxa só considera mensagens DEPOIS do último religamento, fora de modo teste e sem “número sem WhatsApp”; canal “não encontrado” só avisa (não pausa). (11) Rotina em background com um `try` por passo; geração automática marca o dia ANTES de gerar. (12) Cooldown (429) em `/gerar` (10 s), `/whatsapp/atualizar-estados` (20 s) e `/devolucoes/ler` (30 s). (13) Opt-out do WhatsApp lido em rodízio sem prazo (quem aceitou há meses ainda é conferido); cursor de respostas avança até a última mensagem lida.
- **Layout dos e-mails da régua (24/10/2026):** todos os e-mails usam o modelo da marca `backend/app/services/email_assets/modelo_email.html` (HTML do Diego/Brevo; marcadores `{{TITLE}} {{PREHEADER}} {{H1A}} {{H1B}} {{CORPO}} {{SECAO}} {{ANO}}`), montado por `layout_email`/`secao_html` em `services/cobranca.py`. Imagens (PNG na mesma pasta) vão ANEXADAS ao e-mail por `cid:` (`imagens_inline()` → `_enviar_smtp(..., inline=...)`), não dependem de hospedagem. Estrutura fixa; só o texto da etapa e o bloco de pagamento variam: Itaú = PDF anexado + linha digitável, Asaas = botão "Ver fatura e pagar" (nunca os dois no mesmo boleto; a frase `{link}` do lançamento segue a origem dos boletos). Contatos/rodapé (contasareceber@, (11) 91731-2712, comunicados@, endereço, Instagram/LinkedIn) estão no próprio modelo HTML. "Não quero mais receber estes e-mails" é só um `mailto:` para comunicados@ (descadastro manual; não bloqueia envio automaticamente). **Prévia visual na janela de edição da etapa** (`POST /cobranca/etapas/{chave}/previa` devolve também `html`, via `svc.exemplo_email` com cliente fictício; seletor Asaas/Itaú só da prévia; front: `PreviaEmail` em `ReguaTab.jsx`, iframe `sandbox` com `srcDoc`, 640 px reduzido para caber). A prévia da fila ("Ver mensagem") continua em texto puro.
- **Canais por etapa + layout editável (24/10/2026):** cada etapa tem chaves independentes de E-mail e WhatsApp (`canais`); o e-mail pode ser desligado se a etapa tiver `wa_template_id` (exceto `lancamento`, que é só e-mail; WhatsApp do lançamento = pendente). `etapa_ainda_vale` recusa item cujo canal foi desligado depois de aprovado; supersessão entre etapas usa `envia_msg` (e-mail OU WhatsApp). `gerar_fila` devolve `sem_autorizacao` (cliente sem consentimento em etapa só-WhatsApp). Layout editável: por etapa em `cobranca_etapas.layout` (JSON; campos `LAYOUT_ETAPA`: titulo, preheader, secao_titulo, secao_sub, card_valor, card_venc) e global em `system_settings` chaves `email_*` (`LAYOUT_GLOBAL`: dúvida, contatos, redes, rodapé, slogan) via `GET/PUT /cobranca/layout-global` (só gestor/admin; https obrigatório nos links; tudo escapado em `layout_email`, marcadores `{{...}}` do `modelo_email.html` trocados em uma passada). `cobranca_etapas.wa_texto` = cópia do texto do template só para a prévia (o que vale é o da Umbler). Front: `ReguaTab.jsx` (`EditorEtapa` por aba email/whatsapp, `EditorRodape`). Teste: `t_canais.py` (34 checks).
- **E-mail de teste (Configuração):** `POST /cobranca/smtp-teste` aceita `{etapa, origem}` e manda ao próprio remetente o e-mail REAL da etapa (layout completo, cliente fictício, sem PDF, assunto `[TESTE DE LAYOUT] …`); só gestor/admin; audita `cobranca.smtp_teste`. Selects de etapa/formato em `ConfigTab.jsx`.
- **Boletos Itaú por CICLO (24/10/2026):** ciclo = mês de emissão do boleto (`bi.CICLO_SQL`; sem emissão = mês anterior ao vencimento). `POST /cobranca/boletos-itau/upload` exige `ciclo` (AAAA-MM, 400 sem ele): o PDF só casa com boleto desse ciclo; se casar com boleto de outro ciclo vira status `outro_ciclo` (avisa, nunca grava; vínculo manual para outro ciclo também é barrado). `GET /boletos-itau/ciclos` lista os ciclos com boletos em aberto; `GET /boletos-itau` aceita `ciclo` e `escopo` (`ciclo` = só vencimento de hoje em diante, padrão; `todos`) e devolve `vencidos_sem_pdf`. Front: seletor obrigatório em `BoletosItauTab.jsx`. PDF só é usado no Lançamento e no Vencimento; atraso/bloqueio saem só com texto. Testes: `t_ciclo2.py` (11 checks); `t_itau`/`t_lanc` passam o ciclo.
- **Clientes — contatos, CNPJ e importação (24/10/2026):** `client_profiles` ganhou `telefone2`, `email2` e `cnpj_manual` (migração em `main.py`). Telefone e e-mail principais são obrigatórios na edição (campo enviado), os segundos opcionais; 1 e-mail por campo; telefone salvo só com dígitos (aceita máscara e o `.0` do Excel) e exibido `(11) 9 1731-2712` / `(11) 1731-2712` (`tel_limpo`/`tel_fmt` em `routers/clients.py` e `fmtTelefone` em `ClientsPage.jsx`). CNPJ/CPF editável pelo PATCH (valida dígitos, recusa duplicado, marca `cnpj_manual`, audita antes→depois; o sync do Asaas não sobrescreve `cnpj_manual`; `id_smart` nunca muda). Banco = botões Asaas/Itaú. Régua: `mapa_contatos` junta e-mail+e-mail2 e `mapa_telefones` usa telefone ou telefone2; `umbler.normalizar_telefone` aceita `.0` (antes TODOS os telefones do cadastro eram rejeitados para WhatsApp). Importação de planilha: só cria/atualiza, NUNCA apaga; cliente novo exige CNPJ/CPF válido e não duplicado; CNPJ de cliente existente na planilha NÃO altera (vira aviso); célula em branco não apaga; colunas `telefone2`/`email2` aceitas. Pendente (aguarda ok do Diego): limpeza única do `.0` dos ~2.390 telefones já gravados (com tabela de backup) e botão "arquivar cliente". Testes: `t_clientes2.py` (25), `t_import2.py` (9).
- **Arquivar cliente (24/10/2026):** `client_profiles.arquivado/arquivado_em/arquivado_motivo`. `POST /clients/{id}/arquivar` e `/restaurar` (can_edit_billing, auditados): arquivar cancela itens `pendente/aprovado/sem_contato/sem_boleto` da fila do cliente (enviados não são mexidos); a régua trata arquivado como pausado (`_pausados` em `services/cobranca.py` inclui os arquivados → fora da geração e do envio). `GET /clients?arquivados=nao|so|todos` (padrão `nao`; devolve `arquivados_total`). Planilha: exporta coluna `arquivado` (sim/não); importar `sim` arquiva, `não` restaura, vazio não muda; tirar a linha da planilha NÃO faz nada (importação nunca apaga). Front: botão no modal de edição, filtro "Arquivados (N)", selo na linha. Limpeza do `.0` dos telefones feita em produção em 24/10/2026 (2.390 linhas; backup na tabela `client_profiles_bak_tel_20261024`; 1 telefone corrompido pelo Excel em notação científica — ASPROVEL — precisa ser redigitado). Teste: `t_arquivar.py` (16).
- **Atenção — uma linha por cliente (24/10/2026):** no banco `client_attention` continua UMA LINHA POR MOTIVO (o motor `services/attention.py` lê assim, não mexer); `AttentionPage.jsx` só AGRUPA a visualização por `id_smart` (motivos separados por vírgula na coluna Motivo, que ficou mais larga; proporcional = Sim se alguma linha de ativação/cancelamento for proporcional; desconto da linha de desconto; obs únicas juntas). Filtro por motivo e contadores agora trabalham sobre os grupos; remover apaga todas as linhas do cliente (com confirmação); editar abre o formulário já com todos os motivos marcados (`/attention/lote`).
- **Limites conhecidos (não resolvidos de propósito):** senhas/token ficam em texto puro em `system_settings` (mesmo padrão das chaves do Asaas; mascarados na API/auditoria; cifrar é evolução); sem política de retenção LGPD para `cobranca_envios`/respostas; DDDs inexistentes não são validados; aprovação/leitura de devoluções em caixa muito cheia olha só as últimas 300 mensagens; feriados municipais só pela lista `regua_feriados_extra`; deploy durante a janela de envio pode deixar um item `enviando` (vira `falhou` após 10 min — conferir antes de reenviar).

## Comissionamento — links de cadastro de parceiro personalizados (26/10/2026)

Pedido do Diego: "em cadastros de parceiros, poderia ter um link de link expirados e dias
restantes, pois mandei alguns links para alguns parceiros e não tenho visualizações desses
clientes". Antes o link (`/cadastro/<categoria>`, `comissionamento/index.html` > Cadastro de
Parceiros > Enviar Link) era GENÉRICO por categoria — o mesmo link compartilhado com qualquer
pessoa — e o "prazo" (`?prazo=AAAA-MM-DD`) era só um texto informativo no formulário: nada no
servidor guardava, validava ou bloqueava depois de vencido.

Agora cada link gerado vira um registro no servidor (tabela `comissao_convites_parceiros`,
model `ConviteParceiro` em `models/comissionamento.py`): token próprio (`secrets.token_urlsafe`),
nome do parceiro, categoria, prazo (opcional, Diego escolhe a data exata no calendário — sem
prazo padrão fixo), quando foi criado/por quem, quando foi VISUALIZADO pela 1ª vez (marcado no
GET público) e se já virou um cadastro (`cadastro_id`, ligado quando o parceiro conclui o
formulário com aquele token).

- **Backend:**
  - `routers/cadastro_publico.py`: `GET /public/cadastro-parceiros/convite/{token}` (público,
    sem login) — valida o token, marca a 1ª visualização, devolve categoria/prazo/`expirado`.
    Token desconhecido/cancelado → 404 (o formulário trata como link genérico, sem bloquear —
    nunca quebra por link digitado errado). `POST /public/cadastro-parceiros` ganhou o campo
    `convite` (opcional): se o token aponta pra um convite com prazo VENCIDO, a submissão é
    recusada com 400 mesmo chamando a API direto (defesa em camadas — o bloqueio da tela não é
    a única trava). Ao concluir com sucesso (ou no reenvio em 10 min = duplo clique), liga
    `convite.cadastro_id` ao cadastro.
  - `routers/comissionamento.py`: `POST/GET /comissionamento/convites-parceiros` (criar/listar,
    exige `can_view_com_cadastro`) e `POST /comissionamento/convites-parceiros/{id}/cancelar`
    (revoga antes do prazo). Lista calcula `dias_restantes` e `status`
    (ativo/expirando ≤2 dias/expirado/cadastrado/cancelado) na hora, não grava nada calculado.
    Nome do parceiro passa por `_limpa_nome` (mesma limpeza do `_limpa` do cadastro público:
    tira `< >` e caracteres de controle — o nome entra em tela que monta HTML).
- **Front (`comissionamento/index.html`):** modal "Enviar Link" ganhou o campo "Nome do
  parceiro" (obrigatório — é o que diferencia os links na lista) e `cadGerarLink()` passou a
  criar o convite no servidor (antes só concatenava a categoria+prazo localmente, sem persistir
  nada). Nova seção "Links enviados" dentro do mesmo modal, recarregada toda vez que o modal
  abre: nome, categoria, dias restantes, selo de status, selo "Visualizado" e botões
  Copiar/Cancelar. `cadEsc()` escapa o nome antes de montar o HTML da lista (defesa extra —
  o servidor já limpa, mas a lista não depende disso).
- **Front (`comissionamento/cadastro_publico.html`):** lê `?c=<token>` (além do `?tipo=`/
  `?prazo=` antigos, que continuam funcionando para qualquer link já em circulação). Se o
  convite existir e tiver prazo, o aviso de prazo na tela passa a usar esse valor (autoritativo,
  do servidor) em vez do `?prazo=` cru da URL. Se `expirado:true`, o formulário inteiro é
  escondido e aparece o cartão "Este link expirou — peça um novo ao seu executivo" (`#expirado`,
  mesmo estilo visual do `#done`). O token vai junto no payload de envio (`convite`), pro
  servidor religar na hora de validar/gravar.
- **Teste:** `t_convite_parceiro.py` (19 checks: criar/listar/permissão, consulta pública,
  visualização refletindo na lista do admin, bloqueio de submissão com link vencido mesmo via
  API direta, vínculo cadastro↔convite, cancelar). Verificado visualmente no navegador (gerar
  link real pela tela, abrir no lado público, confirmar "Visualizado" aparecendo no admin, e o
  bloqueio de um link com prazo vencido).
- **Fica para depois, se o Diego pedir:** nenhum mecanismo força usar o link PERSONALIZADO em
  vez do antigo genérico por categoria — os dois convivem; a Controladoria de dados reais
  (quantos parceiros ainda usam o link velho) não foi medida.

## Comissionamento dos analistas — exceção pontual de janela (26/10/2026)

`routers/analyst_commission.py` tem `JANELAS_ESPECIAIS`: dict `{(ano, mês, dia_vencimento): (ini, fim)}` com exceções PONTUAIS da janela de "pago em dia", aplicadas só ao mês exato listado (não mexe na regra geral de fim de semana, nem em outros meses, nem em outros dias do mesmo mês). Pedido do Diego (26/10/2026): outubro/2026, vencimento dia 25 (domingo) — considerar pago de sexta 23 a segunda 26 (a regra padrão de fim de semana daria 25 a 27: vencimento até 1 dia depois do 1º dia útil). A exceção também permite pagamento ANTES do vencimento (a regra padrão nunca conta antecipado). `_janela_especial_sql(year, month)` gera o CASE SQL só se houver exceção cadastrada para aquele (ano, mês); combinado via `COALESCE` com a janela padrão (`janela_padrao`) — dias sem exceção continuam 100% na regra de sempre. Testado: outubro/dia 25 com a janela nova, outubro/dia 20 (dia útil comum) sem a exceção, novembro/dia 15 (também cai num domingo) com a regra PADRÃO intacta (confirma que a exceção não vaza para outros meses). Para adicionar uma exceção pontual num mês futuro, é só acrescentar uma entrada no dict (sem migração, sem UI — decisão + ajuste de código a cada caso). Teste: `t_comissao_janela.py` (6 checks). **Nota:** o texto fixo da tela (`AnalystCommissionPage.jsx`, "pagamento antecipado ou atrasado não conta") descreve a regra GERAL e não reflete a exceção pontual deste mês — informativo, não afeta o cálculo real.

## Auditoria de segurança (24/10/2026) — correções

**CRÍTICO corrigido: Controladoria vazava a planilha financeira sem login.** `GET /sheets/sync` e `POST /sheets/cache/clear` (= `/api/sync` e `/api/cache/clear` via nginx) eram protegidos só por uma chave fixa (`x-api-key: GestoraSmart2026`) embutida em texto puro no HTML público do `controladoria/index.html` (achado por auditoria externa + confirmado com `curl` sem navegador: a chave lia qualquer aba da planilha de fora, sem nenhum login). Corrigido: os dois endpoints agora exigem `get_current_user` + `can_view_controladoria` (mesma permissão já usada em `/sheets/config`); a chave foi removida de todo o HTML e o `system_settings.sheets_sync_api_key` (que guardava essa chave) foi limpo em produção. `controladoria/index.html` ganhou `_authHeaders()` — usa o MESMO token (`localStorage.getItem('token')`) que o login do sistema principal já grava; todo lugar que mandava `x-api-key: GSM_API_KEY`/`API_SECRET` (incluindo as chamadas a `/api/auth/users` e `/api/auth/verify` do sistema de login PRÓPRIO e só-local da Controladoria — que nunca funcionou contra o backend real, é código legado inofensivo) passou a usar isso. O "login" visual da Controladoria (tela com e-mail/senha, hash PBKDF2 em `localStorage`) continua existindo mas é só cosmético — não é mais (e nunca foi) o que protege os dados; quem protege agora é a permissão real no servidor. Teste: `t_sheets_auth.py` (9 checks: sem token, chave antiga, sem permissão, com permissão, cache/clear). A guarda de página (`Sec-Fetch-Site` no nginx + checagem de `localStorage.token` no HTML) continua como camada extra, mas nunca foi a proteção real dos dados.

**Pendências da auditoria (ordem sugerida, aguardando decisão/execução):** SSH do servidor (root+senha habilitados, 75 mil tentativas de invasão nos logs — aprovado por Diego: só chave, fail2ban, ainda não executado nesta sessão); rate limit e política de senha no `/auth/login`; dependências com CVE conhecido (prioridade aprovada: `python-jose`/`python-multipart` primeiro — autenticação; `pypdf`/Pillow depois, com toda a suíte do Itaú rodando antes de publicar); cabeçalhos de segurança (HSTS, CSP, X-Frame-Options, nosniff) e TLS 1.0/1.1 habilitado no nginx; usuário do Postgres usado pela app é superusuário; uploads sem limite de tamanho/tipo (nginx aceita 500 MB; foto do organograma aceita qualquer extensão); segredos de integração (Asaas, Google, SMTP, Umbler) em texto puro em `system_settings`; Guardião em Node 18 (sem suporte desde abr/2025); `/settings/test-asaas` callable por qualquer usuário logado (deveria exigir admin); reinício do servidor pendente (kernel) e imagens Docker desatualizadas no deploy (`--build` sem `--pull`).

## Clientes — proteção da aba (24/10/2026, corrigido no ambiente de teste; ver status de publicação com o Diego)
`routers/clients.py`: ver a lista exige **acesso ao Faturamento (`can_view_faturamento`) E a permissão própria `can_view_fat_clientes`** (as duas; uma sem a outra não basta) (liberada por perfil e por usuário em Gestão de Acessos > Faturamento > “Aba Clientes (cadastro)”; padrão: Admin, Gestor, Contas a Receber e Backoffice SIM; Suporte Técnico, Logística e Comercial NÃO — o Diego libera quem precisar); lista de **bancos** (agência, conta, PIX) e **exportação** exigem `can_edit_billing`; editar/importar/sincronizar/bancos já exigiam `can_edit_billing`. Edição e importação validam e-mail (vários, normalizados), telefone, CEP (8 dígitos), UF e tamanhos; linha ruim é pulada inteira e relatada; `id_smart` precisa ser `ss_<dígitos>` (nada de `nan`); importação limitada a 5 MB/20 mil linhas; exportação neutraliza texto que começa com `= + - @` (injeção de fórmula); tudo grava em `audit_logs` (`clients.editar`, `clients.import`, `clients.export`, `clients.banco_*`, `clients.sync_asaas`); sincronizar com o Asaas tem intervalo de 5 min. Frontend: `/clientes` (rotas aninhadas) e o item do menu exigem as duas; Bancos/Planilha/Editar só aparecem para quem tem `can_edit_billing`.

## Servidor — backup do banco e proteção de portas (24/10/2026)
- **Backup do banco** (scripts versionados em `ops/`, instalados em `/opt/backups/`, ver `ops/README.md`): `pg_dump -Fc` todo dia **02:30** (cron do root) em `/opt/backups/gestora-smart/diario/` — 7 diários, 5 semanais, 6 mensais, + `.env`/compose/nginx/uploads em `config/` (permissão 600); validação do arquivo + SHA-256; `ULTIMO_OK`/`ULTIMO_ERRO`. **Teste de restauração** semanal (domingo 04:30): restaura num banco temporário, compara contagens e apaga. As cópias ficam no MESMO disco do servidor: ainda falta cópia/snapshot para fora (DigitalOcean Backups/Spaces ou cópia periódica para o Mac) — decisão do Diego.
- **Portas**: `docker-compose.yml` publica db (5432), backend (8000), frontend (4000), guardião (3002) e estoque (3003) só em `127.0.0.1` (o Docker ignora o ufw em portas publicadas; antes o Postgres e a API ficavam abertos para a internet). O site continua pelo nginx do host (HTTPS) → `127.0.0.1`. Acesso de fora ao banco: túnel SSH `ssh -L 5432:127.0.0.1:5432 root@147.182.143.83`.
- **Cuidado com scripts em produção:** nunca importar `app.main` num processo novo (roda migrações e pode esperar lock); verificar por HTTP em `127.0.0.1:8000`.
- **Aba Clientes sem dados bancários (24/10/2026, pedido do Diego):** a planilha exportada termina em `banco` (saíram agência, conta, dígito, tipo de chave Pix e chave Pix); a tela de Bancos e `/clients/banks` só têm o NOME. As colunas `banks.agencia/conta/digito/tipo_chave_pix/chave_pix` continuam no banco de dados (dados antigos intactos e reversíveis), mas nada no sistema as lê nem grava mais.

## Régua de cobrança — e-mail completo com o boleto (24/10/2026, pedido do Diego; no teste, aguardando aprovação para publicar)
- **Regra:** o e-mail de cobrança SEMPRE leva o boleto — Itaú: **PDF anexado** (+ linha digitável para copiar e colar, quando o PDF a traz); Asaas: **link da fatura** (`invoice_url`, botão “Ver fatura e pagar”). Sem boleto/link o e-mail é SEGURADO (status novo **`sem_boleto`**, “Aguardando boleto” na Fila; não é falha e não pode ser aprovado); quando o PDF é vinculado, volta sozinho para `pendente`. A checagem repete na hora do envio (se o PDF sumir, volta a `sem_boleto`).
- **Boletos do Itaú em PDF:** aba **Boletos Itaú** (Cobrança). O analista sobe PDFs/ZIP; `services/boletos_itau.py` valida (assinatura %PDF, ≤2 MB, ≤6 páginas, ZIP sem gravar em disco, ≤600 arquivos), lê o texto (pypdf, só texto — nunca renderiza) e casa com `itau_boletos` em aberto por **CNPJ/CPF do pagador + vencimento + valor** (o `nosso_numero` do sistema é curto, 3–4 dígitos: só desempata). Fluxo em duas etapas: **analisar** (não grava) e **vincular**. Resultados: ok, divergente (CNPJ+nº batem mas valor/vencimento não — só sugere, exige vínculo manual), ambíguo, sem correspondência, PDF sem texto, inválido, já tem PDF, repetido. PDFs ficam em `cobranca_boletos_itau` (BYTEA, entram no backup do banco). Endpoints `/cobranca/boletos-itau` (listar, `/upload`, `/{nosso}/pdf`, DELETE); permissão `can_edit_billing`.
- **E-mail:** `cobranca.montar_email` monta texto + HTML (cartão com competência, valor, vencimento, forma de pagamento, botão/aviso de anexo, rodapé); o bloco de pagamento é garantido mesmo que o texto da etapa seja editado sem `{link}`; anexo `Boleto_<competência>_<cliente>.pdf`. WhatsApp não mudou (Itaú sem link continua com o texto de segunda via).
- **Calibração com boleto REAL (24/10/2026, `Boleto_2ETELECOM.pdf`):** o PDF do Itaú tem texto extraível; traz CNPJ do pagador (`Pagador: … CNPJ/CPF: 52.429.856/0001-80`), vencimento, `Valor do Documento 6.333,17` e a linha digitável (`34191.57007 00076.550037 23240.300006 1 16360000633317`). O **“Nosso Número” do PDF (157 / 00000765 - 5) NÃO bate com o `nosso_numero` do sistema (7652)** — por isso o vínculo é por CNPJ+vencimento+valor e o número só reforça (o nome do arquivo `Boleto_<NOME>.pdf` desempata quando dois boletos do mesmo cliente têm mesmo vencimento e valor). A data vem colada no texto seguinte (`20/10/2026Núm.`): regex sem `\b`. Falta validar o lote inteiro (47 PDFs da pasta Boletos Itau) pela própria tela em modo ‘analisar’, que não grava nada.

## Régua de cobrança — fluxo de e-mail definido pelo Diego (24/10/2026; no teste, aguardando aprovação para publicar)
- **Dois momentos levam o boleto:** (1) **Lançamento do ciclo** (`lancamento`) e (2) **Vencimento** (`vence_hoje`, “Hoje vence o seu boleto com a Gestora Smart… caso não tenha acesso, estamos deixando em anexo”). Itaú = PDF anexado (+ linha digitável); Asaas = link da fatura. Etapas com `anexa_boleto = true` SEGURAM o envio sem boleto/link (status `sem_boleto`). **Atraso (+3) e bloqueio (+7) seguem só com texto, sem boleto** (`anexa_boleto = false`); o **lembrete (−5) vem desligado**; tarefa desligada. O texto das mensagens é provisório — o Diego e o Claude escrevem juntos depois. O formato com boleto é SÓ por e-mail (WhatsApp não leva boleto).
- **Aviso de lançamento = por EMISSÃO do boleto, 1 e-mail por CLIENTE** com todos os boletos novos dele (cobre o parcelamento “normal”, ex.: Max Localiza, Escudo, Associação Bahia — vários boletos no ciclo). Emissão: Itaú `data_emissao`; Asaas `asaas_payments_sync.date_created` (coluna nova, vinda de `dateCreated` na sincronização horária; `COALESCE` preserva o já gravado). Só entram boletos emitidos **a partir de `regua_lancamento_desde`** (Configuração > Aviso de lançamento; **vazio = desligado, nada é gerado**) e nos últimos `regua_lancamento_janela_dias` (10), ainda em aberto e a vencer. Tabela `cobranca_envio_boletos` (boleto_ref único) garante que cada boleto entra em UM aviso só; boleto novo depois de o aviso sair gera outro aviso só com ele. Item de lançamento: `etapa=lancamento`, `origem=lancamento`, `boleto_ref=lanc:<id_smart>:<data>:<n>`; reavaliado a cada geração e a cada vínculo/remoção de PDF (`reavaliar_lancamentos`). Na hora do envio (`preparar_lancamento`): boleto pago/cancelado/já vencido sai do aviso; tudo fora → descartado; PDF/link faltando → segura.
- **Vencimento no dia** continua por boleto (cada parcela no seu dia). **Ajuste de valor:** o 1º aviso vai com o boleto normal; se um ajuste muda o valor, o analista sobe o PDF novo e remove o antigo (o ajuste vai no aviso de vencimento). Guarda de segurança: `cobranca_boletos_itau.valor_pdf/venc_pdf` guardam o valor/vencimento no vínculo; se o boleto mudou depois, o e-mail é segurado (“o valor do boleto mudou — suba o PDF novo”) — nunca vai PDF com valor diferente do atual.
- Migração única das etapas (`cobranca_etapas_v2` em `system_settings`): etapas nunca editadas (`updated_by IS NULL`) passam aos padrões novos; as editadas não são tocadas.

## Régua de cobrança — conferência boleto × ciclo (30/11/2026, publicada)
Regra do Diego: a régua só cobra boleto que bate EXATAMENTE com o ciclo de faturamento aprovado, "independente de qualquer coisa". Código: `services/conferencia_ciclo.py` (`conferir`, `situacao`, `conferir_item`); tabela `cobranca_conferencia_validada` (model `CobrancaConferenciaValidada`).
- **Ciclo do boleto** = último ciclo `APROVADO/FECHADO` cujo fim (`data_fim`, ou último dia do mês) é ANTES da emissão (Itaú `data_emissao`, Asaas `date_created`). Ex.: ciclo 11/2026 termina 19/11 → boletos emitidos de 20/11 em diante.
- **Batimento:** CNPJ/CPF (dígitos) do boleto × `id_smart` do `billing_client_summaries`; SOMA dos boletos do cliente naquele ciclo (Asaas + Itaú, inclusive pagos; cancelados/estornados fora) = `total_final`, ao centavo (tolerância 0,005). Soma não bate mas UM boleto = total → esse vale, os outros são "boleto a mais".
- Qualquer divergência (R$ 0,01, boleto a mais, cliente fora do ciclo, sem data de emissão, emitido antes de qualquer ciclo) → status **`conferir`** ("Conferir com o ciclo" na Fila, motivo em `erro`). Não entra na aprovação (só `pendente` é aprovado) e é reconferido no envio (e-mail e WhatsApp) e em cada geração/reavaliação (corrigiu na origem → sai sozinho).
- **Analista valida** (`POST /cobranca/envios/validar-ciclo` {ids, motivo≥5}, permissão de analista, auditado `cobranca.validar_ciclo`): grava cada boleto divergente com o valor atual; vale só para esse valor (mudou → volta a `conferir`).
- Simulação com dados reais (30/11): Itaú a vencer 226 ok, 29 para conferir (boletos a mais, Escudo −0,01, parcelamentos/renegociações antigas). Outubro/2026 (transição do ciclo 20→19) não bate com nenhum ciclo — histórico, cai em conferir.
- Deploy: tabela nova + 2 workers → `create_all` concorrente derrubou um worker (UniqueViolation em `pg_type`); resolvido com `docker restart gestora-smart-backend-1`. Sempre conferir 2× "Started server process" depois de publicar tabela nova.

## Cobrança v2 — Parte 1: Carteira (04/12/2026)
Redesenho aprovado pelo Diego em 04/12/2026 sobre o protótipo `prototipos/cobranca_v2.html` (fora do git). **Checklist completo das duas partes: `docs/COBRANCA_V2.md`** — ler antes de mexer na Cobrança e marcar o que for feito.
- **Aba Carteira** (1ª aba): `GET /cobranca/carteira` (`services/carteira.py::carteira`, só leitura) — boletos Asaas (sync) + Itaú (planilha do Painel), abertos (vencimento até 400 dias atrás) + pagos dos últimos ~3 meses, e clientes dos 3 últimos ciclos aprovados **sem boleto emitido** (`semboleto:<ciclo>:<doc>`). Front: `pages/cobranca/CarteiraTab.jsx` + `pages/cobranca/cobranca.css` (visual do protótipo, tudo dentro de `.cob2`; outras abas usam `.neutro` na Parte 2). Filtros, cartões, colunas (salvas em `localStorage` `cob_carteira_cols_v1`), paginação e "Próximo passo" são calculados no navegador.
- **Ciclo × avulsa:** Asaas com `[ Competência …` na descrição = ciclo; sem isso = **avulsa** (SMS, placas, equipamentos, anuidade de simcard, parcelas de pedido). Itaú = sempre ciclo. Ciclo exibido (`ciclo_do_boleto`): mês da competência da descrição (vários = o último), senão o mês anterior ao vencimento.
- **Conferência:** avulsa do Asaas é `ok` automático (`avulsa: True`) — nunca fica em "conferir" nem vira "boleto a mais"; coluna "Boleto" do ciclo (`_boletos_do_ciclo`) também ignora avulsas. CPF/CNPJ comparado com zeros à esquerda (`conferencia_ciclo.doc_norm`: `ss_604241097` = `00604241097`). `situacao()` aceita ref com sufixo `#…`.
- **Gerar e-mails pela Carteira:** `POST /cobranca/carteira/gerar` {refs, mensagem: auto|lancamento|lembrete|vence_hoje|atraso} → itens na Fila (pendente / sem_contato / conferir / sem_boleto) com `cobranca_envios.manual = TRUE` e ref `<boleto>#mAAAAMMDD` (repetir no mesmo dia não duplica; lançamento = 1 por cliente, `lanc:<id>:<data>:m<n>`, boletos em `cobranca_envio_boletos` com `#m<envio_id>`). "auto": a vencer → lembrete, hoje → vencimento, vencido → atraso; mensagem que não combina com o boleto é recusada. Item manual **não passa pela trava de prazo da etapa** (`etapa_ainda_vale`) na aprovação nem no envio, mas continua conferindo se o boleto segue em aberto, pagamento manual, pausa e conferência. A régua automática não gera a mesma etapa para boleto que já tem item manual, e o lançamento automático ignora boleto já incluído num lançamento manual. `POST /cobranca/carteira/previa` devolve o HTML real do e-mail (nada é gravado). Auditoria `cobranca.carteira_gerar`. Coluna nova `cobranca_envios.manual` (migração em `main.py`).
- Achado (para o Diego decidir): a conferência usa o fim do ciclo pela **emissão**; o ciclo 10/2026 tem `data_fim` 31/10, então boletos do Itaú emitidos ~20/10 caem no ciclo 09 e aparecem como "boleto a mais". A Carteira mostra o ciclo pela competência (correto), a conferência ainda não.

## Cobrança v2 — Parte 2 + menu (04/12/2026)
Checklist em `docs/COBRANCA_V2.md`. Tela renomeada **Comunicação de Cobrança** (rota `/cobranca`). Abas: Carteira, Fila, Régua (sem mudança), **Pendências** (nova; e-mails devolvidos viraram pop-up dentro dela — aba Devolvidos saiu), Boletos Itaú, WhatsApp, Pausas, Configuração; todas menos Carteira/Régua dentro de `.neutro`.
- Pendências (`PendenciasTab.jsx`) calcula tudo no navegador a partir da Carteira + `emails-invalidos`; botões abrem a Carteira com filtro (`preset` → `f.pend`: semEmail, semPdf, conferir, v7).
- Fila (`FilaTab.jsx`): `GET /cobranca/envios` aceita `origem` (asaas|itau|lancamento), `hoje` (enviado hoje, Brasília), `ordem` (vencimento|nome|valor|etapa|status|destino) e `desc`; padrão igual ao de antes. `previa_envio` devolve `html` (e-mail real com imagens embutidas).
- Menu do Faturamento em seções (campo `section` no item do `ModuleContext`; só o Faturamento usa) e nomes novos: Regras de Faturamento (/atencao), Importação de Boletos (/lancamento-asaas), Comunicação de Cobrança (/cobranca), Contestações de Cobrança (/ajustes), Painel (/dashboard). Rotas não mudaram. Menu 232px, itens peso 400 (ativo 600).
- **Padrão visual único (04/12/2026):** título `.gs-page-title` com barra verde em toda tela; tabelas com cabeçalho 10px e célula 12px (selos 11px, título 21px — reduzido 1px em 05/12) via regra global `.gs-main` no index.css; ordenação/paginação só com `components/ui/Tabela.jsx` (`Setas`, `Paginacao`), iguais à Comunicação de Cobrança. Detalhes em docs/COBRANCA_V2.md.

## Controladoria — link público de apresentação (01/12/2026, publicado)
Pedido do Diego: mostrar a Controladoria a um possível comprador sem dar acesso ao sistema. `https://sistema.gestorasmart.com.br/api/public/apresentacao/<token>` (token em `system_settings.apresentacao_controladoria_token`; **apagar/trocar o valor desliga o link na hora**, sem deploy).
- Página = cópia do `controladoria/index.html` (NÃO alterado) gerada por `python3 controladoria/gerar_apresentacao.py` → `backend/app/static/apresentacao_controladoria.html`: shim isola localStorage/sessionStorage (não toca o login real de quem abrir no mesmo navegador), `/api/sync` → `/{token}/sync`, `/api/auth/me` → visitante só-leitura, demais `/api/*` bloqueados (exceto `/api/settings/public`, logo); esconde Configurações, menu do usuário e "Trocar módulo". **Se o index.html da Controladoria mudar, rodar o gerador de novo e publicar o backend.**
- Router `routers/apresentacao.py`: só abas `AAAA`, `Saidas_AAAA`, `Operadoras_AAAA`, `Previsao_AAAA`; cache 5 min por aba; `noindex`, `no-store`, `no-referrer`. Dados ao vivo da mesma planilha (com até 5 min de atraso).
- **Aba Previsão (só no link, 01/12/2026):** abaixo do DFC Gerencial. Dados da planilha de previsão do Diego (ex.: `PREVISAO.xlsx`), lidos por `services/previsao_apresentacao.py` (só colunas VISÍVEIS no Excel; nível 0 = linha, nível 1 = sub-linha; para em "Margem EBITDA"; valores como o Excel salvou; formato % vira %) e gravados em `system_settings.apresentacao_previsao_json` → `GET /public/apresentacao/{token}/previsao`. **Atualizar:** rodar `python -m app.services.previsao_apresentacao arquivo.xlsx > previsao.json` (container com openpyxl) e gravar o JSON nessa chave — sem deploy. O shim libera as rotas do próprio link (`BASE + '/'`): em produção o link começa com `/api/`, que o shim bloqueia para todo o resto.

## Comissionamento — leitura de Inventário grande no servidor (09/12/2026, publicado)
`POST /comissionamento/parse-planilha` (usado quando o navegador não consegue ler um .xlsx grande) passou de `async def` para `def`: a leitura do Inventário (~5 min com openpyxl read_only) travava o worker inteiro. No nginx do servidor, rota própria `location = /api/comissionamento/parse-planilha` com `proxy_read_timeout 900s` (as demais `/api/` seguem 300s); backup do arquivo antes da mudança em `/root/sistema-gestora.nginx.bak-20261209`. Publicado sozinho (hotfix 6d20485), sem o resto do `main`. Não trocar para calamine: ele monta a planilha inteira em memória (ver `billing_engine._excel_to_csv`).
