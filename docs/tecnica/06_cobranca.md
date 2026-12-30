# Módulo Régua de Cobrança

> E-mail + WhatsApp (Umbler Talk) para boletos em aberto (Asaas + Itaú).
> Publicada em 24/10/2026 com **TUDO DESLIGADO** (modo seguro).

---

## 1. Visão Geral

| Item | Detalhe |
|---|---|
| **Canais** | E-mail (SMTP) + WhatsApp (Umbler Talk) |
| **Fontes de boletos** | Asaas + Itaú (importação manual) |
| **Publicado em** | 24/10/2026 |
| **Estado inicial** | Tudo desligado — `regua_envio_ativo = 0`, `whatsapp_ativo = 0` |
| **Remetente atual** | `financeiro@gestorasmart.com.br` (Diego troca para `contasareceber@` quando quiser) |

**Princípio fundamental:** Gerar a fila e enviar são **operações separadas**. Nada sai sem aprovação manual do analista + chave geral ligada.

---

## 2. Arquivos

| Arquivo | Função |
|---|---|
| `backend/app/services/cobranca.py` | Núcleo da régua |
| `backend/app/services/umbler.py` | Integração Umbler (WhatsApp) |
| `backend/app/services/devolucoes.py` | Leitura de e-mails devolvidos (IMAP somente leitura) |
| `backend/app/routers/cobranca.py` | Endpoints REST |
| `frontend/src/pages/cobranca/` | Interface (tabs abaixo) |

### Tabs do Frontend

| Tab | Arquivo | Acesso |
|---|---|---|
| Fila | `FilaTab.jsx` | analista |
| Régua | `ReguaTab.jsx` | gestor/admin |
| WhatsApp | `WhatsAppTab.jsx` | analista |
| E-mails devolvidos | `DevolvidosTab.jsx` | analista |
| Pausas | `PausasTab.jsx` | analista |
| Configuração | `ConfigTab.jsx` | gestor/admin |

---

## 3. Tabelas do Banco

| Tabela | Uso |
|---|---|
| `cobranca_etapas` | Etapas configuradas (prazos, canais, layout, templates) |
| `cobranca_envios` | Fila + histórico de envios (e-mail e WhatsApp) |
| `cobranca_pausas` | Clientes pausados (não recebem régua) |
| `cobranca_whatsapp_consent` | Autorizações de WhatsApp por cliente |
| `cobranca_emails_invalidos` | Endereços com falha permanente 5.x |
| `cobranca_devolucoes_lidas` | Devoluções processadas pelo IMAP |

---

## 4. Etapas Padrão

| Etapa | Offset | Canais padrão |
|---|---|---|
| Lembrete | -5 dias | E-mail + WhatsApp |
| Vence hoje | 0 | E-mail + WhatsApp |
| Atraso | +3 dias | E-mail + WhatsApp |
| Bloqueio | +7 dias | E-mail + WhatsApp |
| Tarefa | +10 dias | Só lista interna (desligada) |

**Regras:**
- Cada boleto recebe só a etapa **mais avançada** que já vale
- Janela de tolerância: 3 dias entre etapas
- `boleto_ref` inclui o vencimento → mudou vencimento: etapas voltam a valer
- Idempotência: `UNIQUE (etapa, boleto_ref, canal)`
- Canais por etapa são independentes (e-mail pode ser desligado se etapa tem `wa_template_id`)

---

## 5. Chaves de Configuração (`system_settings`)

| Chave | Default | Descrição |
|---|---|---|
| `regua_envio_ativo` | `0` | Liga/desliga envios globalmente |
| `regua_modo_teste` | `1` | Modo teste (redireciona e-mails e WhatsApp para endereços de teste) |
| `regua_email_teste` | — | E-mail destino em modo teste |
| `regua_geracao_automatica` | `0` | Gerar fila automaticamente às 07:00 |
| `regua_limite_diario` | — | Limite diário de e-mails |
| `regua_horario_inicio` | `09:00` | Início da janela de envio |
| `regua_horario_fim` | `18:00` | Fim da janela de envio |
| `regua_feriados_extra` | — | Feriados extras (municipais/estaduais) |
| `whatsapp_ativo` | `0` | Liga/desliga WhatsApp |
| `whatsapp_telefone_teste` | — | Telefone destino em modo teste |
| `whatsapp_limite_diario` | `30` | Limite diário de WhatsApp |
| `whatsapp_limite_5min` | `100` | Limite por 5 minutos (máx. 100) |

> SMTP, IMAP e token Umbler ficam em `system_settings`, **mascarados na API**. Nunca pedir esses valores diretamente.

---

## 6. Janela de Envio

- Dias úteis, **09:00–18:00**
- Sem sábado, domingo e feriados
- Feriados calculados: nacionais + Carnaval seg/ter + Sexta Santa + Corpus Christi
- Extras em `regua_feriados_extra`
- Aprovado fora da janela: **espera a próxima janela** (não cancela)

---

## 7. Modo Teste

- Ligado por padrão (`regua_modo_teste = 1`)
- E-mails vão para `regua_email_teste` (não para o cliente)
- WhatsApp vai para `whatsapp_telefone_teste`
- Respostas de WhatsApp em modo teste **NÃO** alteram autorizações
- Devoluções de envios de teste **NÃO** invalidam endereços de clientes
- Ao desligar o modo teste: a chave (etapa+boleto+canal) dos itens de teste é liberada (`#teste`), permitindo reenvio real

---

## 8. WhatsApp — Fluxo de Consentimento

1. Antes da 1ª mensagem: envia UM pedido de autorização (template com botões Sim/Não)
2. Resposta lida por consulta periódica (~5 min)
3. **Sim** → `aceitou`; **Não/SAIR** → `recusou`; **Outra** → `respondeu_outro` (analista decide)
4. Autorização manual exige **motivo** registrado (trilha de auditoria)
5. Quem recusou só volta a "autorizou" pela mão de gestor/admin
6. WhatsApp **nunca** é aprovado automaticamente

---

## 9. Disjuntor do Canal WhatsApp

Pausa automática se:
- 3 falhas seguidas, **OU**
- ≥ 30% de falha de entrega nas últimas 20 mensagens, **OU**
- Canal restrito/desativado pelo Umbler

> ⚠️ **O número do canal é o OFICIAL do financeiro da Smart — não pode ser perdido.**
> Só admin religa o canal após pausa automática.

---

## 10. E-mails Devolvidos (IMAP)

- Leitura **somente leitura** (`INBOX` readonly, `BODY.PEEK`)
- Reconhece RFC 3464 e texto livre
- Falha permanente **5.x** → invalida endereço em `cobranca_emails_invalidos`
- 4.x / "delayed" → **ignorada**
- Régua não envia para endereço inválido até analista liberar na aba "E-mails devolvidos"
- IMAP valida certificado SSL; hosts com IP interno são recusados

---

## 11. Layout dos E-mails

- Template: `backend/app/services/email_assets/modelo_email.html`
- Marcadores: `{{TITLE}} {{PREHEADER}} {{H1A}} {{H1B}} {{CORPO}} {{SECAO}} {{ANO}}`
- Imagens (PNG) **anexadas via `cid:`** — sem dependência de hospedagem externa
- **Itaú:** PDF anexado + linha digitável
- **Asaas:** botão "Ver fatura e pagar"
- Nunca os dois no mesmo e-mail (a frase `{link}` segue a origem dos boletos)

### Prévia Visual
- `POST /cobranca/etapas/{chave}/previa` → retorna HTML montado com cliente fictício
- Frontend: componente `PreviaEmail` em `ReguaTab.jsx`, iframe `sandbox` com `srcDoc`, 640px

---

## 12. Rotina Background (`regua_loop`)

Executa a cada **5 minutos** nos 2 workers do FastAPI. Passos:

1. Gerar fila (se automático ligado)
2. Conferir estado do canal WhatsApp
3. Atualizar estados das mensagens WhatsApp
4. Ler devoluções IMAP (a cada 15 min)
5. Aprovar etapas automáticas de e-mail (se configurado)
6. Enviar itens aprovados dentro da janela de horário

Tudo idempotente — pode rodar múltiplas vezes sem duplicar envios.

---

## 13. Permissões

| Permissão | Perfil | Acesso |
|---|---|---|
| `can_edit_billing` | analista | Fila, aprovar, pausar |
| `can_approve_billing` | gestor/admin | Etapas, chaves, e-mail, Umbler, configuração |

---

## 14. Endpoints Principais

| Método | Path | Descrição |
|---|---|---|
| GET | `/cobranca/fila` | Lista fila de envios |
| POST | `/cobranca/gerar` | Gera fila (cooldown 10s) |
| PUT | `/cobranca/fila/{id}/aprovar` | Aprova item para envio |
| GET | `/cobranca/etapas` | Lista etapas configuradas |
| PUT | `/cobranca/etapas/{chave}` | Atualiza etapa (canais, layout, prazos) |
| POST | `/cobranca/etapas/{chave}/previa` | Prévia HTML da etapa |
| GET | `/cobranca/pausas` | Lista pausas |
| POST | `/cobranca/pausas` | Cria pausa |
| DELETE | `/cobranca/pausas/{id}` | Remove pausa |
| GET | `/cobranca/whatsapp/consentimentos` | Lista consentimentos por cliente |
| POST | `/cobranca/whatsapp/atualizar-estados` | Atualiza estados WhatsApp (cooldown 20s) |
| GET | `/cobranca/devolucoes` | Lista e-mails devolvidos |
| POST | `/cobranca/devolucoes/ler` | Lê IMAP (cooldown 30s) |
| GET | `/cobranca/config` | Configurações da régua |
| PUT | `/cobranca/config` | Atualiza configurações |
| GET | `/cobranca/layout-global` | Layout global dos e-mails |
| PUT | `/cobranca/layout-global` | Atualiza layout global (só gestor/admin; https obrigatório) |

---

## 15. Regras de Segurança dos E-mails

- Devolução só válida com **Message-ID original exato** (não aceita curinga/forjado)
- Só falha 5.1.x invalida endereço (5.2.2 caixa cheia, 5.7.x política: **não** invalidam)
- Trocar servidor SMTP ou usuário exige digitar a senha de novo
- Hosts com IP interno são recusados (prevenção SSRF)
- Portas SMTP aceitas: 587, 465, 25, 2525
- Porta IMAP aceita: 993
- SMTP sem criptografia: **não aceito**
- Endereço Umbler: **fixo** (`umbler.BASE_PADRAO`) — não pode ser alterado pelo usuário
