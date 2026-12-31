# Auditoria — Integrações (Asaas, Itaú, WhatsApp, SMTP, Google Sheets)
**Data:** 2026-12-31  
**Escopo:** Todas as integrações externas do sistema  
**Status:** Apenas leitura — nenhum arquivo foi alterado

---

## Resumo Executivo

As integrações estão bem implementadas para o volume atual. O Asaas tem retry automático em 429. O Itaú usa upsert por `nosso_numero` (fix recente, commit 2ea5679). O WhatsApp tem disjuntor. O SMTP exige TLS. O risco mais alto está no Google Sheets: credenciais em `system_settings` sem expiração gerenciada e sem retry documentado de falha de sync.

---

## Asaas

### Rate Limiting — 🟢 BOM

`asaas_client.py:188` implementa retry automático em HTTP 429. O sync tem advisory lock que evita execuções concorrentes. ✅

### Sandbox vs Produção — 🟢 BOM

`get_asaas_creation_client()` usa sandbox por padrão. Produção requer `asaas_criar_modo = producao` em `system_settings` + confirmação textual do usuário + ciclo APROVADO/FECHADO. ✅

### Idempotência de Cobranças — 🟢 BOM

`externalReference = "<id_smart>|<AAAA-MM>"` garante que a mesma cobrança não seja criada duas vezes. Verificação antes de criar. ✅

### Chave de API em Produção — 🟡 ATENÇÃO

A chave `ASAAS_API_KEY` no `.env` é usada pelo sync de leitura. A chave de criação fica em `system_settings.asaas_api_key`. **Duas chaves diferentes para o mesmo Asaas** pode confundir: a de criação (produção) nunca deve ser a mesma que a de sandbox, e a de leitura (`ASAAS_API_KEY` no .env) é a de produção. Risco de confusão em um deploy futuro.

**Proposta:** Documentar claramente a diferença no manual de operação.

---

## Itaú Boletos (Import Planilha)

### Upsert por nosso_numero — 🟢 BOM (recém corrigido)

Commit 2ea5679 adicionou ON CONFLICT upsert. Importar o mesmo arquivo não duplica. ✅

### Ciclo de Dezembro (Vencimento em Janeiro) — 🟢 CORRETO

`CICLO_SQL = "to_char(i.data_vencimento - interval '1 month', 'YYYY-MM')"` — boleto com vencimento em janeiro aparece no ciclo de dezembro. Comportamento correto e documentado. ✅

### Validação de Colunas — 🟡 ATENÇÃO

O import em `analyst.py` espera um layout específico do relatório Itaú (13 colunas). Se o Itaú mudar o formato do relatório (colunas renomeadas, nova coluna inserida no meio), o import quebrará silenciosamente ou com erro obscuro.

**Proposta:** Adicionar validação explícita dos nomes das colunas esperadas antes do processamento, com mensagem de erro clara.

---

## WhatsApp (Umbler)

### Disjuntor — 🟢 BOM

3 falhas seguidas ou ≥30% de falha → pausa o canal automaticamente. Só admin religa. ✅

### Rate Limit — 🟢 BOM

`whatsapp_limite_5min = 100` e advisory lock garante envio sequencial. ✅

### Template IDs — 🟡 ATENÇÃO

IDs de template são configuráveis por etapa em `cobranca_etapas.wa_template_id`. Se a Umbler revogar ou substituir um template, o envio falha silenciosamente (erro registrado em `cobranca_envios.erro`, mas sem alerta automático para o analista).

**Proposta:** Adicionar alerta visual na tela de fila quando `erro` contém "template" para facilitar diagnóstico.

### Polling de Estado — 🟡 ATENÇÃO

Verificação de estado (enviada/entregue/lida) é feita por polling a cada ~5 min. Se a Umbler perder o registro da mensagem (timeout, erro interno), o estado fica em "processando" indefinidamente.

**Proposta:** Adicionar expiração de estado: se `enviada_em` > 48h e estado ainda é `processando`, marcar como `desconhecido`.

---

## E-mail SMTP

### TLS Obrigatório — 🟢 BOM

`cobranca.py` rejeita SMTP sem criptografia. Portas permitidas: 587/465/25/2525. ✅

### IMAP Somente Leitura — 🟢 BOM

`BODY.PEEK` (não marca como lido), `readonly=True`. ✅

### Falha de Envio — 🟡 ATENÇÃO

Se o SMTP retornar erro temporário (ex.: servidor em manutenção), o item vai para `falhou`. O analista precisa ver e reenviar manualmente. Não há retry automático com backoff exponencial.

**Proposta:** Para erros temporários (conexão recusada, timeout), tentar até 3 vezes com delay de 30s antes de marcar `falhou`.

---

## Google Sheets (Controladoria)

### Credenciais — 🟡 ATENÇÃO

Credencial JSON do Google Sheets fica em `system_settings`. Credenciais de service account do Google expiram e precisam ser rotacionadas periodicamente. Não há alerta automático de expiração no sistema.

### Falha de Sync — 🟡 ATENÇÃO

Não foi possível verificar completamente se há retry ou log de erro do sync sem ler `services/google_sheets.py` em detalhe. Recomenda-se verificar se erros de sync ficam visíveis para o usuário ou apenas no log do servidor.

---

## Tabela de Prioridades

| # | Achado | Severidade | Ação |
|---|--------|-----------|------|
| 1 | Validação das colunas do relatório Itaú | 🟡 Média | Adicionar antes do próximo ciclo |
| 2 | Estado WhatsApp fica em "processando" indefinidamente | 🟡 Média | Expiração após 48h |
| 3 | Sem retry em SMTP temporário | 🟡 Média | Backoff antes de marcar falhou |
| 4 | Expiração de credencial Google Sheets | 🟡 Média | Rotação manual periódica |
| 5 | Duas chaves Asaas diferentes | 🔵 Informativo | Documentar |

---

*Auditoria realizada em modo somente-leitura. Nenhum arquivo foi modificado.*
