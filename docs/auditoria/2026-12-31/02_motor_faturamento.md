# Auditoria — Motor de Faturamento (billing_engine.py)
**Data:** 2026-12-31  
**Escopo:** Regras de negócio, edge cases, exportações, Clube Smart, fluxo de ciclo  
**Status:** Apenas leitura — nenhum arquivo foi alterado

---

## Resumo Executivo

O motor de faturamento implementa fielmente as regras documentadas no CLAUDE.md. As proteções contra divisão por zero existem (`if td > 0`). O filtro de ANUIDADE e CNPJ_EXCLUIDOS está correto. O fix da janela real (ativações dia 20-fim de mês) está implementado. Principal achado: a retenção de parcelas do Clube Smart tem lógica de bloqueio adequada mas sem teste de integração.

---

## Regras de Negócio — Verificação

### CNPJ Excluídos — 🟢 BOM

```python
CNPJ_EXCLUIDOS_DEFAULT = {"22222222222", "24152616000146"}
```
Implementado em `billing_engine.py:67`. Configurável via `system_settings`. ✅

### "Aguardando..." → Ativo — 🟢 BOM

```python
if s.startswith("Aguardando"): return "Ativo"
```
`billing_engine.py:37-38`. Corresponde ao CLAUDE.md. ✅

### ANUIDADE Excluída — 🟢 BOM

Filtro em `billing_engine.py:341-348`: verifica Nome do cliente, Nome do pedido e Nome do contrato. ✅

### Divisão por Zero em total_dias — 🟢 BOM

`billing_engine.py:961`: `if td > 0 else 0`. Sem risco de ZeroDivisionError. ✅

### ROUNDUP vs round — 🟢 BOM

`billing_engine.py:32`: `_roundup2` usa `math.ceil(round(x * 100, 6)) / 100`. O flag `sem_arredondamento` (aba Atenção) usa `round(2)` em vez de `_roundup2`. Implementação correta. ✅

### Janela Real (ativações dia 20-fim do mês) — 🟢 BOM

Fix de 18/11/2026 implementado: `janela_inicio/janela_fim` passados para `_calcular`. Ciclos antigos (sem `data_inicio/data_fim`) usam comportamento original. ✅

---

## Edge Cases Identificados

### 1. Cliente com Zero Linhas Ativas — 🟡 VERIFICAR

Se um cliente tem apenas linhas Cancelamento (zero linhas ativas), o motor aplica "Cancelamento total" e adianta parcelas. Este comportamento está documentado no CLAUDE.md para o Clube Smart. Mas clientes sem nenhuma linha (sumiu do arquivo base por erro de upload) podem não ser detectados e simplesmente não aparecer no ciclo.

**Proposta:** Verificar que clientes presentes em ciclos anteriores e ausentes no atual são detectados e reportados, não silenciosamente ignorados.

### 2. Reprocessamento de Ciclo com Parcelas — 🟢 BOM

`liberar_ciclo` em `clube.py` devolve parcelas cobradas ao estado `pendente` e bloqueia se parcelas do ciclo já foram cobradas num ciclo posterior. ✅ 

### 3. Múltiplos Reajustes (2024 e 2025) — 🔵 INFORMATIVO

O motor suporta `reajuste_2024_pct` e `reajuste_2025_pct` em `billing_lines`. Sem problemas identificados.

---

## Exportações

### Excel — 🟢 BOM

`excel_generator.py` usa summaries pré-calculados (não as 692k linhas). Sem risco de timeout. ✅

### Remessa Asaas — 🟢 BOM

CSV com `id_smart`, CNPJ, valor, vencimento. Validação de duplicidade. ✅

### PDF por Cliente — 🔵 PENDENTE (Documentado)

`pdf_generator.py` existe mas endpoint `GET /billing/cycles/{id}/clients/{id_smart}/pdf` não está implementado em `billing.py`. Comportamento documentado como pendente no CLAUDE.md. ✅

---

## Tabela de Prioridades

| # | Achado | Severidade | Ação |
|---|--------|-----------|------|
| 1 | Cliente com zero linhas — detecção silenciosa | 🟡 Média | Verificar lógica de clientes ausentes |
| 2 | PDF por cliente | 🔵 Pendente documentado | Implementar quando priorizado |
| 3 | Regras implementadas corretamente | 🟢 Bom | Sem ação |

---

*Auditoria realizada em modo somente-leitura. Nenhum arquivo foi modificado.*
