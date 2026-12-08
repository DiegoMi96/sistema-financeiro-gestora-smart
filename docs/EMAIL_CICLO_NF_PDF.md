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

## Decisões do Diego (07/12/2026)
- **Nota fiscal:** hoje é emitida no **Conta Azul**; pode mudar para o **Omie** se precisar. Vai **anexada em PDF**.
  Fica para depois da reunião de 08/12 (Peça 2 em espera).
- **PDF detalhado vai mudar de layout:** entram **CBS e IBS** (reforma tributária). O Diego manda o modelo.
  O layout novo entra só em `services/pdf_generator.py` — o anexo do e-mail e o download do Faturamento mudam juntos.

## Feito em 07/12/2026 (Peça 1 + Peça 4, sem depender do layout)
- `services/fatura_pdf.py` → `pdf_cliente(db, cycle_id, id_smart)`: fonte única do PDF; o endpoint
  `GET /billing/cycles/{id}/clients/{id_smart}/pdf` passou a usar a mesma função (mesmo arquivo de antes).
- Ciclo do e-mail: `conferencia_ciclo.ciclos_do_item(db, e)` (a mesma conferência boleto × ciclo que já roda antes de enviar);
  o item da Fila não ganhou `cycle_id`.
- `cobranca.detalhamento_lancamento`: com a chave **"Anexar o PDF detalhado do cliente"** (Configuração → Aviso de
  lançamento; `regua_anexar_detalhamento`, **desligada** por padrão) o e-mail do lançamento leva
  `Detalhamento_MM-AAAA_<cliente>.pdf` + selo "PDF anexado · Detalhamento da fatura" abaixo da tabela.
  Sem PDF (ciclo não identificado, cliente fora do ciclo, erro ao gerar) **não sai**: fica "sem boleto" com o motivo.
- Limite de 8 MB soma boletos do Itaú + PDF(s) detalhado(s). Prévia da Fila mostra o anexo.
- Ligar a chave só depois do layout novo (CBS/IBS) aprovado.

## Tributos na fatura (07/12/2026)
- Configurações → Empresa → **Tributos destacados na fatura** (`system_settings.tributos_fatura`, JSON;
  `services/tributos.py`). Vem com CBS, IBS (E), IBS (M), ISS, PIS, COFINS, ICMS sem alíquota; "+ Adicionar tributo".
- Só aparece no PDF o que tiver alíquota > 0 e "vale a partir de" ≤ competência (mesmo nome repetido = histórico).
- **Decisão do Diego: todos calculados por fora** (vão usar só CBS/IBS): base = valor ÷ (1 + Σ alíquotas da origem);
  tributo = base × alíquota. Valor da fatura não muda.
- Conferência com o modelo (Fatura 933): Linhas batem (CBS 11.943,18 × modelo 11.943,17 — modelo trunca, sistema
  arredonda); Serviços do modelo (CBS 10,53 / IBS 0,09 sobre 106,50) só batem com mais ~2% na base (ISS?) — perguntar.
- Quadro "Tributos incluídos" no PDF entra junto com o layout novo (pendente).

## Layout novo do PDF (07/12/2026) — vale a partir da competência de DEZEMBRO/2026
- `pdf_generator.LAYOUT_V2_DESDE = (2026, 12)` → `_html_v2`; ciclos anteriores seguem no layout antigo (documento já
  enviado não muda). Exemplo: `docs/fatura_layout_novo_exemplo.pdf` (números do modelo + ajuste e desconto de frete).
- FATURA Nº · Linhas Ativas (Locação) · Outros Valores das Linhas (cancelamento, pré-ativo, uso adicional, parcelas do
  Clube com selo) · Subtotal Linhas · Serviços (SMS, mensageria, frete, desconto do frete 20% do Clube, mensalidade do
  Clube) · Subtotal Serviços · Tributos incluídos (só com alíquota preenchida, inclusive 0%) · Total · nota da LC 214/2025
  (só quando todos os tributos são CBS/IBS).
- **Ajustes:** o banco guarda contestação de 2 jeitos (total descontado com componente intacto × componente já reduzido;
  conferido em produção: 5 e 2 clientes no ciclo 66). A linha "Ajustes (contestação)" = total − tudo que foi listado →
  a fatura sempre fecha e os tributos saem sobre o valor real.
- Operadora fora da lista (OUTROS) agora aparece no layout novo (no antigo ficava de fora da tabela).
- "NFS-e nº" só aparece quando houver número (depende da reunião de 08/12). Cabe em 1 página (espaçamentos mais justos).
- (07/12/2026, pedido do Diego) **Condições de Pagamento removidas** do layout novo ("ficou apertado"); o vencimento
  foi para o cabeçalho (abaixo da Emissão). Espaçamentos voltaram a ter respiro.
- **Sempre 1 página:** se não couber, a página CSS cresce (5% por vez, até 75%) e a saída reduz na mesma proporção — o
  arquivo continua do mesmo tamanho; fatura comum fica na escala normal. (O `zoom` do write_pdf não muda a paginação.)
- (07/12/2026, pedido do Diego) Títulos repetidos removidos: "Linhas" acima de "Linhas Ativas (Locação)" e "Serviços" acima
  da tabela cuja coluna já se chama "Serviço". O "NFS-e nº" (quando houver) passa a sair no cabeçalho da coluna Serviço.
- (07/12/2026, pedido do Diego) Linhas de dados das tabelas (operadoras, outros valores, serviços) com **fundo branco**,
  exceto a coluna Subtotal, que segue verde claro; cabeçalhos e linhas de SUBTOTAL mantêm a cor. Só no layout novo.
- (07/12/2026, pedido do Diego) Título "Tributos incluídos" sem a linha embaixo e encostado na própria tabela; o respiro
  ficou acima dele, separando da tabela de Serviços.
- (07/12/2026, pedido do Diego) **Vencimento removido do cabeçalho** ("ficou feio") — o layout novo não mostra mais o
  vencimento (fica no boleto/fatura). Total dos tributos: testado no estilo do subtotal (cinza + verde), o Diego preferiu o original (fundo branco, negrito, linha acima).
- (07/12/2026, pedido do Diego) Selo **"Clube SMART" verde** (antes azul). Blocos do topo (dados da Smart, dados do
  cliente, competência) com **fundo branco**, mantendo a borda.
- (07/12/2026, pedido do Diego) **Desconto no frete (Clube) foi para "Outros valores das linhas"**: abate da base de
  Linhas nos tributos; em Serviços o frete aparece cheio. Total da fatura não muda.
- (08/12/2026, pedido do Diego) Um subtotal só para as duas tabelas de linhas, numa faixa separada abaixo de "Outros
  valores": **SUBTOTAL (LINHAS ATIVAS + OUTROS VALORES)** — deixa claro que soma as duas (é a base de "Linhas" nos
  tributos). Testado subtotal por tabela (3 subtotais) e descartado.
- (08/12/2026, pedido do Diego) Faixa "SUBTOTAL (LINHAS ATIVAS + OUTROS VALORES)" removida; voltou o **SUBTOTAL LINHAS**
  original (última linha da tabela Outros Valores das Linhas, soma ativas + outros valores).
- (08/12/2026, decisão final do Diego) **Três subtotais**: SUBTOTAL LINHAS ATIVAS (fim das operadoras), SUBTOTAL OUTROS
  VALORES (fim de Outros Valores) e, numa faixa separada, SUBTOTAL LINHAS (Linhas Ativas + Outros Valores) — a base de
  "Linhas" nos tributos. Substitui as duas notas acima sobre o subtotal.
- (08/12/2026, pedido do Diego) Faixa "SUBTOTAL LINHAS (Linhas Ativas + Outros Valores)" removida. Ficam **dois
  subtotais** nas linhas: SUBTOTAL LINHAS ATIVAS e SUBTOTAL OUTROS VALORES (+ SUBTOTAL SERVIÇOS). A base de "Linhas"
  nos tributos continua sendo a soma dos dois (não aparece mais escrita no PDF).

## Roupa nova do PDF — aguardando o board (08/12/2026)
- O Diego levou duas propostas ao board (`docs/propostas_layout_board/`): **A** (topo verde-escuro com a logo em
  branco, faixas em degradê, onda no rodapé) e **B** (topo branco, faixas verde-escuro sólido). Nas duas: cartões
  "Dados da Smart" / "Dados do cliente" lado a lado, competência em destaque, faixa com ícone por tabela, Total Geral em
  degradê; tributos sem verde.
- O código está **só na branch `fatura-layout-board`** (commit separado; `main` segue com o layout aprovado antes).
  Quando aprovar: `git merge fatura-layout-board` e deixar `_ESTILO_V2 = "a"` ou `"b"` em `pdf_generator.py`
  (remover o estilo não escolhido). A logo branca da A é gerada na hora (`_logo_claro`).
- (08/12/2026) O Diego apresentou ao board **v3_modelo** (topo branco, dados da Smart em linha, cliente em cartão de 3
  colunas, faixas quase pretas) e **v4_modelo** (= Proposta B: cartões Smart/Cliente lado a lado, faixas verde-escuro).
  Na branch: `_ESTILO_V2 = "c"` → v3, `"b"` → v4 (`"a"` = topo verde-escuro, não apresentado). PDFs com o mesmo nome
  em `docs/propostas_layout_board/`.
- (08/12/2026) **Board aprovou o v4_modelo.** Branch `fatura-layout-board` incorporada ao `main`; ficou só o v4
  (`_CSS_V4`: topo branco, cartões Smart/Cliente lado a lado, faixas verde-escuro sólido). Estilos A e C, logo branca,
  traço e onda foram removidos do código. PDF gerado idêntico ao `v4_modelo.pdf`; layout antigo (até nov/2026) conferido
  sem mudança. Exemplo: `docs/fatura_layout_novo_exemplo.pdf`.
- (08/12/2026) **Parcelas no PDF novo:** o item mostra só `Parcela 1/3 – cancelamento – nov/26` ou
  `Parcela 1/3 – uso adicional – nov/26` (com ` – saldo antecipado` quando for o caso) e a quantidade vai na coluna
  Quantidade (nº de linhas canceladas; MB no uso adicional, ex. `12 MB`). Lido do "Nome do pedido" por `_parcela_v2`;
  texto fora do padrão mantém o texto antigo com quantidade 1. Conferido em produção: as 437 parcelas existentes
  (221 excedente, 216 multa) seguem o padrão. Layout antigo (até nov/2026) não muda.
- (08/12/2026) **Tributos: a fatura NÃO tem ISS, só CBS e IBS** (confirmado pelo Diego). A base dos Serviços continua
  com CBS + IBS (a diferença do modelo do board, 10,53, vinha do ISS que ele supunha).
- (08/12/2026) Notas fiscais (NF/NFS-e): ainda em reunião, nada aprovado — não mexer.
