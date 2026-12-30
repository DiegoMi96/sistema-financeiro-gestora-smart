# Comunicação de Cobrança — Documentação Técnica

**Sistema Gestora Smart | Módulo Cobrança**  
Atualizado: 2026-12-30

---

## Visão Geral

A Comunicação de Cobrança (rota `/cobranca`) automatiza o envio de e-mails e WhatsApp para clientes com boletos em aberto. Integra boletos do **Asaas** e do **Itaú** e segue uma régua de cobrança configurável.

**ATENÇÃO:** Gerar e enviar são etapas separadas. Nada sai sem aprovação manual do analista (exceto no modo automático, que nasce desligado).

---

## Arquitetura

### Arquivos principais

| Arquivo | Função |
|---|---|
| `services/cobranca.py` | Núcleo da régua: gerar fila, enviar, conferir, montar e-mail |
| `services/umbler.py` | Envio de WhatsApp via Umbler |
| `services/devolucoes.py` | Leitura IMAP de e-mails devolvidos |
| `services/boletos_itau.py` | Vinculação de PDFs de boletos Itaú |
| `services/conferencia_ciclo.py` | Conferência boleto × ciclo de faturamento |
| `services/carteira.py` | Cartão de visão geral da carteira de boletos |
| `routers/cobranca.py` | Todos os endpoints da cobrança |

### Tabelas do banco de dados

| Tabela | Descrição |
|---|---|
| `cobranca_etapas` | Configuração das etapas da régua (prazo, canais, layout) |
| `cobranca_envios` | Fila de envio e histórico (uma linha por item a enviar) |
| `cobranca_envio_boletos` | Vínculo de boletos ao aviso de lançamento |
| `cobranca_pausas` | Clientes pausados (não recebem cobrança) |
| `cobranca_whatsapp_consent` | Autorização de WhatsApp por cliente |
| `cobranca_emails_invalidos` | E-mails com falha permanente de entrega |
| `cobranca_devolucoes_lidas` | Controle de devoluções IMAP já processadas |
| `cobranca_boletos_itau` | PDFs dos boletos Itaú (BYTEA, em backup do banco) |
| `cobranca_conferencia_validada` | Itens com divergência validada manualmente pelo analista |

---

## Abas da tela

| Aba | Componente | Função |
|---|---|---|
| **Carteira** | `CarteiraTab.jsx` | Visão geral de todos os boletos abertos e pagos recentes |
| **Fila** | `FilaTab.jsx` | Itens aprovados/pendentes para envio |
| **Régua** | `ReguaTab.jsx` | Configuração das etapas de cobrança |
| **Pendências** | `PendenciasTab.jsx` | Clientes sem e-mail, sem PDF, em conferência |
| **Boletos Itaú** | `BoletosItauTab.jsx` | Upload e vinculação de PDFs |
| **WhatsApp** | `WhatsAppTab.jsx` | Respostas de autorização e opt-out |
| **Pausas** | `PausasTab.jsx` | Gerenciar clientes pausados |
| **Configuração** | `ConfigTab.jsx` | SMTP, Umbler, chaves, horários, modo teste |

---

## Fluxo da régua

```
1. GERAÇÃO DA FILA
   /cobranca/gerar (manual) ou automático diário às 07:00 (desligado por padrão)
   Para cada boleto em aberto:
   ├── Verifica conferência boleto × ciclo (status = conferir → não entra)
   ├── Verifica pause do cliente
   ├── Verifica pagamento manual (últimos 3 dias)
   ├── Verifica etapas que já valem (tolerância ±3 dias)
   └── Cria cobranca_envios com status 'pendente'

2. APROVAÇÃO MANUAL
   O analista aprova item a item na aba Fila
   → status: pendente → aprovado

3. ENVIO
   Rotina em background (a cada 5 min):
   ├── Verifica janela de envio (09:00–18:00, dias úteis, sem feriados)
   ├── Verifica chave geral regua_envio_ativo = 1
   ├── Reconfere se boleto segue em aberto
   ├── Reconfere conferência do ciclo
   ├── Verifica pause e pagamento manual
   └── Envia e-mail / WhatsApp

4. PÓS-ENVIO
   ├── E-mail: lê devoluções via IMAP (a cada 15 min)
   ├── WhatsApp: confere estados de entrega (a cada ~5 min)
   └── WhatsApp: lê respostas de autorização
```

---

## Configurações principais (`system_settings`)

| Chave | Descrição | Padrão |
|---|---|---|
| `regua_envio_ativo` | Liga/desliga todo envio | 0 (desligado) |
| `regua_geracao_automatica` | Gera fila automaticamente às 07:00 | 0 (desligado) |
| `regua_modo_teste` | E-mails vão para `regua_email_teste`, WhatsApp para `whatsapp_telefone_teste` | 1 (ligado) |
| `regua_email_teste` | E-mail destino no modo teste | — |
| `regua_horario_inicio/fim` | Janela de envio | 09:00 / 18:00 |
| `regua_limite_diario` | Limite de e-mails por dia | — |
| `regua_feriados_extra` | Feriados municipais/estaduais extras | — |
| `regua_lancamento_desde` | Data mínima de emissão para aviso de lançamento (vazio = desligado) | vazio |
| `regua_lancamento_janela_dias` | Janela de emissão do lançamento (dias) | 10 |
| `whatsapp_ativo` | Liga/desliga WhatsApp | 0 (desligado) |
| `whatsapp_limite_5min` | Máx. mensagens em 5 min | 100 |
| `whatsapp_limite_diario` | Máx. por dia | 30 |

---

## Etapas padrão da régua

| Etapa | Offset | Descrição | Leva boleto |
|---|---|---|---|
| `lancamento` | — | Aviso de novo boleto emitido | Sim (obrigatório) |
| `lembrete` | −5 | Lembrete 5 dias antes do vencimento | Não (desligado por padrão) |
| `vence_hoje` | 0 | Hoje vence seu boleto | Sim |
| `atraso` | +3 | Boleto em atraso | Não |
| `bloqueio` | +7 | Aviso de bloqueio | Não |
| `tarefa` | +10 | Tarefa interna (lista, sem envio) | — |

---

## Boletos Itaú

### Importação mensal (aba Boletos Itaú)
- Upload da planilha Excel do Itaú via `POST /analyst/boletos-itau/upload`
- O ciclo é calculado como `mês anterior ao vencimento` (`CICLO_SQL`)
- Upsert por `nosso_numero` — reimportar é seguro

### Vinculação de PDFs
- Upload de PDFs (ou ZIP) na aba Boletos Itaú
- Sistema extrai texto do PDF (pypdf) e casa por **CNPJ + vencimento + valor**
- Fluxo: **Analisar** (não grava) → **Vincular**
- PDFs ficam em `cobranca_boletos_itau` (BYTEA)
- Status de vínculo: ok, divergente, ambíguo, sem correspondência, já tem PDF

---

## Conferência boleto × ciclo

Regra: a régua só envia e-mail para boleto que bate com um ciclo de faturamento aprovado.

| Campo | Como é calculado |
|---|---|
| **Ciclo do boleto** | Último ciclo APROVADO/FECHADO cujo fim é antes da emissão do boleto |
| **Batimento** | CNPJ do boleto × id_smart do billing_client_summaries; soma de boletos = total_final (tolerância 0,005) |
| **Status conferir** | Qualquer divergência — não entra na aprovação; reconfere a cada geração |
| **Avulsa Asaas** | Descrição sem `[ Competência ...` → automático ok, nunca fica em conferir |

O analista pode validar manualmente um item divergente via `POST /cobranca/envios/validar-ciclo` (exige motivo ≥ 5 caracteres; auditado).

---

## WhatsApp (Umbler)

- Antes da 1ª mensagem: um pedido de autorização com botões Sim/Não
- Respostas lidas periodicamente (consulta à Umbler)
- Autorizações: `aceitou`, `recusou`, `respondeu_outro` (analista decide)
- Quem recusou só volta com autorização manual do gestor/admin (com motivo)
- **Disjuntor:** 3 falhas seguidas ou ≥ 30% de falha nas últimas 20 → pausa o canal automático. Só admin religa.
- O número do canal é o OFICIAL do financeiro da Smart — não pode ser comprometido

---

## Layout dos e-mails

Modelo: `backend/app/services/email_assets/modelo_email.html`  
Imagens: anexadas via `cid:` (não dependem de hospedagem)

Variáveis do template: `{{TITLE}} {{PREHEADER}} {{H1A}} {{H1B}} {{CORPO}} {{SECAO}} {{ANO}}`

Prévia visual disponível na edição de etapa (`POST /cobranca/etapas/{chave}/previa`).

---

## Permissões

| Permissão | Acesso |
|---|---|
| `can_edit_billing` | Analista: ver fila, aprovar, pausar, fazer upload de PDFs |
| `can_approve_billing` | Gestor/Admin: configurar etapas, chaves SMTP/Umbler, e-mail, horários |

---

## Endpoints principais

```
GET    /cobranca/carteira                        → visão geral da carteira
POST   /cobranca/carteira/gerar                  → gerar itens de e-mail manualmente
POST   /cobranca/carteira/previa                 → HTML do e-mail (sem gravar)
GET    /cobranca/envios                          → fila (filtros: origem, hoje, ordem)
POST   /cobranca/gerar                           → gerar fila automática
GET    /cobranca/etapas                          → listar etapas
PUT    /cobranca/etapas/{chave}                  → editar etapa
POST   /cobranca/etapas/{chave}/previa           → prévia do e-mail da etapa
GET    /cobranca/layout-global                   → layout global dos e-mails
PUT    /cobranca/layout-global                   → atualizar layout global
POST   /cobranca/smtp-teste                      → enviar e-mail de teste de layout
POST   /cobranca/envios/validar-ciclo            → validar item divergente manualmente
GET    /cobranca/boletos-itau                    → listar boletos Itaú (filtros: ciclo, status)
POST   /cobranca/boletos-itau/upload             → subir PDFs/ZIP de boletos
GET    /cobranca/boletos-itau/ciclos             → ciclos com boletos em aberto
GET    /cobranca/boletos-itau/{nosso}/pdf        → baixar PDF vinculado
DELETE /cobranca/boletos-itau/{nosso}/pdf        → remover PDF vinculado
GET    /cobranca/pausas                          → listar pausas
POST   /cobranca/pausas                          → pausar cliente
DELETE /cobranca/pausas/{id}                     → remover pausa
GET    /cobranca/whatsapp                        → listar respostas de autorização
POST   /cobranca/whatsapp/{id}/autorizar         → autorizar manualmente (com motivo)
GET    /cobranca/devolucoes                      → listar e-mails devolvidos
PUT    /cobranca/devolucoes/{id}/liberar         → liberar endereço devolvido
GET    /cobranca/config                          → configuração da régua
PUT    /cobranca/config                          → atualizar configuração
```
