# Troubleshooting — Boletos Itaú e Comissionamento

> Para cada problema: sintoma → causa → verificação → solução → prevenção.

---

## BOLETOS ITAÚ

---

### Problema: Dezembro não aparece no dropdown de ciclos

**Sintoma:** A aba Boletos Itaú mostra ciclos de outubro, novembro, mas não dezembro.

**Causa mais provável:** Regra fundamental do ciclo rolante — o **ciclo de dezembro corresponde a boletos com vencimento em JANEIRO**. Fórmula: `ciclo = mês do vencimento − 1 mês`. Boletos que vencem em janeiro/2027 ainda não foram importados.

**Como verificar:** Confirme que o extrato baixado cobre vencimentos de **janeiro de 2027** (não dezembro de 2026).

**Solução:**
1. Acesse o portal do Itaú Empresas.
2. Baixe o relatório de boletos com **vencimento em janeiro/2027**.
3. Na aba Boletos Itaú, selecione o mês **12 (dezembro)** e faça o upload do arquivo.
4. Após a importação, o ciclo "dezembro" aparecerá no dropdown.

**Prevenção:** Lembre-se da regra: para ver o ciclo X, baixar o extrato do mês X+1 no portal Itaú.

---

### Problema: Importação retorna erro de duplicata

**Sintoma:** Mensagem de erro ao importar o extrato, sugerindo que registros já existem.

**Causa mais provável:** O sistema usa upsert (`ON CONFLICT ON nosso_numero DO UPDATE`), então o erro não deveria ocorrer com importações normais. Se ocorrer, o arquivo pode estar com `nosso_numero` inválido ou em branco.

**Como verificar:** Abra o arquivo Excel e verifique a coluna "Nosso Número" — deve estar preenchida para todas as linhas.

**Solução:**
1. Verifique se o formato do arquivo é correto (13 colunas, sem coluna "Descrição").
2. Se alguma linha tiver "Nosso Número" vazio, exclua-a do arquivo antes de importar.
3. Reimporte o arquivo corrigido.

---

### Problema: Extrato importado no mês errado

**Sintoma:** Boletos aparecem no ciclo errado (ex.: boletos de dezembro foram para o ciclo novembro).

**Causa mais provável:** Na tela de importação, o mês selecionado não correspondia ao mês de vencimento dos boletos do arquivo.

**Como verificar:** Na aba Boletos Itaú, verifique os vencimentos dos boletos do ciclo errado.

**Solução:**
1. Entre em contato com o administrador do sistema para executar no banco:
   ```sql
   DELETE FROM itau_boletos
   WHERE EXTRACT(YEAR FROM data_vencimento) = <ano>
     AND EXTRACT(MONTH FROM data_vencimento) = <mês_errado>;
   ```
2. Reimporte o arquivo selecionando o mês correto.

**Prevenção:** Antes de importar, confirme que o mês selecionado na tela é o mês de **vencimento** dos boletos no arquivo — não o mês de competência.

---

### Problema: Status do boleto não atualizou após importação

**Sintoma:** Um boleto que foi pago ainda aparece como "em aberto" após importar o extrato.

**Causa mais provável:** O `nosso_numero` no arquivo importado não bate com o registrado no banco, impedindo o match.

**Como verificar:**
1. No arquivo Excel, localize o boleto pelo CNPJ e vencimento.
2. Anote o valor da coluna "Nosso Número".
3. Confirme com o admin se esse número está na tabela `itau_boletos`.

**Solução:**
1. Se o número não bater (ex.: tem zeros ou dígitos a mais), verifique o relatório no portal Itaú — baixe um formato diferente se disponível.
2. Se o número for mesmo diferente do banco, o administrador pode corrigir manualmente via SQL.

---

### Problema: PDF não reconhecido / vinculação falhou

**Sintoma:** Após subir o PDF do boleto, o sistema informa "sem correspondência" ou "ilegível".

**Causa mais provável (ilegível):** O PDF é uma imagem escaneada (não tem texto extraível). O sistema lê texto — PDFs que são fotos não funcionam.

**Causa mais provável (sem correspondência):** CNPJ, data de vencimento ou valor no PDF não coincidem com nenhum boleto em aberto no banco.

**Como verificar:** Abra o PDF em um leitor e tente selecionar o texto — se não selecionar nada, é imagem.

**Solução (PDF é imagem):** Use o vínculo manual:
1. Na aba Boletos Itaú, encontre o boleto pelo CNPJ e vencimento.
2. Use o botão de vínculo manual e faça o upload do PDF diretamente naquele boleto.

**Solução (sem correspondência):** Verifique se o boleto está importado no banco (ciclo correto). Se não estiver, importe o extrato primeiro.

**Prevenção:** Sempre baixe os PDFs diretamente do portal Itaú (texto nativo), nunca scaneados.

---

### Problema: PDF vinculado ao boleto errado

**Sintoma:** Um PDF aparece vinculado a um cliente/vencimento incorreto.

**Como verificar:** Na aba Boletos Itaú, compare o CNPJ e vencimento do PDF com o boleto onde está vinculado.

**Solução:**
1. Localize o boleto errado na aba.
2. Use o botão de desvincular (ícone de remoção) para remover o PDF.
3. Encontre o boleto correto e use o vínculo manual para associar o PDF.

---

### Problema: Portal Itaú não permite baixar no formato correto

**Sintoma:** O arquivo baixado tem colunas diferentes (ex.: tem coluna "Descrição") ou formato incompatível.

**Causa mais provável:** Relatório baixado na seção errada do portal, ou com filtros incorretos.

**Solução:**
1. No portal Itaú Empresas, acesse: **Cobrança → Relatórios → Boletos**.
2. Selecione o relatório de **posição de carteira** (não extrato de liquidação).
3. Exporte em formato **.xlsx** (Excel), não PDF.
4. Confirme que o arquivo tem 13 colunas: Nosso Número, Carteira, Pagador, CPF/CNPJ, Tipo, Seu Número, Data Emissão, Data Vencimento, Data Pagamento, Data Baixa, Valor Título, Valor Pago, Status.

---

### Problema: Boleto aparece como "pago" mas cliente diz que não pagou

**Sintoma:** No sistema o status é "paga", mas o cliente afirma que não efetuou o pagamento.

**Como verificar:**
1. No banco, verifique `data_pagamento` e `data_baixa` do boleto.
2. Confirme no portal do Itaú se o valor entrou na conta.
3. Verifique se foi um pagamento de outro cliente com CNPJ parecido.

**Solução:**
1. Se foi erro de importação (nosso_numero casou errado), corrija manualmente no banco.
2. Se o pagamento realmente entrou, confirme ao cliente e verifique se foi pagamento de terceiro.

---

## COMISSIONAMENTO

---

### Problema: Valor de comissão diferente do esperado

**Sintoma:** O valor calculado na tela difere do que o analista calculou manualmente.

**Como verificar (checklist em ordem):**
1. ☐ Extrato Itaú importado para o mês? (sem ele, Itaú some do "Recebido")
2. ☐ Meta configurada para o mês e vencimento? (meta zero = sem comissão)
3. ☐ Pagamentos dentro da janela correta? (vencimento + D+1; sábado/domingo estende até terça)
4. ☐ Pagamento antecipado? (antes do vencimento não conta)
5. ☐ Percentual configurado no `analyst_commission_config`?

**Solução:** Corrija o ponto que falhou no checklist acima.

---

### Problema: Analista não aparece na tela de comissionamento

**Sintoma:** Ao selecionar um mês, a tela mostra vazio ou falta um analista.

**Causa mais provável:** Não há ciclo de faturamento para o mês selecionado, ou não há boletos com o vencimento correspondente (10/15/20/25) naquele ciclo.

**Como verificar:** Confirme que existe um ciclo de faturamento aprovado/fechado para o mês.

**Solução:**
1. Se o ciclo não existir, processe o faturamento do mês.
2. Se o ciclo existir mas sem clientes com aquele vencimento, o mês realmente não tem dados.

---

### Problema: "Recebido" aparece zerado mesmo com pagamentos

**Sintoma:** A coluna "Recebido" mostra R$ 0,00 mesmo sabendo que clientes pagaram.

**Causa mais provável:** O extrato do Itaú não foi importado para o mês. Pagamentos do Itaú são a principal fonte do "Recebido no dia".

**Solução:**
1. Vá para a aba Boletos Itaú.
2. Importe o extrato do período correspondente.
3. Volte à tela de Comissionamento — os dados atualizam automaticamente (staleTime = 0).

---

### Problema: Meta aparece zerada

**Sintoma:** A coluna "Meta" mostra R$ 0,00 para todos os vencimentos.

**Causa mais provável:** A meta não foi configurada para o mês atual. O sistema herda o mês anterior se houver configuração; sem nenhum mês anterior configurado, mostra zero.

**Solução:**
1. Acesse Faturamento → Comissionamento de Analistas → Configurações.
2. Defina a meta (R$) e o percentual para cada vencimento (10/15/20/25) do mês.
3. Salve. A tela atualiza em seguida.

---

### Problema: Comissão em 0% mesmo com 95%+ de adimplência

**Sintoma:** O alcance mostra 97% mas a comissão calculada é R$ 0,00.

**Causa mais provável:** O percentual de comissão não foi configurado (separado da meta em R$). Mesmo atingindo a meta, sem percentual o cálculo resulta em zero.

**Solução:**
1. Acesse Configurações do Comissionamento.
2. Verifique o campo "Percentual" para o mês e vencimento afetado.
3. Preencha o percentual correto e salve.

**Observação:** A margem de 5% (meta considerada atingida a partir de 95%) é configurável em `system_settings.analistas_margem_meta_pct`. O padrão é 5.

---

### Problema: Dados desatualizados (recebido não reflete importação recente)

**Sintoma:** Importou o extrato Itaú mas o "Recebido" na tela de Comissionamento não mudou.

**Causa mais provável:** Cache do React Query. A consulta de comissionamento tem `staleTime: 0`, mas pode haver cache local do navegador.

**Solução:**
1. Feche e reabra a aba do Comissionamento (ou navegue para outro módulo e volte).
2. Se persistir, pressione **Ctrl+Shift+R** (ou Cmd+Shift+R no Mac) para recarregar sem cache.
3. Se ainda persistir, verifique se a importação do Itaú foi concluída com sucesso (sem mensagem de erro).

---

*Última atualização: 31/12/2026*
