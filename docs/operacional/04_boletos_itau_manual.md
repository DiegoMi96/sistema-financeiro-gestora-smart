# Boletos Itaú — Manual de Importação

> Para quem é: **Analistas de Contas a Receber** e **Miranda**.
> Quando usar: mensalmente (ou quando chegar um novo arquivo do Itaú) para importar o extrato de boletos.

---

## O que é esta função

A tela de **Comunicação de Cobrança → Itaú Boletos** (aba da seção de cobrança) permite importar os extratos de boletos do Itaú. Após a importação, o sistema:
- Registra os pagamentos recebidos
- Atualiza o comissionamento dos analistas (invalidação automática do cache)
- Permite que a régua de cobrança use os dados do Itaú (extrato válido por até 3 dias)

---

## 1. Baixar o extrato no Itaú

Antes de importar, você precisa do arquivo gerado pelo internet banking do Itaú:

1. Acesse o internet banking do Itaú (gerente de conta ou portal de cobranças)
2. Exporte o relatório de boletos do período desejado
3. O arquivo vem com 13 colunas padrão, incluindo:
   - Nosso Número (= número do boleto no sistema)
   - Data de vencimento
   - Valor
   - Data de pagamento (se pago)
   - Status

> ⚠️ **Ciclo de dezembro**: os boletos do ciclo de dezembro têm **vencimento em janeiro**. Para ver o ciclo de dezembro no sistema, você precisa de um extrato que inclua boletos com vencimento em janeiro.

---

## 2. Importar o arquivo

1. Acesse **Comunicação de Cobrança**
2. Clique na aba **Itaú Boletos**
3. Selecione o **Ciclo** de referência no seletor (ex: "Dezembro 2026")
   - O ciclo no seletor corresponde ao **mês de competência do faturamento**, não ao mês de vencimento
4. Clique em **Selecionar arquivo** e escolha o arquivo baixado do Itaú
5. Clique em **Importar**

O sistema faz o processamento e exibe:
- Quantidade de boletos importados
- Quantidade de boletos atualizados (já existiam, foram atualizados)
- Erros, se houver

---

## 3. O que acontece após a importação

- Os boletos aparecem na aba com as colunas: Nº Boleto, Nosso Número, Cliente, Vencimento, Valor, Status, Data Pagamento
- O comissionamento dos analistas é atualizado automaticamente (recalcula "recebido no dia")
- A régua de cobrança passa a usar os novos dados (válidos por 3 dias)
- Importar o mesmo arquivo novamente **não duplica** (upsert por Nosso Número)

---

## 4. Subir PDFs dos boletos

Além do extrato, você pode subir os PDFs individuais dos boletos para disponibilizá-los na régua de cobrança (enviados como anexo nos e-mails):

1. Na aba **Itaú Boletos**, selecione o ciclo
2. Clique em **Subir PDFs**
3. Selecione os arquivos PDF (pode ser vários de uma vez)
4. Aguarde o upload

Os PDFs ficam associados ao boleto pelo Nosso Número.

---

## 5. Verificar os boletos importados

Após a importação, você pode:

1. **Buscar por cliente**: use a barra de busca para filtrar por nome ou CNPJ
2. **Filtrar por status**: Pago / Em aberto / Vencido
3. **Verificar a data de pagamento**: boletos pagos mostram a data

---

## 6. Situações comuns

| Situação | Explicação e solução |
|---|---|
| Ciclo de dezembro não aparece no seletor | Boletos do ciclo de dezembro vencem em janeiro — baixe um extrato que inclua vencimentos de janeiro e importe com o ciclo = Dezembro |
| Boleto importado mas sem data de pagamento | O boleto está em aberto (não foi pago ainda) — normal |
| Importação com erros | Verifique se o arquivo está no formato correto (13 colunas padrão do Itaú) |
| Dados do Itaú "desatualizados" na régua | Importe um extrato novo — a régua para de usar os dados depois de 3 dias |
| Comissionamento não atualizou após importação | Aguarde alguns segundos e recarregue a aba Comissionamento |

---

## 7. Glossário

| Termo | Significado |
|---|---|
| **Nosso Número** | Código único do boleto no sistema da Gestora Smart (chave de identificação) |
| **Ciclo** | Mês de competência do faturamento (ex: Dezembro = boletos que cobram os SIM cards de dezembro, com vencimento em janeiro) |
| **Upsert** | Importar sem duplicar — se o boleto já existe, atualiza; se não existe, cria |
| **Extrato válido** | O Itaú precisa ter sido importado nos últimos 3 dias para a régua usar seus dados |

---

## Veja também

- [01_ciclo_mensal.md](01_ciclo_mensal.md) — ritmo mensal e quando importar
- [03_cobranca_manual.md](03_cobranca_manual.md) — como a régua usa os dados do Itaú
- [05_comissionamento_manual.md](05_comissionamento_manual.md) — como o comissionamento usa os dados do Itaú
