# Regras de Negócio — Comissionamento e Boletos Itaú

> Documento de decisões e critérios. Leia antes de alterar qualquer cálculo.

---

## PARTE A — Comissionamento de Analistas

### 1. Base de Cálculo

**O que entra:** valor **recebido** (não faturado). A comissão é calculada sobre o que efetivamente entrou no caixa dentro da janela de pagamento, não sobre o que foi cobrado.

**Separação por vencimento (10/15/20/25):** cada boleto tem uma data de vencimento original. O comissionamento agrupa por esse dia — não por cliente, não por CNPJ. Razão: um mesmo cliente pode ter boletos em dias diferentes e cada um tem uma meta de adimplência independente.

- Boletos Asaas: usa `COALESCE(original_due_date, due_date)` — o `original_due_date` é a data original do Asaas antes de qualquer negociação de vencimento. Se um boleto foi renegociado (ex: vencia dia 10 e foi para dia 25), ele ainda conta no dia 10 para o comissionamento.
- Boletos Itaú: usa `data_vencimento` diretamente (não há `original_due_date` no Itaú).
- Boleto com vencimento deslocado 1 dia (ex: dia 16) conta no dia anterior (15). Esse ajuste existe porque o banco pode emitir o boleto com 1 dia de deslocamento técnico.

**Fórmula de adimplência:**

```
Alcance (%) = Recebido no dia / Faturado × 100
```

Faturado = soma dos boletos do ciclo para aquele vencimento (clientes com vencimento mas sem boleto entram no Faturado com valor zero no Recebido).

---

### 2. Janela de Pagamento ("recebido no dia")

Só conta como "recebido no dia" o pagamento que chega **do vencimento até 1 dia depois do primeiro dia útil seguinte**.

| Situação do vencimento | Janela conta |
|---|---|
| Dia útil comum (ex: quarta-feira 10) | Dias 10 e 11 |
| Sábado (ex: sábado 10) | Dias 10 (sáb), 11 (dom), 12 (seg) e 13 (ter) |
| Domingo (ex: domingo 25) | Dias 25 (dom), 26 (seg) e 27 (ter) |
| Sexta-feira | Dias do vencimento e do dia seguinte apenas (segunda NÃO entra) |

**Feriados:** não há calendário de feriados implementado. Se o vencimento cair em feriado nacional, a janela não é ajustada automaticamente — o pagamento conta pelo dia literal do `payment_date` ou `data_pagamento`.

**Pagamento antecipado:** não conta. Pago antes do vencimento = fora da janela = não entra na base da comissão.

**Pagamento após a janela:** não conta para a comissão daquele vencimento. Pode entrar como "inadimplência recuperada", mas não na meta mensal.

---

### 3. Meta e Faixas

**O que é a meta:** valor em **R$** (não percentual). Configurado por mês e por vencimento (ex: meta de R$ 150.000 para o dia 15 de outubro/2026). Configuração na tabela `analyst_commission_config`.

**Regra dos 95%:** a meta é considerada atingida a partir de **95% do valor configurado**. Exemplo: meta R$ 100.000 → basta R$ 95.000. O gatilho é 95% por decisão operacional — absorve oscilações normais de caixa (atrasos de 1 dia, boletos em processamento) sem penalizar o analista por diferenças irrelevantes.

- Configurável sem deploy: `system_settings.analistas_margem_meta_pct` (padrão: 5; valor 0 = meta estrita 100%).

**Não há faixa progressiva:** se a meta é atingida, a comissão é `percentual × recebido`. Superar 100% não aumenta o percentual — é linear.

**Período de apuração:** mês calendário do ciclo selecionado. O cálculo é feito em tempo real (não há extrato gravado por mês). Mês sem configuração herda a configuração do mês anterior.

**Salário base:** exibido em bloco separado na tela. Não entra no cálculo da comissão variável — é informativo.

**Múltiplos analistas:** hoje o cálculo vale para todos os analistas (Brenda, Carlo, etc.) sem distinção de carteira. Próxima evolução prevista: percentuais diferenciados por analista com carteiras de clientes atribuídas.

---

### 4. Comissionamento de Vendedores / Comercial

Este é um **sistema separado** do comissionamento de analistas — acessível pelo menu "Comissionamento" (permissão `can_view_comissao`), hoje em protótipo estático em `comissionamento/`.

**Perfis e modelos:**

| Perfil | Modelo de cálculo |
|---|---|
| **Vendedor** | Volume (linhas × R$/faixa) + Ativação (valor ativado × %) + Desafio/Bateu-Levou + Equipamento + GPS − Frete + Bônus + Bônus de Célula |
| **Dealer** | Margem (mensalidade − preço base da operadora) + Bateu-Levou − cancelamento. Se tiver "Regra de Comissão" customizada, usa ela e ignora o modelo padrão |
| **Indicador** | R$ 2,00 flat por linha ativada no mês |
| **Projeto Especial** | Margem × taxa + Ativação × taxa − Cancelamento × taxa. Taxas definidas por parceiro |

**Regra fundamental (vale para todos):** "Bateu a faixa, levou o valor" — só a **faixa mais alta atingida** paga. Não é acumulativo entre faixas.

**Volume do Vendedor inclui parceiros vinculados:** o volume do vendedor soma as linhas dos Indicadores/Dealers/Projetos Especiais cujo campo "Comercial" do cadastro aponte para ele. Exemplo: Renato vendeu 4.386 linhas + Ione (dealer vinculada) 480 + Augusto (indicador vinculado) 160 = 5.026 total.

**Regra de preço por operadora (Projeto Especial e Dealer):** cada operadora (Vivo, Tim, Claro) tem um preço base configurado com vigência por data. A margem usa o preço vigente na data de ativação da linha — não o preço atual. Operadora sem preço = margem 0 (não usa mensalidade cheia como base).

**Dealers com Regra de Comissão customizada:**
- Ione Rastrek: fonte `volumePedidos` + defasagem de 1 mês + faixas com vigência (definidas até Dez/2026).
- HTL Hilario: fonte `somaAtivacao`, percentual fixo de 70%, cancelamento R$ 1,00/linha, ajuda de custo fixa de R$ 2.800/mês (só referência, não soma).

**Remuneração fixa de Diretor/Gestor:** valor de referência informativo apenas — **nunca soma no total calculado**. Sempre exibido em caixa separada com esse aviso.

**Aprovação do mês:** uma vez aprovado, os valores ficam travados em todos os perfis — nem edição manual, nem reprocessamento conseguem sobrescrever. Desaprovar é ação administrativa.

---

## PARTE B — Boletos Itaú

### 5. Conceito de Ciclo Rolante (REGRA FUNDAMENTAL)

> **O ciclo de dezembro corresponde a boletos com vencimento em JANEIRO.**

**Fórmula:**
```
Ciclo = mês do vencimento − 1 mês
```

Código:
```python
CICLO_SQL = "to_char(i.data_vencimento - interval '1 month', 'YYYY-MM')"
```

**Por que existe essa lógica:** o ciclo de faturamento acontece antes do vencimento. O faturamento de dezembro é processado em dezembro para ser cobrado em janeiro. Portanto, o boleto gerado no ciclo de dezembro tem vencimento em janeiro.

**Consequências práticas:**

| Você quer ver | Extrato do Itaú deve cobrir |
|---|---|
| Ciclo dezembro/2026 | Vencimentos de janeiro/2027 |
| Ciclo novembro/2026 | Vencimentos de dezembro/2026 |
| Ciclo outubro/2026 | Vencimentos de novembro/2026 |

**Erro comum:** baixar o extrato de dezembro do portal Itaú esperando ver o ciclo de dezembro — isso mostra o ciclo de **novembro**. Para o ciclo de dezembro, é preciso o extrato de janeiro/2027.

---

### 6. Importação do Extrato

**Formato obrigatório do arquivo:**
- 13 colunas exatas (sem a coluna "Descrição")
- Coluna "Seu Número": pode vir vazia — normal nos relatórios padrão do Itaú
- Coluna **"Nosso Número"**: identificador único do boleto no sistema. É o campo-chave para upsert.
- Período do arquivo: o extrato pode cobrir múltiplos meses de vencimento

**Regra de upsert (não duplica):** ao importar o mesmo arquivo duas vezes, ou importar um arquivo novo que contém boletos já existentes, o sistema usa `ON CONFLICT (nosso_numero) DO UPDATE`. O boleto existente é **atualizado** (status, pagamento, etc.), não duplicado. Isso permite reimportar o extrato do mês sem risco.

**Escopo do DELETE antes do upsert:** antes de inserir os novos registros, o sistema deleta apenas os boletos do mesmo mês de vencimento que está sendo importado. Não deleta boletos de outros meses. Razão: um arquivo de extrato pode cobrir vários meses; delegar o DELETE por mês de vencimento garante que apenas os dados do período atual sejam substituídos.

**Quando importar:** início do mês, após baixar o relatório no portal Itaú. Para o ciclo vigente, baixar o extrato que cobre os vencimentos do próximo mês.

---

### 7. Vinculação de PDF

O sistema vincula um PDF de boleto ao registro na tabela `itau_boletos` usando três critérios de match:

1. **CNPJ/CPF do pagador** — extraído do texto do PDF, encontrado nos dígitos do pagador cadastrado
2. **Data de vencimento** — data extraída do PDF deve bater com `data_vencimento` do boleto
3. **Valor** — valor extraído do PDF deve bater com `valor_titulo` (tolerância: R$ 0,01)
4. **Nosso Número** (desempate) — quando mais de um boleto passa nos 3 critérios acima, o número do boleto (3–4 dígitos) desempata

**Fluxo:** o sistema sempre mostra o resultado **antes** de gravar (modo "analisar"). O analista confirma cada vínculo. Nada é gravado automaticamente sem confirmação.

**Estados de vínculo:**

| Estado | O que significa |
|---|---|
| `ok` | Um boleto encaixou nos 3 critérios |
| `ambiguo` | Mais de um boleto passa nos critérios e o Nosso Número não desempatou |
| `sem_correspondencia` | Nenhum boleto aberto encaixou |
| `ilegivel` | PDF sem texto (imagem/escaneado) |
| `divergente` | Dados batem mas há discrepância (ex: CNPJ ok, data ok, valor diferente) |

**PDF como imagem (ilegível):** o sistema não consegue extrair texto de PDFs escaneados ou gerados como imagem (sem camada de texto). Nesses casos o status é `ilegivel` e o vínculo deve ser feito manualmente. Não existe OCR no sistema.

**Vínculo manual:** quando o sistema não consegue vincular automaticamente (ambíguo, sem correspondência, ilegível), o analista pode vincular manualmente na aba Boletos Itaú — selecionando o PDF e o boleto correspondente. Deve ser feito com cautela: o sistema não valida os dados no vínculo manual.

**Segurança:** PDFs são lidos apenas como texto — nunca renderizados ou executados. Limites: 2 MB por PDF, 60 MB por ZIP, 600 arquivos por upload, 6 páginas por boleto.
