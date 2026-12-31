# Auditoria — Módulo de Logística (Cobrança / Boletos Itaú / Régua)

**Data:** 31/12/2026  
**Arquivos auditados:** `routers/cobranca.py`, `services/cobranca.py`, `services/umbler.py`, `services/devolucoes.py`, `services/boletos_itau.py`, `routers/analyst.py`, `frontend/src/pages/cobranca/`

---

## 1. Status geral

Este módulo cobre:
- **Import de boletos Itaú** — upload de extrato CSV, upsert no banco, exibição no painel
- **Régua de cobrança** — e-mail + WhatsApp automatizado para boletos em aberto
- **Painel do analista** — agenda semanal, alertas, registrar pagamento, alterar vencimento

**Resultado da auditoria:** Import Itaú estável após correção do upsert. Régua publicada com todos os canais desligados — arquitetura robusta mas com pontos de atenção operacional.

---

## 2. Bugs conhecidos

### 🟡 Ciclo de dezembro não aparece no dropdown da Régua

Documentado e explicado: boletos de dezembro têm vencimento em janeiro. O extrato Itaú de dezembro (encerra 30/12) não inclui esses boletos. Para que apareçam, é necessário baixar um novo extrato com vencimentos de janeiro e importar com `mes=12`.  
**Status:** Não é bug — é comportamento esperado do ciclo rolante.  
**Recomendação:** Adicionar nota de ajuda na tela de import explicando esse comportamento.

### 🟡 Boletos do Itaú sem `descricao` no extrato

O extrato Itaú (13 colunas) não tem campo de descrição. O sistema usa `[ Competência MÊS ]` como descrição gerada (`_descricao_itau` em `routers/analyst.py`). Isso é correto, mas a coluna "Seu Número" vem vazia em todos os registros.  
**Recomendação:** Verificar se o campo vazio é padrão do extrato Itaú ou se há configuração no banco para exportar com esse campo preenchido.

---

## 3. Riscos identificados

### 🔴 Número oficial do WhatsApp pode ser perdido

CLAUDE.md alerta: "O número do canal é o OFICIAL do financeiro da Smart — não pode ser perdido." O token Umbler fica em `system_settings`. Se o banco for corrompido ou restaurado de backup antigo, o token muda.  
**Recomendação:** Incluir o token Umbler (mascarado) no checklist de backup e ter um procedimento de recuperação documentado.

### 🟠 Disjuntor do WhatsApp pode pausar o canal legítimo

O disjuntor ativa com 3 falhas seguidas ou ≥30% de falha nas últimas 20 mensagens. Em casos de instabilidade temporária da Umbler (timeout de API), o canal pode ser pausado indevidamente. A retomada exige ação de admin.  
**Recomendação:** Adicionar log claro do motivo da pausa automática e alerta por e-mail ao admin quando o disjuntor ativar.

### 🟠 IMAP com senha em `system_settings`

A senha do IMAP (para leitura de devoluções) fica em `system_settings` como texto puro (apenas mascarada na API). Se o banco vazar, a senha do e-mail fica exposta.  
**Recomendação:** Criptografar campos sensíveis em `system_settings` (token Umbler, senha IMAP, chave Asaas sandbox) com chave gerenciada pelo ambiente (variável de ambiente + Fernet).

### 🟡 Consulta periódica de estados WhatsApp (polling)

O sistema consulta `GET /v1/messages/{id}/states/` a cada ~5 min para saber se foi entregue/lido. Com volume alto de mensagens, isso pode gerar muitas requisições paralelas à Umbler.  
**Recomendação:** Implementar webhook da Umbler quando disponível (já listado como pendente). Enquanto isso, adicionar rate limiting no polling.

### 🟡 Validação de data de vencimento do boleto

O painel do analista permite alterar vencimento de boleto via `PUT /analyst/due-date`. Não foi verificado se há validação de data mínima (vencimento no passado) ou máxima.  
**Recomendação:** Validar que o novo vencimento é pelo menos hoje ou amanhã e não mais de 90 dias no futuro.

### 🟡 Dados frescos do Asaas exigidos (≤12h) mas sync manual

A régua exige dados de pagamento do Asaas com menos de 12h. Mas a sincronização do Asaas não é automática — depende de alguém acionar manualmente ou de um job agendado.  
**Recomendação:** Verificar se existe um job de sync automático do Asaas. Se não, criar um cronjob no Docker Compose que roda `POST /asaas/sync` a cada 6h.

---

## 4. Oportunidades de melhoria

### 🟢 Modo teste da Régua: flag visual mais visível

O modo teste (`regua_modo_teste`) está ligado por padrão. Se um analista não perceber que está em modo teste, pode achar que e-mails estão sendo enviados quando na verdade vão para o endereço de teste.  
**Recomendação:** Adicionar banner laranja no topo da aba Cobrança quando em modo teste: "⚠️ Modo Teste — e-mails vão para [endereço_teste]".

### 🟢 Histórico de envios sem paginação?

A tabela `cobranca_envios` cresce ilimitadamente. Com 3.000 boletos mensais × 3-5 etapas cada, em 12 meses serão ~180k registros.  
**Recomendação:** Verificar se a tela de histórico tem paginação. Se não, adicionar antes que a tabela fique grande demais para renderizar.

### 🟢 `cobranca_emails_invalidos` sem TTL

Endereços marcados como inválidos ficam bloqueados indefinidamente até um analista liberar manualmente. Um endereço pode ter sido temporariamente inválido (caixa cheia — código 4.x) e depois voltar ao normal.  
**Recomendação:** Apenas erros 5.x (permanentes) ficam bloqueados, como já implementado. Confirmar que 4.x realmente não entra nessa lista (documentado que sim, mas validar no código).

---

## 5. Positivos confirmados

- Upsert correto no import Itaú (ON CONFLICT DO UPDATE) — corrigido e em produção
- Advisory lock impede envios paralelos (WhatsApp: 7731001, e-mail: 7731002)
- Modo teste não consome quota real e tem flag por item (`modo_teste=true`)
- IMAP em modo somente leitura (`BODY.PEEK`) — não marca e-mails como lidos
- Validação de devolução exige Message-ID original (previne exploração)
- Disjuntor automático protege o número oficial do WhatsApp
- Logs de auditoria completos em `cobranca_envios`
- Separação clara entre e-mail obrigatório e WhatsApp como adicional
- SMTP sem criptografia rejeitado — segurança mínima garantida
