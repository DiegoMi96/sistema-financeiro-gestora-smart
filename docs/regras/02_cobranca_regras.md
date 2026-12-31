# Regras de Negócio — Régua de Cobrança

> Decisões e critérios do módulo de cobrança (e-mail + WhatsApp).  
> Para o passo a passo operacional, ver `docs/operacional/03_cobranca_manual.md`.

---

## 1. Etapas da Régua

### Etapas padrão e prazos

| Chave | Nome | Offset | Canais padrão | Ativa por padrão |
|---|---|---|---|---|
| `lancamento` | Lançamento do ciclo | — | E-mail | Sim |
| `lembrete` | Lembrete | −5 dias | E-mail | Não |
| `vence_hoje` | Vencimento | 0 dias | E-mail | Sim |
| `atraso` | Em atraso | +3 dias | E-mail | Sim |
| `bloqueio` | Aviso de bloqueio | +7 dias | E-mail | Sim |
| `tarefa` | Tarefa para o analista | +10 dias | Lista interna | Não |
| `consentimento` | Pedido de autorização WA | Antes da 1ª mensagem WA | WhatsApp | Sim |

**Offset** = dias em relação à data de vencimento do boleto. Negativo = antes do vencimento.

### Lógica de progressão

- Cada boleto recebe **apenas a etapa mais avançada** que já é válida. Se o boleto está 4 dias em atraso, pula diretamente para `atraso` (não passa por `lembrete` ou `vence_hoje` que já ficaram para trás).
- **Tolerância de 3 dias (`regua_janela_dias`):** uma etapa gerada até 3 dias após o seu prazo ideal ainda é válida. Isso evita que fins de semana "queimem" etapas.
- **Idempotência:** a combinação `(etapa, boleto_ref, canal)` é única. A mesma etapa nunca é gerada nem enviada duas vezes para o mesmo boleto.
- **Se o boleto for pago:** antes de enviar, o sistema reconfere o status. Boleto pago → mensagem descartada automaticamente.
- **Se o vencimento mudar:** o `boleto_ref` inclui a data de vencimento. Mudou o vencimento → a chave de idempotência muda → as etapas voltam a valer para o novo vencimento.
- **Etapa pode ser pulada?** Sim. Se a etapa foi desligada depois de aprovada (canal desativado na configuração), ou se uma etapa mais avançada já foi enviada para o mesmo boleto, a etapa anterior é automaticamente resolvida (`resolvido`) sem envio.

---

## 2. Regras de Envio

### Janela permitida

- **Dias:** somente dias úteis (segunda a sexta)
- **Horário:** 09:00–18:00 (configurável em `regua_horario_inicio` e `regua_horario_fim`)
- **Sem sábado, domingo e feriados**

### Feriados reconhecidos automaticamente

- Nacionais fixos (1/1, 7/9, 2/11, 15/11, 25/12, etc.)
- Carnaval (segunda e terça)
- Sexta-feira Santa
- Corpus Christi
- Feriados municipais/estaduais extras: configurar em `regua_feriados_extra`

### O que acontece fora da janela

- Mensagem aprovada fora da janela de horário ou em dia não útil: **espera a próxima janela**. Não cancela, não reenvia, não descarta.

### Rate limit e disjuntor de e-mail

- Limite diário de e-mails: configurável em `regua_limite_diario` (padrão: 300)
- Cadência: aproximadamente 1 mensagem por segundo
- Quando o limite diário é atingido: envios param até o dia seguinte. Não há disjuntor automático para e-mail (só para WhatsApp).

---

## 3. Autorização do WhatsApp

### Fluxo de opt-in

1. Antes de qualquer mensagem de cobrança por WhatsApp, o sistema envia **um único pedido de autorização** (etapa `consentimento`, template com botões "SIM" / "NÃO").
2. Resposta lida por consulta periódica a cada ~5 minutos.
3. Resultado:
   - **SIM** → status `aceitou` → cliente passa a receber WhatsApp na régua
   - **NÃO** ou **SAIR** → status `recusou` → cliente não recebe WhatsApp
   - **Qualquer outra resposta** → status `respondeu_outro` → analista decide manualmente na aba WhatsApp

### Autorização manual

- Exige **motivo registrado** (trilha de auditoria)
- O estado anterior é guardado no histórico
- Somente gestor ou admin pode autorizar manualmente

### Opt-out

- Responder "NÃO" ou "SAIR" a qualquer momento → status muda para `recusou`
- Quem recusou só volta a "autorizou" pela ação de um **gestor ou admin** (nunca automático)
- WhatsApp **nunca é aprovado automaticamente** pelo sistema

### Cliente que nunca respondeu

- Mantém status `sem_consentimento`
- Sistema não envia WhatsApp de cobrança (somente e-mail)
- O pedido de autorização é enviado apenas uma vez (não repete)

---

## 4. Clientes Especiais

### Pausar cobrança

- **Quando usar:** cliente em negociação ativa, cliente sensível, cliente que solicitou pausa.
- **Duração:** definida na hora da pausa (data de expiração)
- **O que acontece:** nenhuma etapa é gerada nem enviada para clientes pausados, mesmo que o boleto esteja em aberto
- **Ao expirar:** a pausa some automaticamente; o cliente volta ao fluxo normal na próxima geração de fila

### Clientes isentos

- Não existe categoria formal de "isento permanente" na régua
- Para isentar permanentemente: pausar sem data de expiração (pausa indefinida)

### Prioridade de envio

- Não existe ordenação por valor de dívida. Os envios seguem a ordem da fila gerada.
- Prioridade implícita: etapas mais avançadas (bloqueio antes de atraso) são geradas primeiro no algoritmo.

---

## 5. E-mails

### Destinatário

- E-mail cadastrado no **perfil do cliente** (`client_profiles`)
- Se o endereço estiver na lista `cobranca_emails_invalidos` (bounce permanente), o sistema **não gera nem envia** para esse cliente até o analista liberar

### Remetente

- Atualmente: `financeiro@gestorasmart.com.br` (nome: "Gestora Smart — Contas a Receber")
- Troca para `contasareceber@gestorasmart.com.br` quando o Diego configurar em Configuração → SMTP
- O remetente é fixo por configuração — não varia por etapa

### Tratamento de bounces (devoluções)

| Código | Tipo | Ação |
|---|---|---|
| 5.1.x | Falha permanente (endereço não existe) | Invalida endereço em `cobranca_emails_invalidos` |
| 5.2.2 | Caixa cheia | **Ignorado** (não invalida) |
| 5.7.x | Política (bloqueado pelo servidor) | **Ignorado** (não invalida) |
| 4.x | Falha temporária | **Ignorado** |
| "delayed" | Atraso de entrega | **Ignorado** |

**Por quê só 5.1.x invalida?** Caixa cheia e bloqueios de política são temporários e podem ser resolvidos pelo cliente. Invalidar por esses motivos causaria falsos positivos.

### IMAP

- Leitura **somente leitura** da caixa de entrada do remetente (`INBOX`, `BODY.PEEK` — não marca as mensagens como lidas no servidor)
- Vincula a devolução ao envio original pelo **Message-ID exato** (não aceita curinga nem forjado)
- Roda a cada 15 minutos em background
- IMAP valida certificado SSL; hosts com IP interno são recusados (prevenção SSRF)

### Segurança do SMTP/IMAP

- Trocar servidor SMTP ou usuário **exige digitar a senha de novo**
- SMTP sem criptografia (TLS/SSL): **não aceito**
- Portas SMTP aceitas: 587, 465, 25, 2525
- Porta IMAP aceita: 993
- Senha nunca aparece em log nem é devolvida pela API

---

## 6. Boletos Itaú na Régua

### Critério de inclusão do PDF no e-mail

- **Itaú:** o e-mail sempre tenta anexar o PDF do boleto. Se o PDF não estiver vinculado no sistema, o e-mail sai **sem o anexo** (não é bloqueado). O corpo do e-mail mostra a linha digitável mesmo sem PDF.
- **Asaas:** nunca anexa PDF; sempre gera um botão "Ver fatura e pagar" com o link do Asaas.
- **Os dois nunca aparecem no mesmo e-mail:** cada boleto é de uma origem (Asaas ou Itaú). O template usa `{link}` que é substituído pelo bloco correto conforme a origem.

### Dados desatualizados bloqueiam envio

- Planilha do Itaú mais antiga que **3 dias** (`regua_itau_max_dias`): origem Itaú não gera nem envia
- Sync do Asaas mais antigo que **12 horas** (`regua_asaas_max_horas`): origem Asaas não gera nem envia

Isso evita enviar cobrança para boletos que já foram pagos mas cujo status ainda não foi atualizado no sistema.

---

## 7. Regras de Segurança do Canal WhatsApp

### Por que o limite de 100 msg/5min

- O número de WhatsApp do canal é o **número oficial do financeiro da Gestora Smart**.
- Se perdido ou banido pelo WhatsApp, o impacto vai além do sistema (o número deixa de funcionar para todos os usos da empresa).
- O limite de 100 mensagens por 5 minutos (`whatsapp_limite_5min`) é o máximo configurável — não pode ser ultrapassado.
- Limite diário: começa em 30 (`whatsapp_limite_diario`), aumentar com cautela.
- Apenas **1 mensagem por cliente por dia** — mesmo que o cliente tenha vários boletos em aberto.
- **Um sender por vez:** advisory lock impede dois workers de enviarem ao mesmo tempo.

### O que pode causar bloqueio do número

- Muitas mensagens para números que não têm WhatsApp
- Alta taxa de denúncias como spam
- Templates não aprovados pela Meta
- Exceder limites de envio da Umbler/Meta

### Disjuntor automático (proteção do canal)

O canal é pausado automaticamente se qualquer uma das condições for detectada:

| Condição | Gatilho |
|---|---|
| Falhas consecutivas | 3 falhas seguidas |
| Taxa de falha alta | ≥ 30% de falha nas últimas 20 mensagens |
| Canal restrito/desativado | Umbler reporta status de restrição |

**Ao pausar:** campo `whatsapp_pausado_motivo` registra o motivo.  
**Para religar:** somente **admin** pode reativar o canal após pausa automática.  
**Número "sem WhatsApp":** não conta para o disjuntor (não é falha de entrega).

### Protocolo em caso de bloqueio

1. Admin verifica o motivo em `whatsapp_pausado_motivo`
2. Acessa o painel da Umbler para verificar o status do canal
3. Se o número foi restrito pela Meta: contatar a Umbler antes de religar
4. Desligar `whatsapp_ativo` globalmente até o canal ser restabelecido pela Umbler/Meta
5. Só religar após confirmação do canal ativo no painel da Umbler

> **Regra de ouro:** é melhor não enviar nenhuma mensagem do que arriscar perder o número oficial.
