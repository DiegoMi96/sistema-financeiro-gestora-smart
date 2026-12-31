# Auditoria — Módulo Cobrança + Boletos Itaú
**Data:** 2026-12-31
**Auditor:** Sistema automatizado (read-only)
**Status:** Concluída

---

## Resumo executivo

O módulo de cobrança apresenta uma arquitetura defensiva sólida. O princípio de separar geração e envio está corretamente implementado em todos os níveis do código: a chave geral `regua_envio_ativo=0` (padrão) e a aprovação manual por item formam uma dupla barreira física, não apenas documental. O modo teste está ativado por padrão e é relido a cada item no loop de envio — mesmo que alguém ligue o envio e esqueça o modo teste ativo, nada vai para clientes reais enquanto `regua_modo_teste=1`. Todos os segredos (SMTP, IMAP, Umbler token, Brevo API key) estão mascarados tanto no audit log quanto nos retornos da API.

Os boletos do Itaú têm o ciclo rolante corretamente implementado: `CICLO_SQL = "to_char(i.data_vencimento - interval '1 month', 'YYYY-MM')"` trata boletos de dezembro que vencem em janeiro como pertencentes ao ciclo 12/2026. O vínculo de PDF exige seleção explícita de ciclo pelo analista e valida CNPJ + vencimento + valor antes de gravar — nada é vinculado "no chute".

Não foram encontradas vulnerabilidades críticas. Os achados mais relevantes são: uso de `requests` síncrono na integração Brevo (risco de exaustão de threads em produção), ausência de verificação de `etapa_ainda_vale` no endpoint de reenvio (risco operacional baixo), e potencial de zip bomb parcialmente mitigado no upload de PDFs. O sistema está em condições de uso seguro com as devidas pendências documentadas.

---

## Seção 1: Régua de Cobrança

### 1.1 Segurança do mecanismo de aprovação

A separação entre gerar e enviar é real no código, não apenas documental:

- `gerar_fila()` — apenas insere linhas na tabela `cobranca_envios` com `status='pendente'`; nenhum e-mail sai daqui
- `processar_aprovados()` — só executa quando `cfg["regua_envio_ativo"] == "1"` (linha 1555 de `cobranca.py`)
- A cada item no loop, a configuração é relida: `cfg = carregar_cfg(db)` (linha 1574) — desligar a chave geral durante um envio em lote para imediatamente

O advisory lock `pg_try_advisory_lock(7731002)` para e-mail e `7731001` para WhatsApp garante que apenas um envio por canal ocorre por vez, em toda a instalação (conexão AUTOCOMMIT, não fica preso em transação).

### Achados

#### 🟡 Importante

**[COB-01] `_enviar_brevo` usa `requests` síncrono com timeout de 30s — risco de exaustão de threads**
Arquivo: `backend/app/services/cobranca.py`, linha 1370
```python
r = requests.post("https://api.brevo.com/v3/smtp/email", ..., timeout=30)
```
Se o método de envio estiver configurado como `brevo` e o Brevo estiver lento, cada e-mail bloqueia um thread do uvicorn por até 30 segundos. Com a instalação atual (2 workers), 2 e-mails simultâneos em modo Brevo podem travar toda a API por 30s.
O SMTP usa `smtplib` com `timeout=30` (linha 1320–1326) — mesma limitação, mas o advisory lock garante que apenas um e-mail sai por vez, tornando o risco menor na prática.
**Recomendação:** Migrar para `httpx.AsyncClient` com `await` em background task assíncrona, ou garantir que o envio via Brevo ocorra em worker dedicado fora dos threads do uvicorn.

---

**[COB-02] `reenviar` não verifica `etapa_ainda_vale` — pode recolocar em fila item já superado**
Arquivo: `backend/app/routers/cobranca.py`, linha 371–384
O endpoint `POST /envios/reenviar` coloca itens com `status='falhou'` de volta para `aprovado` sem verificar se a etapa ainda é válida (boleto pago, vencimento mudado, etapa desligada, etapa superada por etapa mais avançada). O check ocorre apenas na hora do envio (`etapa_ainda_vale` em `processar_aprovados`), então o e-mail não sai; o item vai para `cancelado` com um motivo genérico. O risco operacional é baixo, mas pode gerar confusão quando um analista usa "Reenviar" e o item desaparece da fila sem envio aparente.
**Recomendação:** Adicionar verificação de `etapa_ainda_vale` no endpoint de reenvio, igual ao fluxo de aprovação, e retornar ao analista quantos itens foram descartados e por quê.

---

**[COB-03] E-mails devolvidos processados em duplicata pelos 2 workers do FastAPI**
Arquivo: `backend/app/services/cobranca.py`, seção `regua_loop`
A leitura IMAP ocorre a cada 15 min. Com 2 workers, ambos podem chegar ao passo de leitura IMAP simultaneamente. A tabela `cobranca_devolucoes_lidas` garante idempotência (não invalida o mesmo endereço duas vezes), mas abre duas sessões IMAP simultâneas. Para uma caixa com muitos e-mails devolvidos, isso pode causar lentidão ou conflito de sessão no servidor de e-mail.
**Recomendação:** Usar advisory lock específico para a leitura IMAP (distinto do lock de envio), igual ao já implementado para e-mail e WhatsApp.

---

#### 🟢 Melhoria

**[COB-04] `_enviar_brevo` gera URLs públicas de imagens sem autenticação**
Arquivo: `backend/app/services/cobranca.py`, linha 1356
```python
base_url = cfg.get("sistema_base_url", "https://sistema.gestorasmart.com.br")
html_final = re.sub(r"cid:([a-z-]+)", lambda m: f"{base_url}/api/cobranca/email-assets/{m.group(1)}.png?v={_v}", html)
```
O endpoint `/api/cobranca/email-assets/{nome}` (linha 37 de `cobranca.py` router) serve as imagens sem autenticação — correto para que o Brevo possa carregá-las. As imagens são logos genéricos (sem dados sensíveis). Se `sistema_base_url` não estiver configurado, usa `https://sistema.gestorasmart.com.br` como fallback, o que é o domínio esperado. Risco mínimo.
**Recomendação:** Documentar que a chave `sistema_base_url` precisa estar configurada em `system_settings` para o método Brevo funcionar corretamente em qualquer ambiente que não seja `sistema.gestorasmart.com.br`.

---

**[COB-05] Token da Umbler pode vazar em traceback de exceção de rede**
Arquivo: `backend/app/services/umbler.py`, linha 41
```python
raise UmblerErro(_limpa(f"falha de rede: {type(e).__name__}", token))
```
A função `_limpa` mascara o token corretamente na mensagem da exceção. Porém, o `httpx.HTTPError` original (que pode conter a URL com parâmetros) é capturado mas descartado — apenas o `type(e).__name__` aparece. O risco é baixo porque o token vai no header `Authorization`, não na URL. Mas se um middleware de logging capturar o `cause` da exceção, pode expor dados internos.
**Recomendação:** Verificar se o logger raiz do FastAPI está configurado para não exibir `__cause__` de exceções em produção.

---

### 1.2 Idempotência

Corretamente implementada:
- Chave UNIQUE `(etapa, boleto_ref, canal)` em `cobranca_envios` com `ON CONFLICT DO NOTHING` (linha 870)
- `boleto_ref` inclui o vencimento: `"asaas:{asaas_id}:{due_date}"` — mudança de vencimento gera nova entrada
- Itens enviados em modo teste ficam `modo_teste=true` e ao desligar o modo teste a chave é liberada com sufixo `#teste` + id (linha 674 do router)
- `cobranca_envio_boletos` usa `ON CONFLICT (boleto_ref) DO NOTHING` para o aviso de lançamento

Nenhum achado crítico nesta seção.

---

### 1.3 Modo teste

O isolamento do modo teste está robusto:
- `regua_modo_teste = 1` por padrão em `_DEFAULTS_CFG`
- Verificado a cada item no loop de envio (relê cfg)
- Respostas de WhatsApp em modo teste não alteram `cobranca_whatsapp_consent`
- Devoluções de envios de teste não invalidam endereços (verificado pelo `modo_teste` no registro)
- Ao desligar: `UPDATE cobranca_envios SET boleto_ref = boleto_ref || '#teste' || id WHERE modo_teste AND boleto_ref NOT LIKE '%#teste%'` (linha 674 do router) — libera a chave UNIQUE para o envio real

Nenhum achado nesta seção.

---

### 1.4 WhatsApp — disjuntor e número oficial

O disjuntor funciona com três condições independentes:
1. 3 falhas seguidas
2. ≥ 30% de falha nas últimas 20 mensagens após o último religamento
3. Canal restrito/desativado pelo Umbler (`estado_canal`)

Canal "não encontrado" na lista da Umbler **não** pausa (linha 138 de `umbler.py`: `"ok": True`). Isso é correto — falso negativo na consulta não deve derrubar o canal. A doc confirma a decisão (rev. independente 24/10/2026, ponto 10).

O número do canal (`umbler_from_phone`) é validado ao salvar: apenas um número E.164 brasileiro é aceito (linha 739 do router). Não há como alterar para outro número sem passar pela validação.

Nenhum achado crítico nesta seção.

---

### 1.5 E-mails devolvidos (IMAP)

A leitura IMAP usa `imaplib` com `BODY.PEEK` (readonly flag, não marca como lida). O certificado SSL é validado. Hosts com IP interno são recusados (função `_host_publico` no router, linha 62–75). Porta aceita apenas 993.

A validação de devoluções é seletiva:
- Só 5.1.x invalida o endereço (caixa inexistente, usuário desconhecido)
- 5.2.2 (caixa cheia) e 5.7.x (política) são ignoradas — correto
- Validação pelo Message-ID original exato — evita devoluções forjadas

Nenhum achado nesta seção.

---

### 1.6 Performance da rotina de background

A rotina `regua_loop` roda nos 2 workers a cada 5 minutos. O advisory lock garante que o envio de e-mail e WhatsApp nunca ocorre em paralelo. O gargalo real é o passo de envio e-mail por e-mail com ~1 e-mail/s (limite de ritmo). Com 300 e-mails/dia e janela de 09:00–18:00 (9 horas), o volume atual é confortável.

Ver achado [COB-01] para o risco de bloqueio de threads no modo Brevo.

---

## Seção 2: Boletos Itaú

### 2.1 Ciclo rolante de dezembro

O ciclo é derivado do vencimento menos um mês:
```sql
-- boletos_itau.py, linha 117
CICLO_SQL = "to_char(i.data_vencimento - interval '1 month', 'YYYY-MM')"
```
Um boleto com `data_vencimento = 2027-01-10` tem ciclo `2026-12` — correto pelo design. O upload de PDFs exige seleção explícita do ciclo (mês de emissão), e o sistema verifica se o PDF pertence ao ciclo escolhido antes de gravar. Um PDF de janeiro que pertence a boleto de dezembro não é vinculado ao ciclo errado sem confirmação explícita do analista.

### Achados

#### 🟡 Importante

**[ITU-01] Zip bomb parcialmente mitigado — proporção de compressão não verificada**
Arquivo: `backend/app/services/boletos_itau.py`, linha 172–197
O `expandir_arquivos` limita tamanho por arquivo (2 MB), total expandido (120 MB = `MAX_ZIP * 2`) e quantidade de arquivos (600). Porém, não verifica a razão de compressão do ZIP. Um arquivo ZIP com alta compressão pode usar pouco espaço em disco mas consumir muita memória ao expandir.
Na prática, o limite de 2 MB por PDF (`MAX_PDF`) e 600 arquivos torna o vetor pouco atrativo (máx. ~1,2 GB de PDFs no pior caso). O upload é restrito a analistas autenticados com `can_edit_billing`, o que reduz muito o risco.
**Recomendação:** Adicionar verificação de `info.compress_size > 0 and info.file_size / info.compress_size > 100` (razão de compressão > 100x) para rejeitar ZIPs suspeitos.

---

**[ITU-02] `casar()` — heurística do `nome_token` pode desempatar erroneamente**
Arquivo: `backend/app/services/boletos_itau.py`, linha 162–163
Quando mais de um boleto bate em CNPJ + vencimento + valor e o "nosso número" não desempata, o sistema usa os primeiros 25 caracteres do nome do arquivo (sem extensão e sem prefixo "BOLETO") para tentar identificar o pagador:
```python
com_num = [e for e in elig if _norm_nome(e[0]["pagador"]).startswith(ev["nome_token"][:25])]
```
Se o analista baixar os PDFs do portal Itaú com os nomes originais, isso funciona. Se renomear os arquivos (ex.: para organização por data), o desempate falha e o sistema cai em `ambiguo`, exigindo vínculo manual — comportamento correto e seguro.
Não é um bug, mas o analista precisa estar ciente de que renomear PDFs pode aumentar o trabalho de vínculo manual.

---

**[ITU-03] `pdf_itau()` — comparação de datas usa igualdade estrita**
Arquivo: `backend/app/services/cobranca.py`, linha 1480
```python
if dpdf and datual and dpdf != datual:
    return None, "o vencimento do boleto mudou — suba o PDF novo"
```
Se o banco do Itaú alterar o vencimento por prorrogação (comum em feriados), o PDF fica inválido automaticamente e o e-mail passa para `sem_boleto`. Isso é o comportamento desejado — força o upload do PDF atualizado. Comportamento correto, documentado aqui apenas como ponto de atenção operacional.

---

#### 🟢 Melhoria

**[ITU-04] `_numero_confere` aceita um dígito a mais no final**
Arquivo: `backend/app/services/boletos_itau.py`, linha 110–113
```python
if re.search(r"(?<!\d)" + re.escape(n) + r"\d?$", x):
    return True
```
O padrão `\d?$` aceita um dígito verificador opcional no final. Isso é correto para boletos Itaú (carteira + número + DV). Porém, se dois boletos tiverem números consecutivos (ex.: `1234` e `12345`), `1234` pode ser confundido com `12345` quando o PDF traz o número completo `12345`. Na prática, o desempate por CNPJ + vencimento + valor torna esse cenário improvável.

---

**[ITU-05] Upload de PDF não verifica autoria do boleto pelo CNPJ da empresa**
Arquivo: `backend/app/services/boletos_itau.py`, linha 74–99 (função `extrair_evidencias`)
O CNPJ da empresa (`cnpj_empresa`) é passado para excluir o próprio CNPJ da Gestora Smart da lista de CNPJs candidatos — evita que o PDF seja associado ao CNPJ errado. O valor vem de `system_settings.empresa_cnpj` (linha 1062 do router). Se a chave não estiver configurada, usa `"35.775.152/0001-40"` como fallback hardcoded.
**Recomendação:** Alertar na tela de Configurações se `empresa_cnpj` não estiver configurado, pois o fallback pode ser diferente do CNPJ real da empresa em ambientes clonados/de teste.

---

## Pontos positivos

1. **Separação gerar/enviar** implementada em todos os níveis — arquitetura correta
2. **Modo teste ativado por padrão** e relido a cada item no loop — não há janela de envio acidental
3. **Advisory lock `pg_try_advisory_lock`** — envio serial garantido mesmo com múltiplos workers
4. **Reconfirmação do status do boleto antes de enviar** (`_ainda_em_aberto`) — não envia para quem pagou
5. **Frescor dos dados de pagamento** verificado antes de gerar e enviar — Asaas ≤ 12h, Itaú ≤ 3 dias
6. **IMAP read-only** com `BODY.PEEK` — sem risco de apagar e-mails
7. **SSRF prevention** no SMTP e IMAP — hosts com IP interno são recusados
8. **Segredos mascarados** na API (`GET /config` retorna apenas booleanos) e no audit log
9. **Idempotência em todos os níveis** — UNIQUE constraint + ON CONFLICT DO NOTHING
10. **Disjuntor automático do WhatsApp** com 3 condições independentes
11. **WhatsApp nunca aprovado automaticamente** — toda autorização exige interação humana
12. **Auditoria completa** de todas as ações sensíveis via `AuditLog`
13. **Ciclo rolante do Itaú** corretamente implementado com `data_vencimento - interval '1 month'`
14. **Upload de PDF em dois passos** (analisar → vincular) — sem gravação "no chute"
15. **Validação CNPJ + vencimento + valor** antes de vincular PDF — casar() é defensivo
16. **Trocar SMTP host ou usuário exige nova senha** — previne reuso de credencial em servidor diferente

---

## Pendências conhecidas (pré-existentes, não são bugs)

1. **Webhook da Umbler** não implementado — atualmente usa consulta periódica (~5 min). Estados de entrega podem demorar até 5 min para ser conhecidos.
2. **WhatsApp do aviso de lançamento** não implementado — o lançamento é apenas por e-mail.
3. **Autorização `respondeu_outro`** exige decisão manual do analista na aba WhatsApp — sem resolução automática.
4. **`regua_geracao_automatica = 0`** por padrão — geração diária às 07:00 precisa ser ligada explicitamente após validação.
5. **Remetente ainda é `financeiro@`** — troca para `contasareceber@` pendente de ação do responsável na tela de Configuração.
6. **`sistema_base_url`** não documentada como chave obrigatória para modo Brevo (ver [COB-04]).
