# Manual Operacional — Faturamento

## Objetivo

Processar, revisar e aprovar o ciclo de faturamento mensal, que calcula o valor de cada SIM card com base nos arquivos enviados pelas operadoras e na base de clientes.

---

## Quando usar

- Todo mês, entre os dias 8 e 10, quando os 7 arquivos do mês já estiverem prontos

---

## Arquivos necessários

Antes de começar, tenha em mãos os 7 arquivos:

| Nº | Nome | O que contém |
|---|---|---|
| 1 | Base crua | Inventário de SIM cards com status, operadora e plano |
| 2 | Cancelamentos | Linhas canceladas no mês com data |
| 3 | Fretes | Pedidos de frete do mês com valor e categoria (simcard/software/hardware) |
| 4 | Vencimentos | Dia de vencimento por cliente (10/15/20/25) |
| 5 | Atenção | Clientes com regras especiais (cancelamento proporcional, ativação, descontos) |
| 6 | SMS | Consumo de SMS por SIM card |
| 7 | Mensageria | Cobranças de mensageria (R$ 9,90 por entrada) |

---

## Passo a passo — Processar novo ciclo

1. No menu lateral, acesse **Faturamento**
2. Clique em **+ Novo Faturamento**
3. Preencha:
   - **Mês de referência** (ex: dezembro/2026)
   - **Data início** e **Data término** do ciclo (padrão: 1º ao último dia do mês)
4. Faça o upload dos 7 arquivos nos campos correspondentes
5. Clique em **Processar**
6. Aguarde o processamento (pode levar alguns minutos para ~692k linhas)
7. O ciclo aparece na lista com status **RASCUNHO**

---

## Passo a passo — Revisar o ciclo

1. Clique no ciclo para abrir o detalhe
2. Confira o **Resumo por Status** (aba Breakdown):
   - Quantas linhas Ativo / Pré-ativo / Suspenso / Cancelamento
   - Total faturado por status
3. Se algum número parecer errado, verifique os arquivos de entrada
4. Para ajustar um cliente específico:
   - Acesse a aba **Clientes**, busque o cliente pelo ID Smart
   - Clique no cliente para ver as linhas individuais
   - Se necessário, crie um **Ajuste Manual** na aba Ajustes
5. Para ajustar regras gerais (ex: adicionar cliente à aba Atenção):
   - Acesse a aba **Atenção** e edite as regras
   - **Reprocesse o ciclo** para aplicar as mudanças (botão Reprocessar — só disponível em RASCUNHO)

---

## Passo a passo — Aprovar o ciclo

1. No detalhe do ciclo (status RASCUNHO ou REVISAO), clique em **Aprovar**
2. Confirme a aprovação
3. O ciclo passa para **APROVADO** — aparece um banner com links para:
   - **Remessa Asaas** (CSV para cobrança)
   - **Excel** (relatório completo)
4. Após aprovação, o ciclo não pode mais ser reprocessado

---

## Passo a passo — Exportar relatórios

### Excel do ciclo
1. No detalhe do ciclo aprovado, clique em **Exportar Excel**
2. O arquivo baixado contém 2 abas:
   - **Boletos por cliente:** totais de mensalidade, ativação, excedente, multa, SMS, frete, mensageria
   - **Resumo por Status:** contagem e valores por status de linha

### Remessa Asaas (CSV)
1. Na aba **Importação** do ciclo aprovado:
   - Faça upload da planilha no modelo do Asaas
   - Marque/desmarque os clientes
   - Clique em **Remessa Asaas** para baixar o arquivo filtrado
2. Ou acesse diretamente o link "Remessa Asaas" do banner de aprovação

---

## Ajustes manuais

Ajustes servem para corrigir valores de um cliente específico sem reprocessar o ciclo inteiro.

1. Na aba **Ajustes** do ciclo, clique em **+ Novo Ajuste**
2. Busque o cliente pelo ID Smart
3. Escolha o **componente** a ajustar (mensalidade, ativação, excedente, multa, etc.)
4. Informe o **valor do ajuste** (negativo = desconto, positivo = acréscimo)
5. Adicione a **justificativa**
6. Salve — o ajuste fica com status **Pendente** até ser aprovado por um gestor
7. Um gestor acessa Ajustes → clica no ajuste → **Aprovar** ou **Rejeitar**

> **Atenção:** todo ajuste remove ou adiciona **100% do componente** informado, não é proporcional.

---

## Troubleshooting

| Problema | Causa provável | Solução |
|---|---|---|
| Processamento falha com erro | Arquivo faltando ou formato errado | Verifique se todos os 7 arquivos foram enviados no formato correto |
| Total de um cliente está errado | Dados da base crua incorretos | Verifique o arquivo de base e reprocesse (ciclo em RASCUNHO) |
| Ativação calculada errada | Data de ativação fora da janela do ciclo | Verifique a aba Atenção e as datas do ciclo |
| Ciclo não aparece na lista | Processamento ainda em andamento | Aguarde e atualize a página |
| Não consigo reprocessar | Ciclo já está APROVADO | Não é possível reprocessar — crie ajuste manual se necessário |
| Ajuste não aparece no total | Ajuste ainda pendente de aprovação | Um gestor precisa aprovar na aba Ajustes |

---

## Status do ciclo

| Status | Significado | O que pode fazer |
|---|---|---|
| RASCUNHO | Processado, aguardando revisão | Reprocessar, criar ajustes, aprovar |
| REVISAO | Em revisão pelo gestor | Criar ajustes, aprovar |
| APROVADO | Aprovado e fechado | Exportar, criar ajustes (ainda possível) |
| FECHADO | Ciclo completamente encerrado | Apenas visualizar |
