# Auditoria — Módulo Faturamento
**Data:** 2026-12-31  
**Escopo:** Motor de faturamento, ciclos, ajustes, Clube Smart, PDF/Excel, comissão de analistas  
**Arquivos lidos:** `backend/app/services/billing_engine.py`, `backend/app/routers/billing.py` (grep), `frontend/src/pages/cobranca/BoletosItauTab.jsx`

---

## Resumo Executivo

O faturamento é o módulo mais crítico do sistema e está operacional. O motor (`billing_engine.py`, 1009 linhas) implementa corretamente os reajustes acumulados, proporcionais de cancelamento/ativação, frete, mensageria e exclusão de CNPJ por lista configurável. As regras de negócio estão bem documentadas no código e no `REGRAS_DE_NEGOCIO.md`.

O maior risco operacional é a complexidade crescente: `billing.py` tem 2803 linhas e concentra lógica de ciclo, importação, ajustes, PDF e comissão — um arquivo de difícil manutenção. Nenhum bug crítico foi encontrado na varredura.

---

## Achados

### [MÉDIO] `billing.py` com 2803 linhas — risco de manutenção
**Arquivo:** `backend/app/routers/billing.py`  
**Severidade:** MÉDIO (manutenção, não funcional)  
**Detalhe:** O arquivo concentra a maior parte do faturamento: ciclos, ajustes, importação, geração de PDF, comissão de analistas e integração com Asaas. Cada nova feature aumenta o risco de efeito colateral.  
**Solução proposta:** Nenhuma ação imediata necessária, mas ao próximo ciclo de desenvolvimento considerar extrair `billing_adjustments.py`, `billing_pdf.py` e `billing_commission.py` como routers separados. Mudança de organização, não de comportamento — sem risco funcional.  
**Prioridade:** Baixa. Não implementar sem demanda real.

---

### [MÉDIO] CNPJ_EXCLUIDOS_DEFAULT hardcoded como fallback
**Arquivo:** `backend/app/services/billing_engine.py:72`  
**Severidade:** MÉDIO  
**Detalhe:** Há um fallback de CNPJs excluídos hardcoded no código-fonte:
```python
CNPJ_EXCLUIDOS_DEFAULT = {
    "22222222222",
    "24152616000146",
    ...  # 7 CNPJs/CPFs
}
```
Se o banco não tiver configuração salva, esses CNPJs ainda são excluídos. Se um CNPJ novo precisar ser excluído urgentemente e não houver tempo de configurar no banco, o fallback não é atualizado.  
**Situação atual:** O banco já tem a configuração. O fallback é uma rede de segurança legítima.  
**Solução proposta:** Documentar que o fallback não deve ser alterado diretamente no código — toda manutenção de CNPJs excluídos deve ser via tela de Configurações.

---

### [BAIXO] Reajuste anual acumulado — risco de dupla contagem em rodadas futuras
**Arquivo:** `backend/app/services/billing_engine.py:49`  
**Severidade:** BAIXO  
**Detalhe:** O dict `REAJUSTE_RODADAS` é bem comentado ("NUNCA remova ou substitua uma entrada existente"). A regra de acumulação está correta e validada. O risco é humano: se alguém modificar as chaves antigas ao adicionar uma nova rodada, os reajustes de anos anteriores são silenciosamente perdidos para clientes elegíveis.  
**Solução proposta:** Adicionar um teste unitário que valide que `REAJUSTE_RODADAS` tem as 3 entradas mínimas esperadas (2024, 2025, 2026) e que nenhuma foi removida. Ou adicionar um assert no startup.

---

### [BAIXO] Fatura PDF v2 fechada mas não publicada (pendência de dez/2026)
**Referência:** memória `fatura_pdf_layout_v2.md`  
**Severidade:** BAIXO  
**Detalhe:** Segundo registro anterior, o PDF v4 foi aprovado pelo board e está no main, mas não foi publicado (pendência de dezembro/2026).  
**Ação sugerida:** Verificar estado atual do PDF e confirmar se a publicação foi feita.

---

## Fluxo de Faturamento (referência rápida)

```
Importar planilha → billing_engine.py calcula → salva billing_cycles + billing_lines
→ Usuário revisa → Fechar ciclo → Gerar PDF → Exportar Excel → Lançar no Asaas
```

Cada etapa tem permissão própria:
- `can_view_fat_ciclos` — ver lista de ciclos
- `can_view_fat_ciclo_detalhe` — ver detalhes de um ciclo
- `can_edit_billing` — ajustes, fechar ciclo
- `can_approve_billing` — lançar no Asaas

---

## Pontos Positivos

- Motor de faturamento bem testado em produção desde ago/2026
- Reajuste acumulado implementado corretamente (confirmado em 02/10/2026)
- Proporcional de cancelamento/ativação com aba "Atenção" funcional
- Exclusão de CNPJ configurável via banco (sem hardcode como regra principal)
- Permissões granulares por etapa do faturamento
- Audit log nas operações de ciclo

---

## Pendências Conhecidas (do CLAUDE.md e memória)

- Verificar estado do PDF v4 — confirmado publicado ou ainda pendente?
- Importação de planilha "Atenção" para a aba do sistema — feita?
- Salários dos analistas na aba de comissão — pendente
