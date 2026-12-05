# E-mail do ciclo com boleto/fatura + PDF detalhado + nota fiscal (planejamento — 05/12/2026)

Pedido do Diego: a partir de **janeiro/2027**, o e-mail de lançamento do ciclo leva, para cada cliente:
1. **Boleto** (Itaú → PDF anexado) **ou link da fatura** (Asaas → botão "Ver fatura") — já existe.
2. **PDF detalhado do cliente** (o mesmo do Faturamento → cliente → PDF). O Diego vai mudar o layout desse PDF.
3. **Nota fiscal** (NFS-e).

Regra que não muda: nada sai sozinho — vai para a Fila (aguardando aprovação); envio segue desligado + modo teste
até o Diego ligar.

## O que já existe (levantado no código em 05/12)
- E-mail de lançamento: `services/cobranca.py` → `gerar_lancamento` (1 e-mail por cliente, vários boletos),
  `montar_email_lancamento` (HTML + anexos; Itaú anexa PDF, Asaas põe link `invoice_url`),
  `preparar_lancamento` (segura o e-mail se os anexos passarem de **8 MB**).
- A Fila (`cobranca_envios` + `cobranca_envio_boletos`) não guarda anexos: eles são montados na hora do envio.
  O item **não tem `cycle_id`** — o ciclo do boleto é descoberto pela conferência (`conferencia_ciclo.py`).
- PDF detalhado: **já é gerado no servidor** (`services/pdf_generator.py` → `generate_client_invoice_pdf`, WeasyPrint),
  mas a busca dos dados está dentro do endpoint `GET /billing/cycles/{id}/clients/{id_smart}/pdf`
  (`routers/billing.py`). Precisa virar uma função de serviço para o e-mail poder anexar.
- Envio: SMTP ou Brevo (`cobranca_envio_metodo`). Brevo manda anexo em base64 (+33% de tamanho).
- **Nota fiscal: não existe nada no sistema** (nem integração, nem tabela, nem configuração).

## Esqueleto proposto (a validar com o Diego)
- **Peça 1 — PDF detalhado como anexo:** extrair `pdf_cliente_bytes(db, cycle_id, id_smart)`; o endpoint e o
  e-mail passam a usar a mesma função (o PDF baixado no Faturamento e o anexado ficam idênticos). Item da Fila ganha
  o ciclo (`cycle_id`) para não depender de adivinhar pela data.
- **Peça 2 — Nota fiscal:** depende da resposta de onde a nota é emitida (ver perguntas). Guardar por cliente/ciclo:
  número, situação (emitida/pendente/cancelada), PDF ou link, data. Aba/coluna na Carteira mostrando quem está
  sem nota.
- **Peça 3 — Regra de trava:** e-mail do ciclo só fica "pronto" quando tem boleto/fatura + PDF detalhado + nota
  (ou segue a regra que o Diego escolher para nota atrasada). Coluna "O que falta" da Fila já mostra o motivo.
- **Peça 4 — Limite de tamanho:** a conta dos 8 MB passa a somar boleto + PDF detalhado + nota.
- Prévia do e-mail mostra os 3 anexos/links antes de aprovar.

## Perguntas em aberto
- De onde vem a nota fiscal? (Asaas emite NFS-e / outro emissor / prefeitura / contabilidade)
- Nota vai anexada (PDF) ou como link?
- Se a nota não estiver pronta na hora do e-mail: segura o e-mail ou manda sem e a nota depois?
- Clientes do Itaú também recebem nota pelo mesmo caminho?
- Novo layout do PDF detalhado: fazer antes ou depois de ligar o anexo?
