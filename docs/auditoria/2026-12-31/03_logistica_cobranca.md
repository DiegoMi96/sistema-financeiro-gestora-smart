# Auditoria — Módulo Logística / Régua de Cobrança / Boletos Itaú
**Data:** 2026-12-31  
**Escopo:** Régua de cobrança (e-mail + WhatsApp), importação de boletos Itaú, Asaas  
**Arquivos lidos:** `backend/app/routers/cobranca.py` (grep + trechos), `frontend/src/pages/cobranca/BoletosItauTab.jsx`

---

## Resumo Executivo

A régua de cobrança é o módulo mais recente e bem implementado do sistema. Foi publicada em 24/10/2026 com todos os controles desligados por padrão — uma decisão arquitetural correta para evitar disparo acidental. Os pontos de atenção são operacionais, não de segurança.

A importação de boletos Itaú foi corrigida anteriormente (UniqueViolation, escopo de DELETE, coluna Nº Boleto) e está estável. O maior risco operacional é o número de WhatsApp do canal oficial: se for perdido, toda a régua de WhatsApp para.

---

## Achados

### [ALTO] Número oficial de WhatsApp — risco operacional crítico
**Arquivo:** `backend/app/services/umbler.py`  
**Severidade:** ALTO (operacional)  
**Detalhe:** A régua de WhatsApp usa o número oficial do financeiro da Smart via API Umbler. Se esse número for perdido (banimento pela Meta, perda de acesso à conta Umbler), toda a régua de WhatsApp para imediatamente, sem fallback.  
**Solução proposta:** (1) Ter um segundo número de WhatsApp Business registrado como backup na mesma conta Umbler. (2) Garantir que o acesso à conta Umbler está em e-mail corporativo da empresa, não pessoal do Diego. (3) Documentar o processo de recuperação.

---

### [MÉDIO] Fila de cobrança sem monitoramento de saúde em produção
**Arquivo:** `backend/app/services/cobranca.py` (`regua_loop`)  
**Severidade:** MÉDIO  
**Detalhe:** A rotina `regua_loop` roda a cada 5 minutos nos 2 workers do gunicorn. Se um dos workers travar ou o advisory lock ficar preso, não há alerta automático. O disjuntor pausa o canal em caso de falhas consecutivas, mas isso não notifica o analista proativamente.  
**Solução proposta:** Adicionar um endpoint de health check (`GET /cobranca/health`) que retorne o timestamp do último ciclo de execução bem-sucedido. Se estiver parado há mais de 15 minutos, alertar na tela de Configuração da régua.

---

### [MÉDIO] Geração automática de fila desligada — risco de esquecimento
**Arquivo:** `backend/app/routers/cobranca.py`  
**Severidade:** MÉDIO  
**Detalhe:** A geração automática diária (`regua_geracao_automatica`) nasce desligada. Quando for ligada, o analista ainda precisa aprovar cada envio manualmente (a menos que `aprovacao_automatica_email` seja ativada). O processo de "ligar progressivamente" pode ser esquecido.  
**Solução proposta:** Criar um checklist de ativação na tela de Configuração da régua, com status visual de cada item (geração automática, envio ativo, WhatsApp ativo, modo teste). Já existe parcialmente, mas pode ser mais explícito.

---

### [BAIXO] Logs de envio do IMAP lidos como BODY.PEEK (read-only) — OK, mas confirmar
**Arquivo:** `backend/app/services/devolucoes.py`  
**Severidade:** BAIXO  
**Detalhe:** O IMAP é configurado como somente leitura (`BODY.PEEK`) — correto. Verificar se o servidor IMAP do provedor atual (financeiro@gestorasmart.com.br) suporta a leitura por Message-ID sem marcar e-mails como lidos.

---

### [BAIXO] Feriados extras municipais/estaduais não configurados
**Arquivo:** `backend/app/services/cobranca.py` (`_dia_util`)  
**Severidade:** BAIXO  
**Detalhe:** A régua calcula feriados nacionais + Carnaval/Sexta Santa/Corpus Christi automaticamente. Feriados municipais de SP (onde a empresa opera) precisam ser adicionados em `regua_feriados_extra` via Configurações, mas não estão configurados.  
**Solução proposta:** Configurar os feriados municipais relevantes (Aniversário de SP, 09/07, etc.) na tela de Configuração da régua.

---

## Fluxo da Régua (referência)

```
Gerar fila (manual ou automático 07:00)
  → Analista aprova na aba "Fila"
    → regua_loop (a cada 5 min) envia dentro da janela (09:00–18:00, dias úteis)
      → E-mail: via SMTP + template HTML com imagens inline
      → WhatsApp: via API Umbler, só para quem autorizou
        → Verificação de entrega a cada ~5 min
        → Devoluções lidas a cada 15 min via IMAP
```

---

## Importação de Boletos Itaú

**Estado:** Estável após correções anteriores.  
**Formato suportado:** Relatório Itaú de 13 colunas (sem coluna Descrição, Seu Número vazio, Nosso Número = nº do boleto).  
**Correções aplicadas:**
- `uploaded_at` travado: corrigido
- Coluna "Nº Boleto" exibida: corrigido
- UniqueViolation na reimportação: DELETE com escopo correto antes do INSERT
- Vinculação por `nosso_numero` (não por `seu_numero`): correto

---

## Pontos Positivos

- Publicada com TUDO DESLIGADO — sem risco de disparo acidental
- Advisory locks (7731001 WhatsApp, 7731002 E-mail) em conexão AUTOCOMMIT — correto para evitar deadlock
- Disjuntor automático: 3 falhas seguidas ou 30% de taxa de falha → pausa o canal
- Idempotência via `unique(etapa, boleto_ref, canal)`
- Modo teste não consome autorizações reais nem invalida endereços
- Devolução de e-mail: só invalida endereço em falha permanente 5.1.x (não 5.2.2 / 5.7.x / 4.x)
- IMAP read-only — nunca modifica a caixa de e-mail
- Sanitização de e-mail e telefone antes de enviar
- Fila com aprovação manual — analista tem controle de cada envio

---

## Pendências Conhecidas

- Webhook da Umbler (hoje consulta periódica de estados — mais lento e consome quota)
- Ativar a régua progressivamente: (1) ligar geração automática, (2) testar e-mail real, (3) testar WhatsApp
- Configurar feriados municipais de SP em `regua_feriados_extra`
- Substituir `financeiro@` por `contasareceber@` como remetente quando o Diego confirmar
