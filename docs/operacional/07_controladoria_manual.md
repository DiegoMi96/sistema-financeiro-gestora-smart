# Manual Operacional — Controladoria

> Para quem: controller / gestor financeiro que atualiza e consulta o dashboard da Controladoria.
> Acesso via: menu **Controladoria** (abre em painel separado)
> Permissão: `can_view_controladoria`

---

## Visão geral

A Controladoria é um dashboard gerencial alimentado por **Google Sheets**. Ele compara o realizado do mês contra o planejado (aba "Previsao_2026" da planilha), mostrando 6 KPIs no topo e gráficos de evolução.

A tela atualiza os dados a partir da planilha via **sincronização manual** ou automática.

---

## 1. Atualizar os dados (sincronizar com Google Sheets)

1. Acesse o menu **Controladoria**.
2. No topo do dashboard, clique em **Sincronizar** (ou o ícone de atualização).
3. Aguarde a mensagem de confirmação.

A sincronização lê as planilhas do Google Sheets e atualiza todos os KPIs e gráficos. Dados novos ficam disponíveis imediatamente.

> A sincronização usa a credencial de serviço configurada em **Configurações → Integrações → Google Sheets**. Nunca altere essa credencial sem orientação do time técnico.

---

## 2. Entender os 6 KPIs do topo

Os cards do topo comparam **Realizado vs. Plano** do mês atual.

| KPI | O que mede |
|---|---|
| **Receita** | Faturamento realizado vs. previsto |
| **Despesas** | Gastos realizados vs. previstos |
| **EBITDA** | Resultado operacional realizado vs. previsto |
| **Margem** | % de margem realizada vs. prevista |
| **Inadimplência** | % de boletos em atraso vs. previsto |
| **Clientes** | Base ativa vs. previsão |

> Se o plano do mês não foi preenchido na planilha (aba "Previsao_2026"), os cards mostram só o realizado sem a comparação. Preencha o plano no Sheets antes de sincronizar.

---

## 3. Preencher o planejado no Google Sheets

1. Abra a planilha da Controladoria no Google Sheets.
2. Vá na aba **Previsao_2026**.
3. Preencha as colunas do mês desejado (Receita, Despesas, EBITDA, etc.).
4. Salve a planilha.
5. Volte ao sistema e clique em **Sincronizar**.

---

## 4. Gráficos disponíveis

| Gráfico | O que mostra |
|---|---|
| **Receita mensal** | Barras com realizado e linha de planejado por mês |
| **Evolução de KPIs** | Sparklines por KPI com comparação ao mês anterior |
| **Waterfall** | Composição do resultado (DRE simplificado) |
| **Alertas** | Indicadores com desvio acima do tolerado |

---

## 5. Exportar / compartilhar

O dashboard não tem exportação direta. Para compartilhar:
- Tire um print da tela (Print Screen ou ferramenta de captura).
- Ou copie os dados direto do Google Sheets.

---

## 6. Login na Controladoria

O acesso à Controladoria usa o mesmo login do sistema principal (Gestora Smart). Não é necessário um login separado.

---

## 7. Problemas comuns

| Problema | Causa provável | O que fazer |
|---|---|---|
| KPIs não atualizam | Sincronização não foi executada | Clique em Sincronizar |
| Cards mostram só realizado, sem plano | Aba Previsao_2026 não preenchida no mês | Preencha o Sheets e sincronize |
| Erro de sincronização | Credencial do Google expirada ou revogada | Contate o time técnico para reautenticar |
| Dashboard não carrega | Falta a permissão `can_view_controladoria` | Peça ao admin para adicionar a permissão |
| Dados desatualizados mesmo após sincronizar | Planilha do Sheets não foi salva | Certifique-se que a planilha está salva antes de sincronizar |
