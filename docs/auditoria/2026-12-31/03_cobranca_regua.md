# Auditoria — Régua de Cobrança (E-mail + WhatsApp)
**Data:** 2026-12-31  
**Escopo:** Idempotência, janela de envio, disjuntor, devoluções IMAP, modo teste  
**Status:** Apenas leitura — nenhum arquivo foi alterado

---

## Resumo Executivo

A régua de cobrança tem uma das implementações mais completas e bem protegidas do sistema. A idempotência é garantida por unique constraint em banco. O disjuntor WhatsApp é funcional. O modo teste está bem implementado. A maior atenção deve ser no estado de envios WhatsApp que ficam "processando" indefinidamente se a Umbler perder o estado, e na validade de etapa que pode enviar fora do prazo se aprovado manualmente próximo ao limite.

---

## Idempotência — 🟢 BOM

`cobranca_envios.__table_args__ = UniqueConstraint("etapa", "boleto_ref", "canal")` garante que a mesma etapa nunca gera dois envios para o mesmo boleto. `boleto_ref` inclui o vencimento (mudou o vencimento → etapas voltam a valer). ✅

---

## Janela de Envio — 🟢 BOM

Dias úteis, 09:00–18:00, sem sábado/domingo/feriados nacionais + extras configuráveis em `regua_feriados_extra`. Aprovado fora da janela espera a próxima. ✅

---

## Disjuntor WhatsApp — 🟢 BOM

3 falhas seguidas ou ≥30% de falha nas últimas 20 → pausa o canal automaticamente. Só admin religa. ✅

---

## Modo Teste — 🟢 BOM

Itens enviados em modo teste têm `modo_teste=true`. Ao desligar modo teste, a chave (etapa+boleto+canal) dos itens de teste é liberada (sufixo `#teste`). E-mails de teste não invalidam endereços de clientes. ✅

---

## Verificação Antes do Envio — 🟢 BOM

Reconfirma: boleto ainda em aberto, cliente não pausado, dados frescos (Asaas ≤12h, Itaú ≤3 dias). ✅

---

## Pagamento Manual Bloqueia Cobrança — 🟢 BOM

`payment_records` dos últimos 3 dias impede geração e envio de cobrança. ✅

---

## Devoluções IMAP — 🟡 ATENÇÃO

Devolução só invalida endereço com falha permanente 5.1.x. Falhas temporárias (4.x, "delayed") são ignoradas. ✅

**Risco identificado:** Se a caixa de e-mail do remetente receber uma devolução com `Message-ID` do sistema mas de um envio diferente (edge case de provedor que encaminha devoluções fora de ordem), o endereço errado pode ser invalidado.

**Mitigação existente:** Código verifica que o `Message-ID` da devolução corresponde a um envio no banco antes de invalidar. ✅

---

## Validade de Etapa — 🟡 ATENÇÃO

"Vence hoje" só vale no próprio dia. Se um analista aprovar um item de "vence hoje" às 17:59 e a janela fechar antes do envio, o item vai para o dia seguinte mas a etapa já não vale. O código revalida a etapa no momento do envio e marca `resolvido`. Comportamento correto, mas pode confundir o analista que aprovou.

**Proposta:** Adicionar aviso na tela de aprovação quando a etapa está próxima do limite ("Vence hoje — aprovar agora para enviar dentro da janela").

---

## Advisory Lock de Envio — 🟢 BOM

Lock separado para e-mail (7731002) e WhatsApp (7731001). Um envio por vez por canal. ✅

---

## Estado WhatsApp "Processando" Indefinido — 🟡 ATENÇÃO

Já documentado em `05_integracoes.md`. Polling a cada ~5 min. Se a Umbler perder o registro, estado fica em `processando` indefinidamente.

**Proposta:** Expirar estado `processando` para `desconhecido` após 48 horas.

---

## Tabela de Prioridades

| # | Achado | Severidade | Ação |
|---|--------|-----------|------|
| 1 | Estado WhatsApp "processando" indefinido | 🟡 Média | Expiração após 48h |
| 2 | Aviso de janela próxima ao expirar | 🟢 Melhoria UX | Adicionar aviso na aprovação |
| 3 | Idempotência e segurança geral | 🟢 Bom | Sem ação |

---

*Auditoria realizada em modo somente-leitura. Nenhum arquivo foi modificado.*
