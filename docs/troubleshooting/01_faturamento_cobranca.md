# Troubleshooting — Faturamento e Cobrança

> Para cada problema: sintoma → causa → como verificar → solução → prevenção.
> Em caso de dúvida sobre uma regra de negócio, consulte `docs/regras/`.

---

## FATURAMENTO

---

### Problema 1: Ciclo travado em status ERRO

**Sintoma:** o ciclo aparece na lista como `ERRO` e não avança nem pode ser aprovado.

**Causa mais provável:** falha no processamento de um dos 7 arquivos de entrada (formato inesperado, coluna faltando, encoding errado) ou erro de banco durante o processamento.

**Como verificar:**
1. No servidor, execute: `docker compose logs backend --tail=100 | grep -i "erro\|exception\|traceback"`
2. Acesse `GET /billing/cycles/{id}` — o campo `error_message` traz o resumo do erro.
3. Verifique se todos os 7 arquivos foram enviados no upload (base crua, cancelamentos, fretes, vencimentos, atenção, SMS, mensageria).

**Solução:**
1. Corrija o arquivo com problema (veja os formatos aceitos em `docs/regras/01_faturamento_regras.md` §2).
2. Delete o ciclo com erro: `DELETE /billing/cycles/{id}` (só funciona em RASCUNHO ou ERRO).
3. Reprocesse: `POST /billing/cycles/process` com os 7 arquivos corretos.
4. Reprocessar apaga ajustes automáticos antigos do ciclo — isso é esperado (evita duplicar descontos da aba Atenção).

**Prevenção:** antes do upload, abra cada arquivo e confirme que as colunas esperadas existem e estão sem caracteres especiais no cabeçalho.

---

### Problema 2: Valor calculado diferente do esperado

**Sintoma:** o total de um cliente no sistema difere do valor na planilha manual ou do boleto do Asaas.

**Causa mais provável:** diferença de proporcional (status no meio do mês), arredondamento, exclusão de CNPJ, ou cliente na aba Atenção com regra que sobrescreve o cálculo padrão.

**Como verificar:**
1. `GET /billing/cycles/{id}/clients/{id_smart}/lines` — veja cada linha e o status aplicado.
2. Compare o campo `dias` com o esperado (veja tabela de regras de status em `docs/regras/01_faturamento_regras.md` §1).
3. Verifique se o CNPJ está em `CNPJ_EXCLUIDOS` ou se o nome começa com `ANUIDADE` (são ignorados).
4. Verifique se o cliente está na aba Atenção (`GET /attention?id_smart=...`): a regra de Atenção prevalece sobre o cálculo padrão.
5. Verifique se o cliente tem o motivo `sem_arredondamento` na Atenção — nesse caso usa `round(2)` em vez de `ROUNDUP`.

**Solução:** se o cálculo estiver errado, crie um ajuste manual na aba Ajustes do ciclo. Se for erro sistemático (regra errada), corrija a aba Atenção e reprocesse o ciclo (enquanto ainda em RASCUNHO/REVISAO).

**Prevenção:** antes de aprovar o ciclo, use a aba Breakdown para conferir os totais por status.

---

### Problema 3: Cliente aparece com R$0 no ciclo

**Sintoma:** um cliente está na planilha mas aparece com valor R$0 ou não aparece na lista de clientes do ciclo.

**Causa mais provável:**
- Todas as linhas do cliente estão com status `Pré-ativo` (não fatura).
- O cliente foi cancelado antes do início do período e o proporcional zerou.
- O CNPJ está na lista `CNPJ_EXCLUIDOS` ou o nome começa com `ANUIDADE`.
- O cliente está na aba Atenção com desconto de 100%.

**Como verificar:**
1. `GET /billing/cycles/{id}/clients/{id_smart}/lines` — veja o status de cada linha.
2. Confirme que o `id_smart` está correto (busca com espaço ou diferença de maiúsculas pode não encontrar).
3. Cheque `CNPJ_EXCLUIDOS` em Configurações → Sistema.

**Solução:** se o cliente deveria faturar, verifique o arquivo de base crua (status das linhas) e reprocesse o ciclo com o arquivo corrigido.

---

### Problema 4: Upload de arquivo rejeitado

**Sintoma:** ao criar um novo ciclo, o sistema rejeita um ou mais arquivos com mensagem de erro.

**Causa mais provável:** arquivo com formato incorreto (separador errado, encoding não UTF-8, colunas fora de ordem ou com nome diferente do esperado), ou arquivo vazio.

**Como verificar:** leia a mensagem de erro retornada pelo endpoint. Ela indica qual arquivo e qual coluna causou o problema.

**Solução:**
1. Abra o arquivo no Excel e salve como `.xlsx` (não `.xls`, não `.csv`).
2. Confirme que o cabeçalho está na primeira linha e sem linhas em branco acima.
3. Não renomeie colunas — os nomes são lidos exatamente como estão no modelo.
4. Arquivos com encoding `Latin-1` (Windows) podem falhar — salve como UTF-8 se for CSV.

**Prevenção:** sempre use o modelo de planilha padrão de cada arquivo. Mantenha uma cópia do modelo em `docs/modelos/`.

---

### Problema 5: Remessa Asaas gerada mas cobranças não criadas

**Sintoma:** o botão "Gerar planilha" funcionou, mas ao clicar em "Criar cobranças no Asaas" nada acontece ou aparece erro.

**Causa mais provável:**
- Sistema está em modo **sandbox** e a chave do sandbox não foi configurada.
- Tentativa de criar em produção sem os requisitos: usuário admin, ciclo APROVADO/FECHADO, confirmação digitada.
- Cobranças já existem no Asaas com o mesmo `externalReference` (idempotência — não é erro, é proteção).

**Como verificar:**
1. Configurações → Integrações → Asaas: verifique se a chave do sandbox (`$aact_hmlg_...`) está preenchida.
2. Verifique o campo `asaas_criar_modo` em `system_settings` — `sandbox` ou `producao`.
3. Na aba Importação, o painel de progresso mostra quantas foram criadas, quantas já existiam e quantas falharam.

**Solução:**
- Para sandbox: preencha a chave em Configurações.
- Para produção: confirme que o ciclo está APROVADO, que você é admin, e que digitou exatamente `CRIAR COBRANÇAS EM PRODUÇÃO` no campo de confirmação.
- Para cobranças já existentes: use "Baixar erros (CSV)" para ver o detalhe; cobranças já existentes não são duplicadas.

---

### Problema 6: Ajuste não refletido no total do cliente

**Sintoma:** criou um ajuste para um cliente mas o total do ciclo não mudou.

**Causa mais provável:** o ajuste ainda está pendente de aprovação ou foi rejeitado. Ajustes precisam de aprovação de um gestor/admin antes de impactar o total.

**Como verificar:**
1. Aba Ajustes do ciclo → veja o status do ajuste (`pendente`, `aprovado`, `rejeitado`).
2. Se aprovado, verifique se o campo `client_id` foi preenchido corretamente (bug conhecido: `NotNullViolation` em ajustes criados por certos fluxos — veja CLAUDE.md).

**Solução:**
1. Se pendente: peça a um gestor/admin que aprove.
2. Se o total ainda não atualizou após aprovação, recarregue a página (os totais de cliente são calculados na hora).

---

### Problema 7: Ciclo duplicado (dois ciclos para o mesmo mês)

**Sintoma:** aparecem dois ciclos para o mesmo mês/ano na lista.

**Causa mais provável:** o ciclo foi processado duas vezes (clique duplo, re-upload acidental).

**Como verificar:** `GET /billing/cycles` — filtre por mês/ano e veja se há dois registros.

**Solução:**
1. Identifique qual dos dois é o correto (compare totais, datas de criação).
2. Delete o duplicado: `DELETE /billing/cycles/{id}` (só funciona em RASCUNHO ou REVISAO).
3. Se ambos estiverem em APROVADO, entre em contato com o administrador — não é possível deletar ciclos aprovados pela interface.

**Prevenção:** aguarde o processamento terminar antes de fechar a tela. Um spinner ativo indica que o processamento está em andamento.

---

### Problema 8: Aba Importação não reconhece o arquivo da planilha

**Sintoma:** ao subir a planilha na aba Importação, o sistema diz que o formato é inválido ou não encontra os dados.

**Causa mais provável:** a planilha não está no modelo correto do Asaas (`Importacao_Cobrancas_ASAAS_v4_ID+CPF-CNPJ.xlsx`) ou o cabeçalho não está na linha esperada.

**Como verificar:** o sistema espera que o cabeçalho comece com a célula "Identificador único do CLIENTE…". Se a linha não existir, o arquivo é rejeitado.

**Solução:**
1. Use exatamente o modelo `Importacao_Cobrancas_ASAAS_v4_ID+CPF-CNPJ.xlsx`.
2. Não adicione nem remova linhas antes do cabeçalho.
3. Não renomeie colunas.
4. Se exportou do sistema e modificou externamente, re-exporte do sistema.

---

## COBRANÇA

---

### Problema 9: E-mail não sai para o cliente

**Sintoma:** item na fila foi aprovado mas o e-mail não chegou ao cliente.

**Causa mais provável (checar em ordem):**
1. Chave geral `regua_envio_ativo` está desligada.
2. Modo teste ligado (`regua_modo_teste = 1`) — e-mails vão para o endereço de teste, não para o cliente.
3. Envio fora da janela de horário (09:00–18:00, dias úteis).
4. Limite diário de e-mails atingido (`regua_limite_diario`).
5. Endereço do cliente está na lista de e-mails inválidos (`cobranca_emails_invalidos`).
6. SMTP não configurado ou com credenciais inválidas.

**Como verificar:**
1. Configurações → Cobrança: verifique `regua_envio_ativo`, `regua_modo_teste` e o endereço de teste.
2. Aba E-mails devolvidos: verifique se o endereço do cliente está bloqueado.
3. Logs do backend: `docker compose logs backend --tail=200 | grep -i "smtp\|email\|cobranca"`
4. `GET /cobranca/configuracao` — retorna todas as chaves relevantes.

**Solução:**
1. Ligue `regua_envio_ativo` em Configurações.
2. Desligue o modo teste se quiser que os e-mails vão para os clientes.
3. Se o endereço está bloqueado por bounce, corrija o e-mail cadastrado e libere na aba E-mails devolvidos.
4. Revalide as credenciais SMTP em Configurações → Cobrança.

---

### Problema 10: WhatsApp parado (disjuntor ativo)

**Sintoma:** nenhuma mensagem WhatsApp está saindo; na aba Configuração aparece aviso de disjuntor ativo.

**Causa mais provável:** o disjuntor ativou automaticamente por: 3 falhas consecutivas, ≥30% de falha de entrega nas últimas 20 mensagens, ou canal restrito/desativado na Umbler.

**Como verificar:**
1. Configurações → Cobrança: verifique `whatsapp_pausado_motivo` — o campo descreve o motivo da pausa.
2. Painel da Umbler Talk: verifique se o número está ativo e sem restrições.
3. Logs: `docker compose logs backend | grep -i "disjuntor\|whatsapp\|umbler"`

**Solução:**
1. Acesse o painel da Umbler e resolva qualquer restrição no canal.
2. Somente um **admin** pode religar o canal no sistema: Configurações → Cobrança → Religar WhatsApp.
3. Monitore as primeiras mensagens após religar para confirmar que as entregas estão funcionando.

**Prevenção:** não ultrapasse os limites configurados (`whatsapp_limite_5min = 100`, `whatsapp_limite_diario`). Não envie conteúdo que possa gerar denúncias em massa.

---

### Problema 11: Fila está vazia mas tem boletos vencidos

**Sintoma:** a aba Fila não mostra itens, mas há clientes com boletos em aberto e vencidos.

**Causa mais provável:** a geração automática da fila está desligada (`regua_geracao_automatica = 0`) e ninguém gerou manualmente.

**Como verificar:**
1. Configurações → Cobrança: verifique `regua_geracao_automatica`.
2. `GET /cobranca/fila` — se vazio, confirme que a geração foi solicitada.
3. Verifique se os boletos do Itaú foram importados recentemente (a régua exige importação ≤3 dias para usar o Itaú como fonte).

**Solução:**
1. `POST /cobranca/gerar` — gera a fila manualmente (aguarde 10 segundos entre tentativas, há cooldown).
2. Se a geração automática estiver desligada propositalmente (modo seguro inicial), ligue-a em Configurações quando estiver pronto para operar.

---

### Problema 12: Cliente recebeu e-mail mesmo estando pausado

**Sintoma:** um cliente que deveria estar pausado recebeu e-mail de cobrança.

**Causa mais provável:** a pausa foi registrada DEPOIS que o item já estava aprovado na fila e o envio ocorreu antes da pausa ser efetivada. Ou a pausa expirou e não foi renovada.

**Como verificar:**
1. Aba Pausas: verifique se a pausa do cliente está ativa e a data de expiração.
2. Aba Fila: veja o `status` do item enviado e a data/hora do envio vs. a data da pausa.
3. `cobranca_pausas`: confirme que `ativo = true` e `validade` é futura.

**Solução:** o e-mail já foi enviado e não há como desfazer. Registre internamente o ocorrido. Para evitar repetição, renove a pausa imediatamente.

**Prevenção:** pause o cliente ANTES de aprovar os itens da fila. A cada aprovação o sistema reconfere se o cliente está pausado, mas há uma janela pequena de risco entre a aprovação e o envio.

---

### Problema 13: E-mail voltou (bounce) mas endereço está correto

**Sintoma:** o endereço aparece na aba E-mails devolvidos, mas o e-mail é válido e o cliente confirma que recebe normalmente.

**Causa mais provável:** bounce temporário (caixa cheia, servidor indisponível momentaneamente) — código 4.x — que foi tratado como permanente, ou o servidor do cliente gerou um bounce com código 5.x indevido.

**Como verificar:**
1. Aba E-mails devolvidos: veja o código de erro do bounce (5.1.x = endereço inválido; 5.2.2 = caixa cheia; 5.7.x = política do servidor).
2. Apenas bounces 5.1.x invalidam permanentemente o endereço. Os demais são soft bounces e podem ser liberados.

**Solução:**
1. Aba E-mails devolvidos → botão Liberar endereço.
2. Se o endereço for realmente válido, peça ao cliente para verificar filtros de spam ou adicionar `financeiro@gestorasmart.com.br` à lista de remetentes confiáveis.
3. Se o problema persistir, considere um teste de envio manual fora do sistema para confirmar a entregabilidade.

---

### Problema 14: E-mail enviado para o cliente errado

**Sintoma:** um cliente recebeu e-mail que deveria ser de outro cliente.

**Causa mais provável:** e-mail cadastrado incorretamente no perfil do cliente, ou a régua leu o e-mail de outro campo.

**Como verificar:**
1. `GET /clients/{id_smart}` — confirme o e-mail cadastrado.
2. Aba Fila / histórico: veja o campo `destinatario` do envio que saiu.
3. Confirme se o modo teste estava ligado (nesse caso o e-mail vai para o endereço de teste, não para o cliente).

**Solução:** não há "desfazer" — o e-mail já foi entregue. Ações recomendadas:
1. Corrija o e-mail cadastrado do cliente.
2. Contacte o cliente que recebeu indevidamente e explique o engano.
3. Se havia dados sensíveis (valor de fatura de outro cliente), registre o incidente internamente conforme LGPD.

**Prevenção:** valide os e-mails cadastrados periodicamente. Antes de ligar a régua pela primeira vez, use o modo teste para confirmar os destinatários.

---

### Problema 15: Régua enviou no fim de semana ou feriado

**Sintoma:** clientes receberam e-mails ou WhatsApp em sábado, domingo ou feriado.

**Causa mais provável:** a janela de envio não está configurada corretamente, ou itens foram aprovados manualmente por um analista fora da janela e o sistema enviou na janela mais próxima (que pode ser segunda-feira, não fim de semana).

**Como verificar:**
1. `GET /cobranca/configuracao`: verifique `regua_horario_inicio` (deve ser `09:00`) e `regua_horario_fim` (deve ser `18:00`).
2. Verifique `regua_feriados_extra` — feriados municipais/estaduais precisam ser cadastrados manualmente.
3. Confirme os timestamps dos envios em `cobranca_envios.enviado_em` — se caem fora da janela, há um bug.

**Solução:**
1. Se a janela estiver errada, corrija em Configurações → Cobrança.
2. Se for feriado não cadastrado, adicione-o em `regua_feriados_extra`.
3. Itens aprovados fora da janela ficam em espera — eles são enviados na **próxima abertura da janela**, que é segunda-feira pela manhã, nunca em fins de semana. Se saíram num fim de semana, relate como bug para investigação.

---

*Última atualização: 31/12/2026*
