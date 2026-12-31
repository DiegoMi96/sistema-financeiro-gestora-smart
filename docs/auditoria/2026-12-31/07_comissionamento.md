# Auditoria — Comissionamento (Analistas + Parceiros)
**Data:** 2026-12-31  
**Escopo:** Comissionamento de analistas de Contas a Receber e de parceiros/dealers  
**Status:** Apenas leitura — nenhum arquivo foi alterado

---

## Resumo Executivo

O comissionamento de analistas está bem implementado: janela de fim de semana correta, margem de 95% configurável, `original_due_date` para o Asaas, cálculo por dia do vencimento do boleto (não do ciclo). Nenhum bug de cálculo identificado. O comissionamento de parceiros usa HTMLs estáticos externos ao backend — sem risco de falha no sistema principal.

---

## Comissionamento de Analistas

### Janela de Fim de Semana — 🟢 BOM

`analyst_commission.py:12-14`: Sábado e domingo não são dia útil. Janela vai do vencimento até 1 dia depois do primeiro dia útil. `effective_due_date_sql` implementado em `utils/business_days.py`. ✅

### original_due_date vs due_date — 🟢 BOM

`COALESCE(original_due_date, due_date)` para boletos do Asaas. Se `original_due_date` for null (boleto sem histórico de prorrogação), usa `due_date`. Sem risco. ✅

### Meta Atingida com Margem — 🟢 BOM

`meta_atingida()`: `meta > 0 and recebido + 1e-9 >= meta * (1 - margem_pct / 100.0)`. O `1e-9` evita erro de ponto flutuante em recebido exatamente igual à meta. ✅ Configurável sem deploy via `system_settings.analistas_margem_meta_pct`.

### Analista Vê Apenas o Próprio — 🟢 BOM

`analyst_commission.py:173`: Analista comum ignora `user_id` da URL e vê apenas o próprio comissionamento. Admin/gestor pode ver de qualquer analista. ✅

### Freeze Mensal — 🟢 BOM

Advisory lock em `analyst_commission_freeze.py`. Freeze previne recálculos retroativos após fechamento do mês. ✅

### Clientes sem Vencimento no Ciclo — 🟡 ATENÇÃO

CLAUDE.md documenta: "500 clientes do ciclo de setembro ficaram sem `due_date`" porque o arquivo de Vencimentos não trouxe todos. O comissionamento calcula mesmo sem `due_date` (boletos do banco são usados diretamente pelo vencimento do boleto, não do ciclo). Fix confirmado em 22/10/2026.

**Achado residual:** A causa raiz (arquivo de Vencimentos incompleto) não está validada no motor. O motor aceita o arquivo sem checar se todos os clientes do ciclo estão no arquivo de Vencimentos.

**Proposta:** Adicionar aviso na tela de processamento quando `billing_client_summaries.due_date` está null para mais de X% dos clientes do ciclo.

---

## Comissionamento de Parceiros/Dealers

### HTMLs Estáticos — 🔵 INFORMATIVO

O comissionamento de parceiros (`comissionamento/`) usa arquivos HTML estáticos (dealer.html, diretor_adm.html etc.) servidos como dashboards independentes. Esses arquivos não fazem parte do backend Python — funcionam com dados do Google Sheets ou dados mockados.

**Risco:** Nenhum para o sistema principal. Os HTMLs foram mencionados como arquivos modificados indevidamente em sessões anteriores (revertidos via `git checkout`). Monitorar se mudanças acidentais ocorrem.

### Backend de Comissionamento — 🟢 BOM

`routers/comissionamento.py` e `services/comissionamento_retention.py` implementam o cálculo de retenção com advisory lock. `models/comissionamento.py` tem estrutura adequada com índices compostos.

---

## Tabela de Prioridades

| # | Achado | Severidade | Ação |
|---|--------|-----------|------|
| 1 | Arquivo de Vencimentos incompleto sem alerta | 🟡 Média | Adicionar aviso em processamento quando due_date null > X% |
| 2 | HTMLs estáticos externos ao sistema | 🔵 Informativo | Monitorar mudanças acidentais |
| 3 | Cálculos de comissão analistas | 🟢 Sem bugs | Sem ação |

---

*Auditoria realizada em modo somente-leitura. Nenhum arquivo foi modificado.*
