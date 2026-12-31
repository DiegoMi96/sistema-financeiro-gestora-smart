# Auditoria — Módulo Cobrança / Logística (Boletos Itaú)
**Data:** 2026-12-31 | **Escopo:** read-only | **Status:** CONCLUÍDO

---

## Resumo Executivo

O módulo de Cobrança (régua de e-mail + WhatsApp) e Logística (boletos Itaú) é o mais complexo do sistema — mais de 600 linhas de lógica crítica em `cobranca.py` mais `boletos_itau.py`. A implementação é **sólida e bem defendida**: modos de teste, disjuntores, idempotência, proteção contra forjamento de devoluções, janela de horário com feriados. Os achados abaixo são melhorias pontuais, sem bug crítico em produção.

---

## Arquivos Auditados

| Arquivo | Função |
|---|---|
| `backend/app/services/cobranca.py` | Núcleo da régua: feriados, envio, layout |
| `backend/app/services/boletos_itau.py` | Importação e vínculo de PDFs do Itaú |
| `backend/app/services/umbler.py` | Envio WhatsApp via Umbler |
| `backend/app/services/devolucoes.py` | Leitura IMAP para devoluções |
| `backend/app/routers/cobranca.py` | Endpoints da régua |
| `frontend/src/pages/cobranca/` | Telas: Fila, Régua, WhatsApp, etc. |

---

## Achados

### ACHADO 01 — `emails_validos()` descarta silenciosamente endereços além do 3º
**Severidade:** Média | **Arquivo:** `cobranca.py:311-316`

```python
return out[:3]   # silently drops 4th+ emails
```

**Situação:** A função aceita múltiplos e-mails separados por ponto-e-vírgula/vírgula mas limita a 3. Se um cliente tiver 4 e-mails cadastrados, o 4° nunca receberá as cobranças — sem aviso para o analista.

**Impacto potencial:** Contato responsável pelo pagamento pode não receber o e-mail.

**Proposta de melhoria (sem quebrar nada):** Manter o limite de 3, mas no log de envio registrar quantos e-mails foram descartados (campo `info` em `cobranca_envios`). Não mudar a lógica; só adicionar observabilidade. Verificar antes: quantos clientes têm >3 e-mails hoje (SQL simples na tabela de clientes).

---

### ACHADO 02 — Cache de imagens em memória pode causar divergência entre workers
**Severidade:** Baixa | **Arquivo:** `cobranca.py:445,_CACHE`

```python
_CACHE: dict = {}   # module-level, per-worker
```

**Situação:** O dicionário `_CACHE` guarda as imagens dos e-mails em memória. Com 2 workers Docker, cada worker tem seu próprio cache. Se um arquivo de imagem for substituído em deploy rolling, os dois workers podem enviar e-mails com imagens diferentes durante um curto período.

**Impacto:** Visual somente, sem impacto financeiro.

**Proposta (opcional):** Sem urgência. Ao fazer deploy que troque imagens, basta reiniciar ambos os workers juntos (`docker compose restart backend`). Documentar no runbook de deploy.

---

### ACHADO 03 — Cooldowns de rate-limit são por worker (não globais)
**Severidade:** Baixa | **Arquivo:** `routers/cobranca.py` (cooldowns de 10/20/30s)

**Situação:** Os cooldowns implementados para `/gerar` (10s), `/whatsapp/atualizar-estados` (20s) e `/devolucoes/ler` (30s) são variáveis em memória por processo. Com 2 workers, o request pode ser roteado para o worker B imediatamente após o worker A ter retornado 429.

**Impacto potencial:** O usuário pode conseguir disparar a operação duas vezes seguidas se o load balancer alternar workers. Risco prático baixo (nginx usa sticky session de forma implícita se usar upstream hash por IP).

**Proposta (opcional):** Mover cooldown para Redis ou `system_settings` com timestamp, tornando-o global entre workers. Escopo: pequeno (~1 hora). Prioridade baixa.

---

### ACHADO 04 — Cursor de opt-out WhatsApp sem limite de itens por iteração
**Severidade:** Baixa | **Arquivo:** `cobranca.py` (opt-out loop)

**Situação:** "Opt-out do WhatsApp lido em rodízio sem prazo" — o cursor avança até a última mensagem lida. Com milhares de clientes com WhatsApp autorizado, o loop de verificação de respostas pode acumular atraso na rotina de 5 minutos, especialmente se a Umbler responder lentamente.

**Impacto:** Resposta "Não" do cliente pode levar mais tempo para ser processada em cenários de alto volume.

**Proposta:** Adicionar um `LIMIT N` (ex.: 200 itens por rodada) no cursor de verificação de respostas, garantindo que o loop cabe nos 5 minutos disponíveis. Verificar antes: quantos clientes já têm WhatsApp autorizado hoje.

---

### ACHADO 05 — `MOSTRAR_LINHA_DIGITAVEL = False` é constante hardcoded
**Severidade:** Muito Baixa | **Arquivo:** `cobranca.py:325`

```python
MOSTRAR_LINHA_DIGITAVEL = False   # hardcoded, not config
```

**Situação:** A decisão de não mostrar a linha digitável nos e-mails (cliente paga pelo PDF) foi tomada pelo Diego em 23/11/2026 e está hardcoded. Não há risco imediato, mas se precisar voltar a mostrar, exige deploy.

**Proposta:** Mover para `system_settings` como `cobranca_mostrar_linha_digitavel` (padrão 0). Zero urgência, só ergonomia.

---

### ACHADO 06 — Pagamento manual bloqueia cobrança por 3 dias sem confirmação de quitação
**Severidade:** Média | **Arquivo:** `cobranca.py` (lógica de bloqueio por `payment_records`)

**Situação:** Um pagamento registrado manualmente (`payment_records`, últimos 3 dias) impede o envio de cobranças. Isso é correto para pagamentos confirmados. Porém, se o pagamento manual foi registrado por engano e depois corrigido/estornado, o cliente ficará 3 dias sem receber cobranças — e o analista pode não saber que a cobrança parou.

**Impacto potencial:** Cliente com pagamento incorretamente registrado pode não receber lembretes durante o período de graça.

**Proposta:** Na tela de Fila, quando um boleto não foi incluído por "pagamento registrado", mostrar o motivo explicitamente (hoje provavelmente aparece como simplesmente ausente). Não mudar a lógica de 3 dias — ela é uma proteção necessária.

---

### ACHADO 07 — `CICLO_SQL` correto e protegido (confirmado)
**Arquivo:** `boletos_itau.py:117`

```python
CICLO_SQL = "to_char(i.data_vencimento - interval '1 month', 'YYYY-MM')"
```

**Situação:** A fórmula está correta e reflete a regra de negócio: boleto com vencimento em janeiro → ciclo dezembro. Foi incorretamente alterada em um commit (ae9789a) e revertida (90fabbd). Atualmente está correta. **Nenhuma ação necessária.**

---

### ACHADO 08 — Validação de PDF robusta (confirmado)
**Arquivo:** `boletos_itau.py:49-71`

Verificações implementadas:
- Tamanho máximo: 2MB por PDF, 60MB por ZIP
- Assinatura `%PDF-` obrigatória
- `%%EOF` nos últimos 2KB
- Máximo 6 páginas
- PDF criptografado com senha: recusado
- Nunca renderiza/executa — somente extrai texto

**Sem vulnerabilidades de segurança identificadas.** A proteção contra PDFs maliciosos está bem implementada.

---

### ACHADO 09 — Segurança geral da régua (confirmado)
Verificações implementadas e corretas:
- SMTP sem TLS não é aceito
- Apenas portas 587/465/25/2525 (SMTP) e 993 (IMAP)
- Hosts com IP interno são recusados
- Token/senha da Umbler nunca expostos na API (mascarados)
- Modo teste: e-mails vão para `regua_email_teste`, WhatsApp para número de teste
- Devoluções: Message-ID validado (proteção contra forjamento)
- IMAP lido como `BODY.PEEK` (somente leitura, não marca como lido)
- Certificado SSL validado no IMAP

**Sem vulnerabilidades de segurança encontradas.**

---

### ACHADO 10 — Lembrete desligado pode causar confusão ao ligar
**Severidade:** Baixa | **Arquivo:** `cobranca.py` (ETAPAS_PADRAO)

**Situação:** A etapa `lembrete` nasce DESLIGADA (-5 dias). Se um analista ligar manualmente, a lógica de "etapa mais avançada que já vale" já protege contra envio duplo com `vence_hoje`. Porém, o analista pode não perceber a interação entre as etapas e achar que o lembrete "não está funcionando" se `vence_hoje` já foi enviado.

**Proposta:** Adicionar uma nota na tela de configuração da etapa lembrete explicando a interação com `vence_hoje`. Escopo: somente frontend (tooltip ou texto de ajuda).

---

## Pontos Sem Achado (Confirmados Corretos)

| Área | Status |
|---|---|
| Idempotência `unique(etapa, boleto_ref, canal)` | ✅ Correto |
| Disjuntor (3 falhas / ≥30% nas últimas 20) | ✅ Correto |
| Autorização WhatsApp exige `motivo` | ✅ Correto |
| Feriados nacionais + Carnaval + Sexta Santa + Corpus Christi | ✅ Correto |
| Janela 09:00-18:00 apenas dias úteis | ✅ Correto |
| Reconfirma status do boleto antes de enviar | ✅ Correto |
| Advisory lock (um envio por vez por canal) | ✅ Correto |
| Pausa de cliente verificada antes de enviar | ✅ Correto |
| Vínculo de PDF Itaú: CNPJ + vencimento + valor + nosso número | ✅ Correto |
| Upsert no import Itaú (sem UniqueViolation) | ✅ Corrigido (commit 2ea5679) |
| Modo teste não consome chave real de envio | ✅ Correto |
| Remetente padrão `financeiro@gestorasmart.com.br` | ✅ Configurado |

---

## Priorização das Melhorias

| Prioridade | Achado | Esforço |
|---|---|---|
| Média | 01 — Observabilidade de e-mails descartados | 2h backend |
| Média | 06 — Visibilidade do motivo de bloqueio na fila | 2h frontend |
| Baixa | 02 — Documentar restart de workers no deploy de imagens | 30min docs |
| Baixa | 03 — Cooldown global entre workers | 4h backend |
| Baixa | 04 — Limite de itens no cursor WhatsApp | 2h backend |
| Baixa | 10 — Tooltip na etapa lembrete | 1h frontend |
| Muito Baixa | 05 — Configuração da linha digitável | 1h backend |

---

## Conclusão

O módulo de Cobrança/Logística é o mais sofisticado do sistema e demonstra cuidado significativo com segurança, idempotência e proteções operacionais. Nenhum bug crítico foi encontrado. As melhorias sugeridas são de observabilidade e UX, sem impacto financeiro ou de segurança imediatos.
