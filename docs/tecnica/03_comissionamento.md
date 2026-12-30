# Comissionamento dos Analistas — Documentação Técnica

## Visão geral

Calcula a comissão dos analistas de Contas a Receber com base na adimplência dos boletos por dia de vencimento (10/15/20/25) no mês. A comissão é um percentual sobre o valor recebido no dia do vencimento, liberada apenas se o valor recebido atingir a meta configurada (com margem de 5%).

**Arquivos principais:**
- `backend/app/routers/analyst_commission.py` — cálculo e endpoints
- `frontend/src/pages/billing/AnalystCommissionPage.jsx` — tela

## Conceito de "recebido no dia"

Cada boleto tem um **vencimento original** (dia 10, 15, 20 ou 25). O sistema conta como "recebido no dia" o pagamento que chega do vencimento até 1 dia depois do primeiro dia útil seguinte.

**Janela de pagamento por dia:**
- Dia útil comum (ex: quarta 10): pago dia 10 ou 11
- Sábado (ex: sábado 10): pago sábado 10 ou até terça 13
- Domingo (ex: domingo 25): pago domingo 25 ou até terça 27
- Feriados: não considerados (sem calendário de feriados implementado)

**Vencimento para agrupamento:**
- Boletos Asaas: usa `COALESCE(original_due_date, due_date)` — `original_due_date` vem da coluna `originalDueDate` da API do Asaas, gravado em `asaas_payments_sync.original_due_date`
- Boletos Itaú: usa `data_vencimento` diretamente
- Boleto com vencimento deslocado 1 dia (ex: dia 16) conta no dia anterior (15)

## Universo de boletos

- Boletos Asaas + Itaú com vencimento no mês do ciclo selecionado
- Dia do boleto = dia do próprio vencimento (10/15/20/25)
- Base: clientes do ciclo (Asaas e Itaú) + boletos Itaú de clientes fora do ciclo
- Cliente do ciclo com vencimento mas sem boleto: entra no Faturado mas não no Recebido
- Cliente Asaas fora do ciclo: não entra (ex.: clientes avulsos)

## Configuração por mês

Tabela `analyst_commission_config` (uma linha por mês + dia de vencimento):
- `mes` (AAAA-MM)
- `dia_vencimento` (10 / 15 / 20 / 25)
- `percentual` (% sobre o valor recebido no dia)
- `meta` (valor mínimo em R$ para liberar a comissão; 0 = sem meta)

Mês sem configuração herda do mês anterior.

**Salário base:** tabela `analyst_salary` (ou similar) — exibido em bloco separado na tela.

## Margem de meta (95%)

A meta é considerada atingida a partir de 95% do valor configurado. Exemplo: meta R$100.000, basta receber R$95.000. Configurável sem deploy em `system_settings.analistas_margem_meta_pct` (padrão 5; valor 0 = comportamento sem margem, 100% estrito).

Campos na resposta: `margem_meta_pct`, `meta_minima` (meta × (1 - margem/100)).

## Endpoints da API

| Método | Rota | Permissão | Descrição |
|---|---|---|---|
| GET | `/analyst-commission/resultado` | can_edit_billing | Resultado do comissionamento do mês (vencimentos, recebido, faturado, comissão) |
| GET | `/analyst-commission/config` | can_edit_billing | Configurações de percentual e meta por vencimento |
| PUT | `/analyst-commission/config` | can_approve_billing | Salva configurações |
| GET | `/analyst-commission/salario` | can_edit_billing | Salário base do analista logado |

## Frontend

Tela `AnalystCommissionPage.jsx` acessível dentro do módulo de Faturamento.

**Exibição por vencimento:**
- Coluna "Faturado" = total do ciclo para aquele vencimento
- Coluna "Recebido" = total pago no dia do vencimento (dentro da janela)
- Coluna "Alcance" = Recebido / Faturado em %
- Coluna "Meta" = valor mínimo para liberar comissão
- Coluna "Comissão" = percentual × recebido (só se recebido >= meta_minima)
- Selo "Atingida" em verde quando a meta foi alcançada (usando a margem de 95%)

**Cache:** `staleTime: 0` + `refetchOnMount: 'always'` para garantir dados frescos. Upload de extrato Itaú invalida também a query `['analyst-commission', ...]`.

## Notas

- O cálculo é feito em tempo real (não há extrato gravado por mês nessa aba)
- Vale para todos os analistas (Brenda, Carlo, etc.) — não há carteira de clientes por analista ainda
- Próxima evolução: percentuais diferenciados por analista (carteira de clientes)
- Clientes com ~500 sem `due_date` no ciclo de setembro (arquivo de Vencimentos incompleto): esses pagamentos do Asaas eram perdidos no cálculo antigo; corrigido em 22/10/2026 (usa o vencimento do próprio boleto Asaas, não o `billing_client_summaries.due_date`)

## Comissionamento de vendas (módulo separado)

Existe também o módulo de comissionamento de vendedores (`routers/comissionamento.py`), que é um sistema separado acessível pelo menu "Comissionamento" (permissão `can_view_comissao`). Inclui painéis por vendedor, dealer, projeto especial, etc. — ver as permissões `can_view_com_*` em [08_gestao_acessos.md](08_gestao_acessos.md).
