# Manual Operacional — Boletos Itaú

## Objetivo

Importar o extrato de boletos do Itaú, vincular PDFs dos boletos e acompanhar a carteira de cobrança bancária.

---

## Quando usar

- Todo mês, após a data de cada vencimento (10, 15, 20 e 25): importar o extrato do Itaú para registrar pagamentos
- Quando precisar vincular o PDF de um boleto a um cliente
- Para verificar o status de pagamento de boletos bancários

---

## Conceito — Ciclo rolante no Itaú

Os boletos Itaú seguem o mesmo ciclo rolante do sistema:

- **Ciclo de dezembro/2026** → boletos com **vencimento em janeiro/2027**
- Para ver o ciclo de dezembro no sistema, é preciso importar um extrato que cubra datas de janeiro/2027

Portanto, ao baixar o extrato no portal do Itaú, certifique-se de que o período cobre os **vencimentos** do ciclo desejado, não o mês de emissão.

---

## Passo a passo — Baixar o extrato no portal Itaú

1. Acesse o internet banking do Itaú (conta da Gestora Smart)
2. Vá em **Cobranças → Extrato de boletos**
3. Selecione o **período** que cobre os vencimentos do ciclo desejado (ex: 01/01/2027 a 31/01/2027 para o ciclo de dezembro/2026)
4. Escolha o formato de exportação compatível (relatório com colunas padrão)
5. Baixe o arquivo

> O extrato deve ter 13 colunas, incluindo: Nosso Número, Valor, Data de Vencimento, Data de Pagamento e Situação.

---

## Passo a passo — Importar o extrato no sistema

1. No menu lateral, acesse **Faturamento → Cobrança → Boletos Itaú** (ou acesse pelo Painel do Analista)
2. Clique em **Importar extrato**
3. Selecione o arquivo baixado do portal Itaú
4. Clique em **Enviar**
5. O sistema processa o arquivo e exibe um resumo:
   - Boletos inseridos (novos)
   - Boletos atualizados (pagamento registrado)
   - Erros (se houver)
6. Confira o resumo e feche o modal

> Importar o mesmo arquivo novamente é seguro — o sistema usa **upsert** (atualiza sem duplicar).

---

## Passo a passo — Verificar boletos por ciclo

1. Acesse **Cobrança → Boletos Itaú**
2. Use o seletor de **Ciclo** para escolher o mês de referência
3. A lista mostra todos os boletos do ciclo com:
   - Número do boleto (Nosso Número)
   - Cliente
   - Valor
   - Vencimento
   - Status (Em aberto / Pago / Vencido)
4. Use a busca para localizar um cliente específico

---

## Passo a passo — Vincular PDF de um boleto

1. Na lista de boletos, localize o boleto desejado
2. Clique no botão **Vincular PDF** (ícone de clipe ou upload)
3. Selecione o arquivo PDF do boleto
4. Clique em **Enviar**
5. O PDF fica disponível para download e para envio pela régua de cobrança

> O PDF vinculado é o que a régua de cobrança envia por e-mail para o cliente.

---

## Troubleshooting

| Problema | Causa provável | Solução |
|---|---|---|
| Ciclo de dezembro não aparece no seletor | Nenhum boleto com vencimento em janeiro foi importado | Baixar extrato do Itaú cobrindo janeiro e importar |
| Boleto pago não aparece como pago | Extrato desatualizado | Baixar extrato mais recente e reimportar |
| Erro ao importar — colunas não reconhecidas | Formato do extrato diferente do esperado | Verificar se o relatório tem as 13 colunas padrão; acionar TI se necessário |
| "Nosso Número" vazio em alguns boletos | Campo ausente no extrato do Itaú | Verificar o relatório no portal Itaú (pode ser necessário outro tipo de exportação) |
| Upload trava ou demora muito | Arquivo muito grande | Dividir o extrato por período menor e importar em partes |
| Comissionamento não atualizou após import | Cache da tela | Recarregar a página (F5) — o sistema invalida o cache automaticamente |

---

## Notas importantes

- O campo **Ciclo** exibido para cada boleto é calculado automaticamente: boleto com vencimento em janeiro → ciclo de dezembro (mês anterior ao vencimento)
- O campo **Nº Boleto** exibe o Nosso Número do Itaú — é único por boleto e usado como identificador no sistema
- Após a importação, o comissionamento dos analistas é atualizado automaticamente (recebido no dia)
- O extrato deve cobrir o mês de **vencimento** dos boletos, não o mês de emissão ou faturamento
