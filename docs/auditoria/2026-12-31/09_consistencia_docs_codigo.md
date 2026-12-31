# Auditoria — Consistência Docs × Código
**Data:** 2026-12-31  
**Escopo:** CLAUDE.md, docs/tecnica/, docs/regras/, docs/operacional/ vs código real  
**Status:** Apenas leitura — nenhum arquivo foi alterado

---

## Resumo Executivo

A documentação está em geral bem alinhada com o código, especialmente o CLAUDE.md que é mantido atualizado a cada mudança. A divergência mais importante encontrada: **o CLAUDE.md afirma que o Módulo de Contestação "NÃO INICIADO"**, mas `backend/app/routers/contestation.py` tem 660 linhas com endpoints completos. O módulo de Contestação está implementado mas não documentado operacionalmente.

---

## Divergências Encontradas

### 1. Módulo de Contestação — 🔴 DIVERGÊNCIA CRÍTICA

**CLAUDE.md diz:**
> "Módulo 2 — Contestação 🚧 NÃO INICIADO — Comparação linha a linha: o que foi cobrado do cliente vs. o que a operadora cobrou da Smart"

**Código real:** `backend/app/routers/contestation.py` tem 660 linhas com endpoints:
- `GET /contestation/cycles` — lista ciclos de contestação
- `POST /contestation/cycles/{id}/process` — processa contestação
- `GET /contestation/cycles/{id}/items` — lista itens
- `PUT /contestation/cycles/{id}/items/{item_id}/review` — revisa item
- `POST /contestation/cycles/{id}/approve` — aprova ciclo
- `POST /contestation/cycles/{id}/sent` — marca como enviado
- `GET /contestation/cycles/{id}/export` — exporta Excel

Modelos em `backend/app/models/contestation.py`: `ContestationCycle`, `ContestationItem`, `ContestationCredit`, `AllcomUpload`.

**Conclusão:** O Módulo de Contestação está implementado (backend completo) mas não documentado no CLAUDE.md nem nos docs operacionais.

**Proposta:** Atualizar CLAUDE.md para refletir estado real. Criar documentação técnica em `docs/tecnica/09_contestacao.md` e manual em `docs/operacional/`.

---

### 2. Módulo de Comissionamento (CLAUDE.md) — 🟡 DESATUALIZADO

**CLAUDE.md diz:**
> "Módulo 3 — Comissionamento 🚧 NÃO INICIADO — Calculado por vendedor, por linha individual"

**Código real:** Dois sistemas de comissionamento implementados:
- `backend/app/routers/comissionamento.py` — parceiros/dealers ✅
- `backend/app/routers/analyst_commission.py` — analistas de Contas a Receber ✅
- `backend/app/models/comissionamento.py` — modelos completos ✅
- `frontend/src/pages/comissionamento/` — telas completas ✅

O CLAUDE.md tem sessões longas documentando o comissionamento de analistas (22/10/2026 em diante), mas a seção "Módulo 3" no topo não foi atualizada.

**Proposta:** Atualizar a seção "Módulo 3" no CLAUDE.md para "✅ COMPLETO" com referência às implementações.

---

### 3. Webhook Umbler — 🟢 DOCUMENTADO COMO PENDENTE

CLAUDE.md documenta: "Pendente: webhook da Umbler (hoje consulta periódica)". Código confirma: polling a cada ~5 min. Consistente. ✅

---

### 4. Aba Clientes Removida — 🟢 CONSISTENTE

CLAUDE.md documenta remoção da aba Clientes (21/10/2026). Código: rota existe mas não está no menu. Consistente. ✅

---

### 5. Diagnóstico IA Removido — 🟢 CONSISTENTE

CLAUDE.md: "removido em 07/10/2026". Tabelas dormentes no banco, nenhum código ativo usa. Consistente. ✅

---

### 6. PDF por Cliente — 🟢 CONSISTENTE

CLAUDE.md: "endpoint pendente no billing.py". `pdf_generator.py` existe, endpoint não. Consistente. ✅

---

### 7. docs/tecnica/ — Cobertura

A `docs/tecnica/` documenta 8 módulos. Falta a Contestação (módulo implementado). Os 8 existentes parecem consistentes com o código na extensão da auditoria.

---

### 8. Módulo de Logística — 🟡 NÃO ENCONTRADO

CLAUDE.md não menciona explicitamente um módulo de Logística no backend. O usuário menciona "logística" como um dos módulos do sistema. `app/routers/` não tem `logistica.py`. Pode ser que a logística seja um sistema externo (Guardião/Estoque gerenciado pelo Thalles). Verificar se existe um módulo de logística pendente de integração.

---

## Tabela de Prioridades para Documentação

| # | Achado | Severidade | Ação |
|---|--------|-----------|------|
| 1 | Contestação implementada mas descrita como "não iniciada" | 🔴 Alta | Atualizar CLAUDE.md + criar docs |
| 2 | Comissionamento descrito como "não iniciado" no topo do CLAUDE.md | 🟡 Média | Atualizar seção "Módulo 3" |
| 3 | Logística — origem do módulo não documentada | 🟡 Média | Clarificar se é sistema externo |
| 4 | docs/tecnica/ sem módulo de Contestação | 🟡 Média | Criar 09_contestacao.md |

---

*Auditoria realizada em modo somente-leitura. Nenhum arquivo foi modificado.*
