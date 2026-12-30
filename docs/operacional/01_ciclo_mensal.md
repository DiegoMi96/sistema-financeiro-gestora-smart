# Manual Operacional — Calendário Mensal

## Objetivo

Descrever as tarefas que devem ser executadas a cada semana/data do mês para manter o ciclo de faturamento e cobrança funcionando corretamente.

---

## Visão geral do ciclo rolante

O ciclo da Gestora Smart não é o mês calendário. Os **boletos vencem entre os dias 10, 15, 20 e 25** de cada mês, referentes ao ciclo do **mês anterior**:

| Exemplo | Ciclo | Vencimento dos boletos |
|---|---|---|
| Ciclo de dezembro/2026 | Faturado em dezembro | Boletos vencem em janeiro/2027 |
| Ciclo de novembro/2026 | Faturado em novembro | Boletos vencem em dezembro/2026 |

---

## Calendário de tarefas

### Semana 1 do mês (dias 1–7)

| Quando | Tarefa | Quem | Onde |
|---|---|---|---|
| Dia 1–3 | Baixar extrato Itaú dos boletos que venceram no mês anterior | Financeiro | Portal Itaú → Sistema (upload) |
| Dia 1–3 | Verificar sincronização do Asaas (boletos pagos aparecem?) | Financeiro | Dashboard → Painel |
| Dia 1–5 | Aprovar fila de cobranças da régua (boletos vencidos) | Financeiro | Faturamento → Cobrança → Fila |
| Dia 3–5 | Conferir comissionamento dos analistas (vencimentos do mês anterior) | Gestor | Faturamento → Comissionamento de Analistas |

### Semana 2 do mês (dias 8–14)

| Quando | Tarefa | Quem | Onde |
|---|---|---|---|
| Dias 8–9 | Preparar os 7 arquivos do faturamento (base, cancelamentos, fretes, vencimentos, atenção, SMS, mensageria) | Financeiro | Planilhas internas |
| Dia 10 (ou próximo dia útil) | Processar novo ciclo de faturamento | Financeiro | Faturamento → Novo Faturamento |
| Após processar | Revisar ciclo: verificar totais, ajustes, discrepâncias | Gestor + Financeiro | Faturamento → detalhe do ciclo |
| Após revisão | Aprovar ciclo | Gestor | Faturamento → Aprovar |

### Semana 2–3 do mês (dias 10–20)

| Quando | Tarefa | Quem | Onde |
|---|---|---|---|
| Após aprovação | Gerar remessa Asaas e enviar cobranças (ou usar importação) | Financeiro | Faturamento → Importação |
| Dias 10–25 | Monitorar vencimentos e aprovar envios da régua de cobrança | Financeiro | Cobrança → Fila |
| A cada vencimento (10, 15, 20, 25) | Verificar recebimento e atualizar comissionamento | Financeiro | Comissionamento de Analistas |

### Semana 4 do mês (dias 20–fim)

| Quando | Tarefa | Quem | Onde |
|---|---|---|---|
| Dias 20–25 | Validar extrato Itaú dos vencimentos do mês (boletos recentes) | Financeiro | Upload extrato Itaú |
| Último dia útil | Conferir KPIs na Controladoria | Gestor | Controladoria → Resumo Executivo |
| Fim do mês | Verificar clientes pausados na régua de cobrança | Financeiro | Cobrança → Pausas |

---

## Checklist rápido — antes de fechar o mês

- [ ] Extrato Itaú importado (todos os vencimentos do mês)
- [ ] Ciclo novo processado e aprovado
- [ ] Cobranças enviadas (Asaas + régua de e-mail/WhatsApp)
- [ ] Comissionamento dos analistas conferido
- [ ] Ajustes manuais aprovados (sem pendências em aberto)
- [ ] Painel da Controladoria atualizado com os dados do Google Sheets

---

## Notas importantes

- O ciclo de **dezembro** inclui boletos com vencimento em **janeiro** — isso é normal (ciclo rolante)
- O extrato Itaú deve cobrir os vencimentos do mês; para ver o ciclo de dezembro no sistema, é preciso um extrato com datas de janeiro
- Nunca aprovar um ciclo sem conferir pelo menos os totais por status (Ativo, Cancelamento, Suspenso)
- A régua de cobrança fica desligada por padrão — ativar com cuidado, apenas após validação em modo teste
