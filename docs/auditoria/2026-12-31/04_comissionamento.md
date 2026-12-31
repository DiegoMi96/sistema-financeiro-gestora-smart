# Auditoria — Comissionamento

Data: 31/12/2026 | Escopo: comissionamento analistas (analyst_commission.py) + dealers (HTML estático)

---

## 🟡 COM-01 — Comissionamento de analistas: sem extrato gravado por mês

**Arquivo:** `backend/app/routers/analyst_commission.py`

**Problema:** O cálculo do comissionamento de analistas é feito na hora (não há extrato gravado). Isso significa que se a base de dados mudar (novos pagamentos, correção de boletos), o valor histórico do comissionamento muda retroativamente.

**Impacto:** Um analista pode ter recebido X em outubro, mas se abrir a tela em dezembro, pode ver um valor diferente porque novos boletos foram importados ou o Asaas foi sincronizado.

**Sugestão:** Implementar snapshot mensal — ao fechar o mês, gravar os valores calculados em uma tabela `analyst_commission_snapshots` (analista, mês, dia_vencimento, faturado, recebido, comissao, snapshot_em). Isso garante imutabilidade histórica. Risco: médio (nova tabela, endpoint de fechamento).

---

## 🔵 COM-02 — Comissionamento dealers: HTML estático sem autenticação integrada

**Arquivos:** `comissionamento/dealer.html`, `diretor_adm.html`, `diretor_comercial.html`, `gestor_operacoes.html`

**Situação:** Os dashboards de comissionamento de dealers são arquivos HTML estáticos servidos separadamente do sistema principal. Não usam o login unificado — acesso por URL direta.

**Impacto:** Qualquer pessoa com o link consegue ver os dados (embora os dados sejam pré-renderizados/estáticos). Não é ideal para dados comerciais sensíveis.

**Sugestão futura:** Integrar ao sistema principal com `PrivateRoute` e permissão específica. Enquanto isso, garantir que as URLs não sejam indexadas por buscadores (robots.txt) e que os dados não sejam calculados em tempo real.

---

## ✅ Pontos positivos confirmados

- Regra de margem de 5% configurável via `system_settings` sem deploy
- Janela de fim de semana para pagamentos bem implementada (venc. sábado → vale até terça)
- `staleTime: 0` + `refetchOnMount: 'always'` no Comissionamento — dados sempre frescos
- Vencimento ORIGINAL do Asaas (`original_due_date`) usado corretamente
- Cada boleto vale no dia do SEU vencimento (não do cliente)
- Invalidação de cache coordenada (upload Itaú invalida `analyst-commission`)
- Configuração de meta, percentual e salário base separados por mês
