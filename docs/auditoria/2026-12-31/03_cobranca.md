# Auditoria — Régua de Cobrança

Data: 31/12/2026 | Escopo: cobranca.py, umbler.py, devolucoes.py, fila, WhatsApp, e-mail

---

## 🟡 COB-01 — Consulta periódica de estados WhatsApp (polling) em vez de webhook

**Arquivo:** `backend/app/services/cobranca.py` (rotina background a cada ~5 min)

**Problema:** Estados de entrega do WhatsApp (Enviada → Entregue → Lida / Falhou) são consultados a cada ~5 minutos por polling. Isso gera ~288 chamadas/dia à API da Umbler desnecessariamente quando não há mensagens novas.

**Impacto:** Baixo em volume atual (dezenas de mensagens/dia), mas pode causar throttling se escalar para centenas/dia. O CLAUDE.md já registra isso como pendente.

**Solução proposta:** Implementar webhook da Umbler (endpoint `POST /cobranca/webhook/umbler`) para receber estados em tempo real. Elimina polling e reduz latência de ~5min para <1s. Risco: médio (novo endpoint, validação de assinatura do webhook).

---

## 🔵 COB-02 — Modo teste não tem visualização clara no painel

**Arquivo:** `frontend/src/pages/cobranca/` (telas da régua)

**Situação:** O sistema nasceu com `regua_modo_teste=1` (ligado). O risco é que um analista pense que está enviando mensagens reais sem perceber que está em modo teste.

**Sugestão:** Exibir um banner laranja proeminente em todas as abas da cobrança quando `regua_modo_teste=1`, indicando "MODO TESTE — mensagens vão para [número/email de teste]". Risco zero.

---

## 🔵 COB-03 — Feriados municipais/estaduais não cobertos

**Arquivo:** `backend/app/services/cobranca.py` (cálculo de janela de envio)

**Situação:** A janela de envio (dias úteis) usa feriados nacionais + Carnaval seg/ter + Sexta Santa + Corpus Christi. Feriados estaduais (ex.: Consciência Negra em SP — 20/nov) e municipais (SP, 25/jan) não entram.

**Impacto:** Mensagens podem ser enviadas em feriados regionais onde o cliente não está operando. Baixo impacto para B2B (empresas frequentemente operam em feriados estaduais).

**Sugestão:** Adicionar lista configurável de feriados extras em `system_settings` (já existe `regua_feriados_extra`). Apenas precisa ser populada com as datas relevantes via tela de Configurações.

---

## ✅ Pontos positivos confirmados

- Gerar ≠ Enviar — separação clara de responsabilidades
- Modo teste robusto (não altera autorizações, não invalida endereços, chave `#teste`)
- Idempotência de envio (unique por etapa+boleto+canal)
- Disjuntor automático de WhatsApp (3 falhas seguidas ou >30% falha)
- Verificação de boleto em aberto ANTES de cada envio
- IMAP somente leitura para devoluções — sem risco de apagar e-mails
- Advisory lock em envios (um por vez, sem concorrência) — sem duplicatas
- Limite de rate em endpoints críticos (`/gerar` 10s cooldown, etc.)
- Autorizações de WhatsApp auditadas (motivo obrigatório para mudança manual)
- Código de envio resistente — resultado gravado nunca volta a `falhou`
- Número oficial do WhatsApp protegido — não pode ser perdido
- Validação de URL (https obrigatório nos links do layout)
- Prévia visual de e-mail no painel de edição de etapas
