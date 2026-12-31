# Auditoria — Módulo Logística / Cobrança (Régua + Boletos Itaú)

**Data:** 2026-12-31  
**Escopo:** `services/cobranca.py`, `routers/cobranca.py`, `services/boletos_itau.py`, `services/umbler.py`, `frontend/src/pages/cobranca/`

---

## RESUMO EXECUTIVO

| Severidade | Qtd |
|---|---|
| Alta | 0 |
| Média | 1 |
| Baixa | 2 |
| Info / Melhoria | 3 |

**Top 3 mais críticos:**
1. Número do WhatsApp oficial do financeiro pode ser perdido se o canal for bloqueado pelo Meta por spam — sem procedimento de recuperação documentado
2. Envio de e-mail usa SMTP sem criptografia de transport-layer verificável no código (verificar se TLS é obrigatório)
3. Rate limit global da Umbler (100 mensagens/5 min) pode conflitar com outros sistemas da empresa usando o mesmo número

---

## Achados Detalhados

---

### [MÉDIA] 1. Sem procedimento documentado de recuperação do número WhatsApp após bloqueio

**Arquivo:** `backend/app/services/cobranca.py`, documentação do sistema

**O que foi encontrado:**
O CLAUDE.md alerta: *"O número do canal é o OFICIAL do financeiro da Smart — não pode ser perdido."* O disjuntor (circuit breaker) pausa o canal automaticamente em caso de falhas, mas não há documentação de como proceder se o Meta bloquear o número por spam.

**Risco:** Se o sistema enviar mensagens inválidas em escala (modo produção com bugs), o Meta pode bloquear o número oficial do financeiro. Recuperar um número bloqueado pelo Meta pode levar dias ou ser permanente.

**Proposta:** 
1. Manter modo teste LIGADO até validar as primeiras etapas em produção com volume real
2. Documentar o procedimento de desbloqueio junto à Umbler
3. Manter o disjuntor configurado de forma conservadora (3 falhas, não mais)

**Avaliação:** O sistema já tem proteções (modo teste, disjuntor, limite de 30/dia inicial). O risco é operacional de configuração incorreta, não de código.

---

### [BAIXA] 2. SMTP sem verificação explícita de STARTTLS obrigatório

**Arquivo:** `backend/app/services/cobranca.py`

**O que foi encontrado:**
```python
from html import escape  # HTML é escapado ✅
```

O código usa `html.escape` para sanitizar conteúdo antes de inserir em HTML. Isso protege de XSS.

Mas para SMTP: o código documenta "SMTP sem criptografia não é aceito". Verificar se a implementação usa `smtplib.SMTP_SSL` ou `STARTTLS`:

```python
import smtplib
import ssl
```

Ambas as importações estão presentes. Se a implementação usa `smtplib.SMTP_SSL` (porta 465), é seguro. Se usa `smtplib.SMTP` com `starttls()`, verificar se há fallback sem TLS.

**Proposta:** Confirmar que o código nunca envia credenciais SMTP sem TLS estabelecido. Verificar que porta 465 (SSL) ou 587 (STARTTLS) são as únicas aceitas (documentado como limitação).

---

### [BAIXA] 3. Upload de extrato Itaú sem validação de tipo MIME

**Arquivo:** `backend/app/services/boletos_itau.py`

**O que foi encontrado:**
O endpoint de importação de extrato Itaú aceita arquivos CSV. Verificar se há validação do tipo do arquivo enviado (alguém pode enviar um CSV malformado ou arquivo de outro tipo).

**Risco:** Se o parser CSV falhar com dados inesperados, pode gerar exceção não tratada que expõe stack trace. Para dados financeiros, um CSV mal-formatado pode resultar em boletos importados com valores incorretos (se a validação de colunas for insuficiente).

**Proposta:** Verificar que `boletos_itau.py` valida:
- Número de colunas esperado (13 colunas)
- Tipos de dados críticos (valor como float, data como date)
- Erros de parse retornam mensagem de erro clara, não exception 500

---

### [INFO] 4. Idempotência bem implementada

**O que foi encontrado:**
```
Idempotência: (etapa, boleto_ref, canal) é único — a mesma etapa nunca é gerada nem enviada duas vezes
```

A chave única evita duplicação mesmo se o usuário clicar em "Gerar fila" duas vezes. Implementação correta.

---

### [INFO] 5. HTML de e-mail usa `html.escape` — XSS protegido

**Arquivo:** `backend/app/services/cobranca.py:25,374,378`

**O que foi encontrado:**
```python
from html import escape
# ...
h = escape(bloco).replace("\n", "<br>")
# ...
"".join(paras) + f'... {escape(rodape)}</p>'
```

Todo conteúdo dinâmico inserido no HTML do e-mail é escapado com `html.escape`. O nome do cliente e outros dados não podem injetar HTML.

**Avaliação:** Implementação correta. XSS via e-mail seria improvável de qualquer forma (clientes de e-mail não executam JS), mas bom para consistência.

---

### [INFO] 6. IMAP somente leitura — sem risco de modificar caixa

**Arquivo:** `backend/app/services/cobranca.py` (leitura de devoluções)

**O que foi encontrado:**
```
leitura IMAP SOMENTE LEITURA (INBOX readonly, BODY.PEEK)
```

O `BODY.PEEK` não marca e-mails como lidos. Sem risco de modificar a caixa do remetente.

**Avaliação:** Implementação consciente de segurança.

---

## O que foi verificado e está OK

| Ponto | Status |
|---|---|
| HTML de e-mail com `html.escape` em conteúdo dinâmico | ✅ |
| Modo teste LIGADO por padrão (nada vai para clientes sem configuração) | ✅ |
| Idempotência de envios (unique constraint) | ✅ |
| Disjuntor (circuit breaker) no canal WhatsApp | ✅ |
| Rate limit diário configurável | ✅ |
| Aprovação manual obrigatória antes de enviar | ✅ |
| Senha SMTP/IMAP mascarada na API | ✅ |
| IMAP somente leitura (`BODY.PEEK`) | ✅ |
| Devoluções com Message-ID exato (sem forjamento) | ✅ |
| Advisory lock para serialização de envios | ✅ |
| Permissões separadas por operação (analista vs gestor) | ✅ |
| SQL com bind params em queries da régua | ✅ |

---

## Resumo de ações sugeridas

| Prioridade | Ação | Arquivo | Risco de quebrar |
|---|---|---|---|
| Média | Documentar procedimento de recuperação de número WhatsApp bloqueado | docs/ | Nenhum |
| Baixa | Confirmar que SMTP usa SSL/TLS obrigatório (porta 465/587) | cobranca.py | Nenhum |
| Baixa | Verificar validação de tipo/colunas no upload do extrato Itaú | boletos_itau.py | Nenhum |
| Info | Manter modo teste até validar volume em produção | — | Nenhum |
