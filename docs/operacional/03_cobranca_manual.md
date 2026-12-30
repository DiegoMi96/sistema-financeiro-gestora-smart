# Manual Operacional — Régua de Cobrança

## Objetivo

Gerenciar o envio de e-mails e mensagens WhatsApp para clientes com boletos em aberto, seguindo as etapas configuradas da régua de cobrança.

---

## Quando usar

- Diariamente: aprovar envios da fila de cobranças
- Quando um cliente solicitar pausa
- Quando houver e-mail devolvido a tratar
- Para monitorar entregas e respostas de WhatsApp

---

## Conceito fundamental

A régua de cobrança é **separada em dois momentos: gerar e enviar.** Nada é enviado automaticamente sem aprovação — o analista revisa e aprova cada lote.

**Etapas padrão:**

| Etapa | Quando dispara | Canal |
|---|---|---|
| Lembrete | 5 dias antes do vencimento | E-mail |
| Vence hoje | No dia do vencimento | E-mail |
| Atraso | 3 dias após o vencimento | E-mail + WhatsApp |
| Bloqueio | 7 dias após o vencimento | E-mail + WhatsApp |
| Tarefa | 10 dias após o vencimento | Lista interna (desligada) |

---

## Passo a passo — Aprovar envios da fila

1. No menu, acesse **Faturamento → Cobrança → Fila**
2. Veja a lista de mensagens pendentes de aprovação por etapa e cliente
3. Revise os clientes (clique para ver o boleto e o histórico)
4. Para aprovar em lote: marque os itens e clique em **Aprovar selecionados**
5. Para aprovar um a um: clique no item → **Aprovar**
6. Itens aprovados fora do horário comercial (09h–18h, dias úteis) ficam aguardando a próxima janela

> **Atenção:** envios só saem com a chave geral da régua ligada. Confirme com o gestor se os envios estão ativos antes de aprovar.

---

## Passo a passo — Pausar um cliente

1. Acesse **Faturamento → Cobrança → Pausas**
2. Clique em **+ Nova pausa**
3. Busque o cliente pelo nome ou CNPJ
4. Informe a **data de término** da pausa e o **motivo** (negociação em andamento, cliente contatado, etc.)
5. Clique em **Salvar**
6. O cliente fica fora da fila enquanto a pausa estiver ativa

Para remover uma pausa antes do vencimento: localize a pausa na lista e clique em **Encerrar pausa**.

---

## Passo a passo — Verificar respostas de WhatsApp

1. Acesse **Faturamento → Cobrança → WhatsApp**
2. Veja clientes que responderam ao pedido de autorização com resposta diferente de Sim/Não
3. Para cada um:
   - **Autorizou manualmente:** clique em **Autorizar** (informe o motivo para auditoria)
   - **Recusou:** clique em **Recusar**
4. Clientes que responderam "Não" ou "Sair" são automaticamente marcados como recusados e não recebem mais WhatsApp

> O número WhatsApp oficial da empresa **não pode ser comprometido** — nunca use para testes sem o modo teste ativo.

---

## Passo a passo — Tratar e-mails devolvidos

1. Acesse **Faturamento → Cobrança → E-mails devolvidos**
2. Veja a lista de endereços que tiveram devolução permanente (bounce 5.x)
3. Para cada endereço:
   - Se for um erro temporário ou endereço corrigido: clique em **Liberar**
   - Se for endereço inválido mesmo: mantenha bloqueado
4. Endereços bloqueados não recebem mais e-mails até serem liberados manualmente

---

## Modo teste × produção

| Modo | O que acontece |
|---|---|
| **Modo teste (padrão)** | E-mails e WhatsApp vão para o endereço/número de teste configurado — clientes reais não são contactados |
| **Produção** | Mensagens chegam aos clientes reais |

Verificar qual modo está ativo: **Configuração → Régua de Cobrança → Modo**. Só ativar produção após validação completa.

---

## Troubleshooting

| Problema | Causa provável | Solução |
|---|---|---|
| Fila está vazia mas há boletos vencidos | Geração automática desligada | Acesse Configuração e gere manualmente (botão "Gerar fila") |
| Aprovei mas o cliente não recebeu | Horário fora da janela (09h–18h) | Aguarde o próximo horário disponível |
| Item aprovado aparece como "Resolvido" | Boleto foi pago antes do envio | Normal — o sistema reconfere antes de enviar |
| WhatsApp parado (canal pausado) | Disjuntor ativado por falhas consecutivas | Acione um gestor/admin para religar o canal |
| E-mail devolvido mesmo sem bounce | Endereço com erro de digitação | Corrija o e-mail no cadastro do cliente (módulo Clientes) |
| Cliente pausado aparece na fila | Pausa vencida | Renove a pausa se necessário |

---

## Notas importantes

- A régua funciona **apenas em dias úteis**, das 09h às 18h
- Feriados nacionais e Carnaval (segunda e terça) são respeitados automaticamente
- Limite diário de envios de e-mail está configurado — conferir com o gestor se precisar aumentar
- O e-mail remetente atual é `financeiro@gestorasmart.com.br` — será migrado para `contasareceber@gestorasmart.com.br`
- Clientes Itaú recebem o PDF do boleto anexo; clientes Asaas recebem botão para ver a fatura online
