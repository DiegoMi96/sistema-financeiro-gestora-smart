# Regras de Negócio — Faturamento

> Este documento registra **decisões e critérios de negócio**: o "por quê" e "como calcular". Para o passo a passo operacional, consulte `docs/operacional/02_faturamento_manual.md`.

---

## 1. Ciclo de Faturamento

### Definição de ciclo
- Ciclo = período de **competência** (os serviços prestados naquele mês), diferente de vencimento (quando o boleto é pago).
- Um ciclo tem `data_inicio` e `data_fim`. Padrão: 1º ao último dia do mês.
- O período pode ser ajustado no momento da criação (ex.: ciclo rolante 20→19 de cada mês).

### Datas padrão de vencimento
- Vencimentos disponíveis: **10, 15, 20 e 25** de cada mês.
- O vencimento de cada cliente é definido pelo arquivo `10 - VENCIMENTOS.xlsx` enviado no processamento do ciclo, não pelo sistema em si.
- Clientes sem vencimento no arquivo ficam sem `due_date` no ciclo — impacto direto no comissionamento dos analistas.

### Vencimento em fim de semana ou feriado
- O sistema **não desloca automaticamente** o vencimento para o dia útil seguinte.
- O deslocamento (quando necessário) é feito pelo Asaas no momento da criação do boleto.
- Para o comissionamento dos analistas: sábado e domingo **não são dia útil**, mas pagamento feito no fim de semana **conta como "pago no dia"**.

### Período de apuração por vencimento
- Cada boleto cobre as linhas ativas dentro do período `data_inicio` a `data_fim` do ciclo.
- Com ciclo rolante ativo (janela real preenchida), ativações entre o dia 20 e fim do mês são verificadas contra a janela real, não o mês-calendário — evita que eventos nas pontas dos ciclos fiquem sem cobrança.

---

## 2. Cálculo do Valor da Fatura

### Componentes do valor por linha
| Componente | Quando incide |
|---|---|
| Mensalidade | Sempre que a linha tiver status faturável |
| Excedente de franquia | Quando o consumo em KB supera a franquia contratada |
| Ativação | Quando a linha foi ativada no período e está na aba Atenção |
| Multa de cancelamento | Quando o cliente cancela linha com multa contratual |
| SMS | Consumo de mensagens SMS acima do plano |
| Mensageria | Consumo de serviço de mensageria (R$ 9,90/entrada) |
| Frete | Remessa de hardware/SIM card (categoria definida na planilha de fretes) |

### Fórmulas de cálculo
```
Mensalidade reajustada = Mensalidade × (1 + reajuste%)
Mensalidade cobrada    = ROUNDUP(mens_reaj / dias_no_mês × dias_faturados, 2)
Excedente              = (Crédito_Simcard_KB / 1024) × Preço_MB_Excedente
TOTAL linha            = Mensalidade + Ativação + Excedente + Multa + SMS
```

### Regra de proporcional por status
| Status da linha | Dias faturados |
|---|---|
| Qualquer `Aguardando...` | Mês cheio (trata como Ativo) |
| Ativo | Total do mês |
| Pré-ativo | 0 (não fatura) |
| Suspenso antes do mês | 0 |
| Suspenso durante o mês | `DAY(data_início_bloqueio)` |
| Cancelamento (regra geral) | Total do mês |
| Cancelamento (aba Atenção) | `DAY(data_cancelamento)` |
| Ativação (aba Atenção) | `total_dias - DAY(data_ativacao) + 1` |

### Arredondamento
- **Regra padrão:** `ROUNDUP(valor, 2)` — sempre arredonda para cima na 2ª casa decimal.
- **Exceção:** clientes listados em `cnpj_sem_arredondamento` (Configurações) ou com motivo `sem_arredondamento` na aba Atenção usam `round(2)` (arredondamento matemático normal, sem forçar para cima).
- Exemplo da diferença: 10 × 1,0333 = R$ 10,34 (ROUNDUP) vs. R$ 10,33 (round).

### Valor mínimo
- Não há valor mínimo por linha ou por cliente definido no motor.
- Linhas com 0 dias faturados geram valor R$ 0,00 e podem ser excluídas da remessa na aba Importação.

### CNPJs excluídos
- `22222222222` e `24152616000146` são excluídos de todo faturamento (hardcoded + configurável em Configurações).
- Nomes começando com `ANUIDADE` também são excluídos.

---

## 3. Cancelamentos

### Regra geral de cancelamento
- Por padrão, uma linha cancelada no período **fatura o mês cheio** (não é proporcional).
- Justificativa: a linha ficou disponível até o cancelamento e o custo da operadora é mensal.

### Cancelamento proporcional (aba Atenção)
- Clientes com motivo `cancelamento` na aba Atenção recebem o cálculo proporcional.
- Fórmula: dias faturados = `DAY(data_cancelamento)` — ou seja, cobra apenas até o dia do cancelamento.
- Configurado por cliente, não por padrão.

### Prazo de registro (cut-off)
- Não há cut-off automático no sistema.
- Cancelamentos na planilha de entrada do ciclo entram no ciclo atual independentemente do dia do mês.
- O cut-off é uma decisão operacional da equipe: cancelamentos comunicados após a emissão da remessa Asaas não entram no ciclo fechado.

---

## 4. Ajustes

### O que é um ajuste vs. cancelamento
- **Cancelamento**: linha fica inativa — não gera cobrança futura.
- **Ajuste**: valor cobrado é alterado manualmente, sem mexer no status da linha. A linha continua ativa.

### Regra fundamental dos ajustes
- **Todo ajuste remove 100% do componente afetado** — não é proporcional.
- Exemplo: ajuste no excedente de um cliente remove o valor total do excedente daquele ciclo, não uma fração.
- Isso foi confirmado como comportamento correto (não é bug).

### Tipos de ajuste permitidos
- Desconto manual sobre qualquer componente (mensalidade, excedente, frete etc.)
- Crédito por período sem serviço
- Correção de valor cobrado incorretamente
- Ajuste originado pela aba Atenção (criado automaticamente pelo motor, analista = "Sistema (aba Atenção)")

### Autorização
- Ajustes manuais exigem permissão `can_edit_billing`.
- Ajustes automáticos (aba Atenção) são criados pelo motor no processamento.
- Reprocessar um ciclo em RASCUNHO/ERRO **apaga** os ajustes automáticos antigos antes de recriar — evita duplicar descontos.

### Impacto no total
- Ajustes reduzem o `total_final` do cliente e aparecem na linha do breakdown como valor negativo.
- O PDF do cliente e a remessa Asaas refletem o valor pós-ajuste.

---

## 5. Aba Atenção

### Propósito
Clientes com regras especiais que fogem do cálculo padrão do motor. Um cliente pode ter múltiplas regras (uma linha por motivo na tabela `client_attention`).

### Motivos disponíveis
| Motivo | Efeito no cálculo |
|---|---|
| `cancelamento` | Cancelamento proporcional: cobra só até o dia do cancelamento |
| `ativacao` | Ativação proporcional: cobra só a partir do dia de ativação |
| `desconto` | Desconto percentual ou valor fixo sobre o total do cliente |
| `sem_arredondamento` | Usa `round(2)` em vez de `ROUNDUP` no reajuste da mensalidade |

### Precedência
- As regras da aba Atenção **prevalecem sobre o cálculo padrão** do motor.
- São aplicadas no momento do processamento do ciclo.
- Descontos da aba Atenção geram `BillingAdjustment` automático — ficam visíveis na aba Ajustes.

### Como sair do Clube Smart via Atenção
- Motivo `sem_clube_smart` desativa desconto de frete, parcelamento e linha Clube para o cliente.
- Parcelas já criadas antes do motivo continuam sendo cobradas normalmente.

---

## 6. Clube Smart

### O que é
O Clube Smart é um programa de benefícios para clientes com linhas ativas. Gera componentes extras na fatura: desconto de frete, parcelamento de excedente/multa e uma linha de assinatura mensal.

### Desconto de Frete
- Aplica-se apenas a fretes com **Categoria = `simcard`, `sim card` ou `software`** (sem distinção de maiúsculas/espaços).
- Categorias `hardware` ou campo vazio = **sem desconto**.
- Desconto: **20% do valor do frete, limitado a R$ 100 por frete**.
  - Exemplo: frete R$ 300 → desconto R$ 60 (20%)
  - Exemplo: frete R$ 600 → desconto R$ 100 (teto de R$ 100, não os 20% = R$ 120)
- Aparece como linha separada (status "Desconto Frete Clube Smart", valor negativo).
- Para desativar: motivo `sem_clube_smart` na aba Atenção.

### Parcelamento (Excedente e Multa)
- Automático em **3x** quando o total do cliente por tipo (excedente ou multa) é **≥ R$ 10**.
- Parcela 1: cobrada no ciclo atual.
- Parcelas 2 e 3: cobradas nos ciclos seguintes.
- As linhas de excedente/multa originais **mantêm o valor calculado**, mas **não entram no Total** (quem cobra é a linha de parcela).
- **Exceção — Cancelamento total:** se o cliente não tem nenhuma linha ativa no inventário (só cancelamentos), não parcela — cobra tudo de uma vez e antecipa parcelas pendentes.
- Para desativar novos parcelamentos: motivo `sem_clube_smart` na aba Atenção.

### Linha "Clube Smart" (assinatura mensal)
- Uma linha por cliente com linha viva no inventário.
- Status: "Clube Smart", valor na coluna Mensalidade.
- **Histórico:** R$ 0,00 até o ciclo de janeiro/2027.
- **A partir do ciclo de fevereiro/2027:** R$ 9,90 por cliente/mês.
  - O boleto de fevereiro vence em março/2027.
  - Configurável em `system_settings.clube_primeira_cobranca` (formato `AAAA-MM`).
- Clientes com motivo `sem_clube_smart` não recebem esta linha.

### Integração com o ciclo normal
- Os componentes do Clube Smart são calculados dentro do processamento do ciclo, não em separado.
- Aparecem na fatura do cliente junto com as linhas normais.
- No PDF: linhas do Clube Smart aparecem em verde.

---

## 7. Remessa Asaas

### Critério de inclusão
Uma linha entra na remessa Asaas se:
- O cliente está no ciclo processado.
- O valor total é > R$ 0,00 (zero não é enviado).
- O cliente está cadastrado no Asaas (identificado por CPF/CNPJ).
- A linha foi **marcada** pelo usuário na aba Importação (não descartada).

### Validações que impedem inclusão (erro — checkbox travado)
- Sem identificador (CPF/CNPJ ausente)
- Cliente não pertence ao ciclo
- Vencimento ausente ou já vencido
- Valor ausente ou zero
- Cliente repetido na planilha

### Validações que geram aviso (atenção — nasce desmarcado)
- Valor diferente do ciclo (diferença > R$ 0,01)
- Já tem boleto do Itaú no mês
- Já existe cobrança no Asaas no mês
- Cliente não cadastrado no Asaas

### Sandbox vs. Produção
- **Padrão:** modo sandbox (`asaas_sandbox_api_key`, URL `https://api-sandbox.asaas.com/v3`).
- **Produção:** requer usuário admin + ciclo em status APROVADO ou FECHADO + digitação explícita de `CRIAR COBRANÇAS EM PRODUÇÃO`.
- A chave de produção **nunca** é usada no modo sandbox.

### Idempotência
- `externalReference = "<id_smart>|<AAAA-MM>"` — repetir a mesma planilha não duplica cobranças.
- O sistema verifica cobranças existentes antes de criar.

### O que acontece após o envio
- Cobranças criadas no Asaas ficam com status inicial de acordo com a data de vencimento.
- A sincronização periódica (`asaas_sync`) atualiza os status no sistema: pago, vencido, cancelado etc.
- Execução em background: ~4 cobranças/segundo, retry automático em limite de taxa (429).
