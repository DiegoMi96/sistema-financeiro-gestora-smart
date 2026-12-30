# Comissionamento dos Analistas — Manual de Uso

> Para quem é: **Analistas de Contas a Receber** (ver resultado) e **Gestores/Admin** (configurar metas).
> Quando usar: a partir da semana 3 do mês, para acompanhar o desempenho de recebimentos.

---

## O que é o Comissionamento dos Analistas

O comissionamento mede quanto cada analista de Contas a Receber "recebeu no dia" de cada vencimento (10, 15, 20 ou 25 do mês) e calcula a comissão com base na meta configurada.

**Regra principal:** o pagamento conta como "recebido no dia" somente se chegar dentro da janela do vencimento (vencimento + 1 dia depois do próximo dia útil).

---

## 1. Ver o resultado do comissionamento

### Responsável: Analista

1. Acesse **Faturamento** → clique no **ciclo do mês atual**
2. No detalhe do ciclo, acesse a aba **Comissionamento**
3. Você verá uma tabela por dia de vencimento:

| Coluna | Significado |
|---|---|
| **Vencimento** | Dia do mês (10, 15, 20 ou 25) |
| **Faturado** | Total do ciclo para aquele vencimento (o que era para receber) |
| **Recebido** | Total efetivamente pago dentro da janela do dia |
| **Alcance** | Recebido ÷ Faturado (em %) |
| **Meta** | Valor mínimo para liberar a comissão |
| **Comissão** | Percentual × Recebido (só aparece se a meta foi atingida) |
| **Atingida** | Selo verde quando o alcance ≥ 95% da meta |

4. Abaixo da tabela: **Salário base** (bloco separado)

---

## 2. Regra da janela de pagamento

O "recebido no dia" considera apenas pagamentos dentro da janela:

| Vencimento | Janela aceita |
|---|---|
| Dia útil comum (ex: quarta 10) | Pago dia 10 ou 11 |
| Sábado (ex: sábado 10) | Pago sábado 10, domingo 11, segunda 12 ou terça 13 |
| Domingo (ex: domingo 25) | Pago domingo 25, segunda 26 ou terça 27 |

> Pagamentos antecipados (antes do vencimento) **não** contam no comissionamento — mas aparecem no Painel de Fluxo de Caixa.

> Feriados ainda não são considerados (sem calendário de feriados implementado).

---

## 3. Meta e margem de 5%

A meta é considerada **atingida a partir de 95%** do valor configurado.

**Exemplo:**
- Meta configurada: R$ 100.000
- Recebido: R$ 96.000 → **atingida** (96% ≥ 95%)
- Recebido: R$ 94.000 → **não atingida** (94% < 95%)

> A margem de 5% é configurável em Configurações do sistema (`analistas_margem_meta_pct`).

---

## 4. Atualização dos dados

A aba Comissionamento **sempre busca dados frescos** (não usa cache). Os dados mudam quando:
- Novo extrato do Itaú é importado
- Dados do Asaas são sincronizados
- Novo pagamento manual é registrado no dashboard

Após importar o extrato do Itaú, basta voltar para a aba Comissionamento — ela já mostrará os novos valores.

---

## 5. Configurar metas e percentuais (gestor/admin)

### Responsável: Gestor ou Admin

1. Acesse **Faturamento** → clique no ciclo do mês
2. Na aba **Comissionamento**, clique em **Configurar metas**
3. Para cada vencimento (10/15/20/25), configure:
   - **Percentual** (% sobre o valor recebido no dia)
   - **Meta** (valor mínimo em R$; use 0 para não exigir meta)
4. Clique em **Salvar**

> Meses sem configuração **herdam do mês anterior** — configure uma vez e só atualize quando mudar.

---

## 6. Qual vencimento é de qual boleto?

O sistema usa o **vencimento original** do boleto para agrupar (não o vencimento atual se houver renegociação):

- **Boletos Asaas:** usa `original_due_date` (data original antes de qualquer prorrogação)
- **Boletos Itaú:** usa a data de vencimento do extrato importado
- Boleto com vencimento deslocado 1 dia (ex: dia 16) conta no dia anterior (15)

---

## 7. Situações comuns

| Situação | Explicação |
|---|---|
| Recebido muito abaixo do esperado | Verifique se o extrato Itaú foi importado — sem ele os pagamentos do Itaú não entram |
| Cliente com vencimento mas sem valor no Recebido | Boleto não foi pago dentro da janela — ou foi pago antes/depois |
| "Meta: R$ 0" sem comissão | Meta 0 significa sem meta definida — sem meta, sem comissão |
| Vencimento não aparece na tabela | Nenhum boleto do ciclo tem esse vencimento |
| Dados desatualizados | A aba sempre busca ao entrar — se parecer antigo, saia e volte |

---

## 8. Fonte dos dados

O comissionamento cruza:
- Boletos do Asaas (sincronizados automaticamente)
- Boletos do Itaú (importados manualmente — ver [04_boletos_itau_manual.md](04_boletos_itau_manual.md))
- Sumários do ciclo de faturamento (clientes + vencimentos)

**Clientes sem vencimento no arquivo de Vencimentos** ficam sem `due_date` no ciclo → o comissionamento usa o vencimento do boleto do Asaas diretamente. Se um cliente não está em nenhum dos dois, não aparece.

---

## Veja também

- [01_ciclo_mensal.md](01_ciclo_mensal.md) — semana 3: quando olhar o comissionamento
- [04_boletos_itau_manual.md](04_boletos_itau_manual.md) — importar extrato (atualiza o comissionamento)
- [02_faturamento_manual.md](02_faturamento_manual.md) — onde fica a aba Comissionamento
