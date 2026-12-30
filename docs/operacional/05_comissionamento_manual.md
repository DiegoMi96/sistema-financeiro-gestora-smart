# Manual Operacional — Comissionamento dos Analistas

> Para: Miranda (gestão das metas) e Analistas (acompanhar resultados)  
> Perfil necessário: **Admin** ou **Gestor** para configurar; **Analista** para visualizar

---

## O que é

O módulo de comissionamento calcula automaticamente o valor de comissão de cada analista de contas a receber, com base na **adimplência** dos clientes nos dias de vencimento (10, 15, 20 e 25).

---

## Como Funciona a Comissão

### Vencimentos monitorados

| Dia de vencimento | Janela "pago no dia" |
|---|---|
| Dia 10 (dia útil) | Pago no dia 10 até o dia 11 |
| Dia 10 (sábado) | Pago sábado (10) até terça (13) |
| Dia 15 | Pago no dia 15 até o dia 16 |
| Dia 20 | Pago no dia 20 até o dia 21 |
| Dia 25 | Pago no dia 25 até o dia 26 |
| Dia 25 (domingo) | Pago domingo (25) até terça (27) |

> Pagamentos antecipados ou fora da janela **não contam** para o comissionamento.

### Regra da margem de meta

A meta é considerada **atingida a partir de 95%** do valor configurado (margem de 5%). Ou seja, se a meta é R$ 100.000 e o recebido foi R$ 95.500 (95,5%), a comissão é liberada.

A margem é configurável em `system_settings.analistas_margem_meta_pct` (padrão: 5%).

---

## Visualizar o Comissionamento

1. Acesse **Faturamento → (ciclo atual)**
2. Clique na aba **Comissionamento**
3. Selecione o analista e o mês

A tela mostra, por dia de vencimento:

| Coluna | O que é |
|---|---|
| Faturado | Total de boletos do ciclo com esse vencimento |
| Recebido | Total pago dentro da janela do dia |
| % Alcance | Recebido ÷ Faturado × 100 |
| Meta (R$) | Valor mínimo a receber para ganhar a comissão |
| Meta atingida | Sim (≥ 95% da meta) ou Não |
| Comissão (%) | Percentual do salário aplicado |
| Comissão (R$) | Valor calculado da comissão |

---

## Configurar Metas e Percentuais

Apenas gestores/admin podem alterar as configurações de comissão.

1. Acesse **Faturamento → Configuração de Comissões** (ou dentro da aba Comissionamento)
2. Selecione o mês
3. Para cada dia de vencimento, configure:
   - **Meta (R$)**: valor mínimo a receber. Use 0 para não aplicar meta
   - **Percentual (%)**: percentual do salário que a comissão representa

> Se um mês não tiver configuração, o sistema herda a configuração do mês anterior.

---

## Fontes de Dados do Recebido

O sistema cruza duas fontes:

| Fonte | O que inclui |
|---|---|
| **Asaas** | Boletos pagos via API do Asaas (vencimento original do boleto) |
| **Itaú** | Boletos importados manualmente (data de pagamento do extrato) |

Para o Asaas, o sistema usa o **vencimento original** (`original_due_date`) — a data original antes de renegociações — para garantir que boletos com vencimento prorrogado sejam contados no dia correto.

### Clientes sem vencimento no ciclo

Clientes que não vieram no arquivo de Vencimentos ficam sem `due_date` no ciclo. Esses clientes:
- Aparecem no **Faturado**
- NÃO aparecem no Recebido (pagamentos do Asaas para eles ficam fora da janela)

> Verificar se o arquivo de Vencimentos do mês está completo antes de processar o ciclo.

---

## Situações Especiais

### Recebido parece desatualizado

O recebido usa `staleTime: 0` — atualiza sempre que a aba é aberta. Se um pagamento foi registrado e não aparece:
1. Feche e reabra a aba Comissionamento
2. Verifique se o pagamento foi importado no extrato Itaú (se for Itaú)
3. Verifique se a sincronização do Asaas foi feita (Dashboard → Sincronizar Asaas)

### Comissionamento do mês de dezembro

Boletos do ciclo de dezembro têm vencimento em janeiro. O recebido de janeiro entra no cálculo de dezembro do comissionamento — para isso, o extrato Itaú de janeiro precisa estar importado.

---

## Perguntas Frequentes

**Por que um pagamento do Asaas não aparece no recebido?**  
Verifique se o pagamento foi feito dentro da janela do dia de vencimento (não antes, não depois). Pagamentos antecipados não contam.

**O sistema calcula comissão por analista individualmente?**  
Por enquanto o cálculo é consolidado — não há carteira de clientes por analista. A divisão individual está prevista para uma evolução futura.

**A meta era de R$ 50.000 e recebemos R$ 47.600 (95,2%). Comissão liberada?**  
Sim. 47.600 ÷ 50.000 = 95,2%, que é ≥ 95%. A comissão é liberada.

**O salário base aparece na tela?**  
Sim, o salário base fica em um bloco separado na tela de comissionamento.
