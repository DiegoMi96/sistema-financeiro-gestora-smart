# Guardião e Controle de Estoque — Manual de Uso

> Para quem é: **Equipe de Operações**, **Suporte Técnico** e **Logística**.
> Quando usar: para consultar acionamentos de consumo crítico (Guardião) e acompanhar entradas/saídas de SIM cards (Estoque).

---

## Guardião

### O que é o Guardião

O Guardião é um sistema de monitoramento de consumo de dados dos SIM cards. Ele identifica clientes com consumo crítico, registra acionamentos e envia alertas para a equipe de operações.

**Acesso:** no menu lateral, clique em **Guardião**. Usa o mesmo login do sistema principal.

---

### Abas do Guardião

| Aba | O que mostra | Permissão |
|---|---|---|
| **Dashboard** | Visão geral de consumo crítico | `can_view_grd_dashboard` |
| **Consumo Crítico** | Clientes acima do limite configurado | `can_view_grd_analises` |
| **Acionamentos** | Alertas criados para a equipe | `can_view_grd_alerts` |
| **Histórico de Acionamentos** | Registro de todos os alertas anteriores | `can_view_grd_history` |
| **Histórico Mensal** | Resumo por mês | `can_view_grd_historico_mensal` |
| **Importar Planilha** | Upload da planilha de consumo | `can_view_grd_upload` |
| **Histórico de Importes** | Arquivos importados anteriormente | `can_view_grd_importacoes` |
| **Linha do Tempo** | Evolução do consumo por cliente | `can_view_grd_timeline` |
| **Não Acionados** | Clientes com consumo crítico sem acionamento | `can_view_grd_nao_acionados` |
| **Histórico de Envios** | E-mails/alertas enviados | `can_view_grd_envios` |
| **Clientes** | Cadastro de clientes no Guardião | `can_view_grd_clientes` |
| **Regras de Consumo** | Limites por operadora e tipo | `can_view_grd_configuracoes` |

---

### Como importar uma planilha de consumo

1. Acesse **Guardião → Importar Planilha**
2. Faça upload da planilha de consumo do período
3. O sistema processa e identifica clientes com consumo acima dos limites
4. Clientes críticos aparecem em **Consumo Crítico**

---

### Como registrar um acionamento

Quando um cliente está com consumo crítico e a equipe precisa agir:

1. Acesse **Guardião → Consumo Crítico** ou **Não Acionados**
2. Encontre o cliente
3. Clique em **Registrar Acionamento**
4. Preencha: tipo de acionamento, observações, responsável
5. Clique em **Salvar**

O acionamento fica registrado em **Acionamentos** e no **Histórico de Acionamentos**.

---

### Configurar limites de consumo

1. Acesse **Guardião → Regras de Consumo**
2. Configure os limites por operadora e tipo de SIM card
3. Clique em **Salvar**

---

## Controle de Estoque

### O que é o Controle de Estoque

O Controle de Estoque acompanha a movimentação de SIM cards: entrada (compra), saída (ativação/envio para cliente) e cancelamentos. Os dados vêm de planilhas Google Sheets.

**Acesso:** no menu lateral, clique em **Controle de Estoque**. Usa o mesmo login do sistema principal.

---

### Abas do Estoque

| Seção | Aba | O que mostra |
|---|---|---|
| **Estoque** | Dashboard | Visão geral de saldos por operadora |
| | Estoque Geral | Inventário completo de SIM cards |
| | Estoque SMART | SIM cards da Gestora Smart |
| | Estoque SMT | SIM cards do SMT |
| | Upload de planilhas | Importar planilhas de entrada |
| **Controle de Saída** | Dashboard | Resumo de saídas |
| | Resumo por operadora | Saídas agrupadas por operadora |
| | Saída do dia | Saídas de hoje |
| | Retornos e Reenvios | SIM cards devolvidos ou reenviados |
| **Cancelamento** | Dashboard | Resumo de cancelamentos |
| | Multa Contratual | Cancelamentos com multa |
| **Configurações** | — | IDs das planilhas Sheets e configurações |

---

### Como importar planilha de entrada (upload)

1. Acesse **Controle de Estoque → Estoque → Upload de planilhas**
2. Selecione o tipo de planilha
3. Faça upload do arquivo
4. O sistema processa e atualiza o inventário

---

### Configurar as planilhas Sheets (admin)

O Controle de Estoque usa várias planilhas Google Sheets como fonte de dados. Para configurar:

1. Acesse **Controle de Estoque → Configurações**
2. Configure o ID de cada planilha:
   - Planilha de Entrada
   - Planilha de Saída
   - Planilha de Cancelamento
3. Clique em **Salvar**

> As planilhas de Saída e Cancelamento ainda precisam de configuração (IDs pendentes desde a implantação em ago/2026).

---

## Situações comuns

| Situação | O que fazer |
|---|---|
| Guardião não carrega | Verifique permissão `can_view_guardiao` com o admin |
| Estoque não atualiza após importação | Aguarde alguns segundos e recarregue a página |
| Aba de Estoque não aparece | Verifique permissão específica da aba com o admin |
| Dados do Sheets desatualizados | Atualize a planilha no Google Sheets e recarregue o sistema |

---

## Veja também

- [06_acessos_manual.md](06_acessos_manual.md) — como dar acesso ao Guardião e Estoque
