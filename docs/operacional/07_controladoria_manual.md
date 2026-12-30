# Manual 07 — Controladoria

**Sistema:** controladoria.gestorasmart.com.br (ou link no menu)  
**Perfil:** Miranda (Controller)  
**Frequência:** Mensal e sob demanda

---

## Objetivo

Atualizar os dados financeiros no Google Sheets, sincronizar com o painel da Controladoria e acompanhar os KPIs gerenciais.

---

## Onde Acessar

A Controladoria é acessada em um link separado do sistema principal:
- URL: **controladoria.gestorasmart.com.br**
- Login: o mesmo do sistema principal (gestora-smart)

---

## Como Funciona

O painel da Controladoria exibe:
- **6 KPIs gerenciais** no topo (Receita, Custo, Margem, etc.)
- **Comparativo vs Plano** (Realizado × Previsão do mês)
- **Gráficos de evolução** mensal
- **Alertas** de desvios

Os dados vêm de duas fontes:
1. **Google Sheets** — onde Miranda alimenta os dados reais e o plano
2. **Sistema Gestora Smart** — faturamento e boletos (automático)

---

## 1. Atualizar o Google Sheets

### Dados Realizados

1. Abra a planilha da Controladoria no Google Sheets (link salvo no Drive)
2. Vá para a aba do mês atual
3. Preencha os valores realizados nas colunas correspondentes:
   - Receita bruta
   - Deduções (impostos, etc.)
   - Custo dos serviços
   - Despesas operacionais
   - Resultado final
4. Salve a planilha (Ctrl+S ou automático)

### Plano vs Realizado (aba Previsao_2026)

Para que os cards "Realizado vs Plano" apareçam no painel:

1. Acesse a aba **Previsao_2026** na planilha
2. Localize o mês desejado
3. Preencha as colunas de **Plano** (orçado/previsto)
4. Salve

> Se a coluna de Plano estiver vazia, os cards de comparativo não aparecem no painel.

---

## 2. Sincronizar com o Painel

Após atualizar o Google Sheets:

1. Acesse o painel da Controladoria
2. Clique no botão **Sincronizar** (canto superior direito ou na aba Configurações)
3. Aguarde a mensagem de confirmação
4. Os dados são atualizados em tempo real no painel

> A sincronização leva alguns segundos. Se demorar mais de 1 minuto, verifique a conexão com o Google Sheets nas Configurações.

---

## 3. Verificar os KPIs

### KPIs do topo

Após sincronizar, os 6 cards do topo mostram:

| KPI | O que é |
|---|---|
| Receita Bruta | Total faturado no mês |
| Deduções | Impostos e abatimentos |
| Receita Líquida | Bruta − Deduções |
| Custo dos Serviços | CPV / CMV |
| Margem Bruta | Líquida − Custo |
| Resultado Operacional | Margem − Despesas |

Cada card mostra também:
- **Variação vs mês anterior** (seta verde/vermelha)
- **Variação vs Plano** (se plano preenchido)

---

## 4. Verificar Alertas

O painel mostra alertas automáticos quando:
- Um KPI desvia mais de X% do plano
- Dados de um mês não foram atualizados há mais de 7 dias

Clique no alerta para ver o detalhe e o mês afetado.

---

## 5. Configurar Credenciais do Google Sheets (se necessário)

Se a sincronização falhar com erro de autenticação:

1. Acesse **Configurações** no menu da Controladoria
2. Clique em **Integrações → Google Sheets**
3. Cole a nova credencial (arquivo JSON da Service Account)
4. Clique em **Salvar e Testar**

> As credenciais são gerenciadas pelo Diego (TI). Solicite o novo arquivo se necessário.

---

## Se Der Errado

| Problema | O que fazer |
|---|---|
| "Erro de autenticação" ao sincronizar | Verificar se a credencial do Sheets está válida (pedir para Diego) |
| Dados desatualizados mesmo após sincronizar | Verificar se a planilha correta está configurada em Configurações |
| Cards "vs Plano" mostram zero | Verificar se a aba Previsao_2026 está preenchida para o mês |
| Painel não abre / erro 403 | Verificar login e permissão (pedir para Admin) |
| KPIs mostram valores zerados | A sincronização pode ter falhado — clique em Sincronizar novamente |

---

## Pontos de Atenção

- **A planilha do Google Sheets é a fonte de dados principal** — erros de digitação lá aparecem no painel
- Os dados do sistema (faturamento/boletos) são puxados automaticamente — não precisam ser digitados no Sheets
- O painel da Controladoria tem login **separado** do sistema principal — se esquecer a senha, pedir para Admin resetar
- Manter a aba **Previsao_2026** sempre preenchida para o mês vigente e o próximo
