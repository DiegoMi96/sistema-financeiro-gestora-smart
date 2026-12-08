"""
Gerador de PDF — Gestora Smart
Renderiza HTML/CSS via WeasyPrint.
"""
import io
import datetime
import os
from collections import defaultdict
from html import escape

from weasyprint import HTML

OPERADORAS = ["ALGAR", "VIVO", "CLARO", "TIM", "ARQIA", "SIERRA"]
MESES = ["", "Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho",
         "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"]

# Layout novo (modelo do Diego com CBS/IBS, 07/12/2026) a partir da competência de dezembro/2026;
# ciclos anteriores continuam no layout antigo (documento já enviado não muda).
LAYOUT_V2_DESDE = (2026, 12)

_HERE = os.path.dirname(os.path.abspath(__file__))
_LOGO_PATH = os.path.join(_HERE, "gestora_logo.png")

_CSS = """
  @page { size: A4; margin: 0; }

  :root {
    --green: #6BBF4E;
    --green-light: #EEF7EA;
    --gray-dark: #555555;
    --gray-mid: #888888;
    --gray-light: #F4F4F4;
    --border: #DDDDDD;
    --text: #1A1A1A;
    --text-muted: #666666;
  }

  * { margin: 0; padding: 0; box-sizing: border-box; }

  body {
    font-family: Arial, Helvetica, sans-serif;
    background: #fff;
    padding: 20px 40px;
  }

  /* ── HEADER ── */
  .header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    padding-bottom: 10px;
    border-bottom: 3px solid var(--green);
    margin-bottom: 10px;
  }

  .logo-img { height: 160px; width: auto; display: block; margin-bottom: -28px; }

  .doc-id { text-align: right; }
  .doc-id .doc-number {
    font-size: 18px; font-weight: 800;
    color: var(--text); letter-spacing: -0.5px;
  }
  .doc-id .doc-date {
    font-size: 11px; font-weight: 500;
    color: var(--gray-mid); margin-top: 2px;
  }

  /* ── EMPRESA ── */
  .company-bar {
    background: var(--gray-light);
    border: 1px solid var(--border);
    border-radius: 3px;
    padding: 8px 14px;
    margin-bottom: 8px;
  }
  .company-bar .cb-name {
    font-size: 12px; font-weight: 800;
    color: var(--text); letter-spacing: -0.2px; margin-bottom: 3px;
  }
  .company-bar .cb-details {
    font-size: 10px; color: var(--text-muted); line-height: 1.7;
  }

  /* ── CLIENTE ── */
  .client-block {
    border: 1px solid var(--border);
    border-radius: 3px; overflow: hidden; margin-bottom: 8px;
  }
  .block-header {
    background: var(--gray-dark); color: #fff;
    font-size: 10px; font-weight: 700;
    letter-spacing: 1px; padding: 5px 12px; text-transform: uppercase;
  }
  .block-body {
    padding: 8px 14px; font-size: 11px;
    color: var(--text); line-height: 1.6;
  }
  .block-body strong { font-weight: 700; }

  /* ── PERÍODO ── */
  .period-bar {
    background: var(--gray-light); border: 1px solid var(--border);
    border-radius: 3px; padding: 8px 16px; margin-bottom: 10px;
    font-size: 11px; color: var(--text-muted); line-height: 1.5;
  }
  .period-bar strong { color: var(--text); }

  /* ── TÍTULOS DE SEÇÃO ── */
  .section-title {
    font-size: 10px; font-weight: 700; letter-spacing: 1.5px;
    text-transform: uppercase; color: var(--green);
    border-bottom: 2px solid var(--green-light);
    padding-bottom: 4px; margin-bottom: 6px; margin-top: 0;
  }
  .st-pagamento { text-align: center; }

  /* ── TABELAS ── */
  table {
    width: 100%; border-collapse: collapse;
    font-size: 11px; margin-bottom: 6px; table-layout: fixed;
    page-break-inside: avoid;
  }
  .tbl-section-header td {
    background: var(--gray-dark); color: #fff;
    font-weight: 700; font-size: 10.5px; letter-spacing: 0.6px;
    text-align: center; padding: 4px 8px;
    text-transform: uppercase; border: none;
  }
  .tbl-section-header td.th-green { background: var(--green); border: none; }
  .tbl-col-header th {
    background: #444; color: #fff; font-size: 10px; font-weight: 600;
    padding: 4px 8px; text-align: center; border: 1px solid #E0E0E0;
  }
  .tbl-col-header th.th-green { background: var(--green); }
  tbody tr { background: var(--gray-light); }
  td {
    padding: 4px 8px; border: 1px solid #E0E0E0;
    text-align: center; color: var(--text);
    background: var(--gray-light);
  }
  td.td-label { text-align: left; font-weight: 600; }
  td.td-item { text-align: left; font-weight: 400; }
  td.td-clube { background: var(--green-light); }
  td.td-green {
    background: var(--green-light); font-weight: 700; color: var(--gray-dark);
  }
  .subtotal-row td {
    background: #ECECEC; font-weight: 700; font-size: 11px;
  }
  .subtotal-row td.td-green { background: var(--green); color: #fff; }

  /* ── TOTAL GERAL ── */
  .total-final {
    display: flex; align-items: center; justify-content: space-between;
    background: var(--green); border-radius: 3px;
    padding: 9px 20px 9px 24px; margin-top: 2px; margin-bottom: 10px;
  }
  .total-final .tf-label {
    font-size: 11px; font-weight: 600; letter-spacing: 1px;
    text-transform: uppercase; color: #fff; opacity: 0.85;
  }
  .total-final .tf-value {
    font-size: 22px; font-weight: 900; letter-spacing: -0.5px; color: #fff;
  }

  /* ── PAGAMENTO ── */
  .payment-table th {
    background: var(--gray-dark); color: #fff;
    font-size: 10px; padding: 6px 10px; font-weight: 600;
    text-align: center;
  }
  .badge-pix {
    background: #00C4B4; color: #fff; font-size: 9px; font-weight: 700;
    padding: 2px 6px; border-radius: 2px; letter-spacing: 0.5px;
  }
  .badge-boleto {
    background: #F59E0B; color: #fff; font-size: 9px; font-weight: 700;
    padding: 2px 6px; border-radius: 2px; letter-spacing: 0.5px;
  }
"""


def _fmt_doc(raw: str) -> str:
    d = "".join(c for c in (raw or "") if c.isdigit())
    if len(d) == 11:
        return f"{d[:3]}.{d[3:6]}.{d[6:9]}-{d[9:]}"
    if len(d) == 14:
        return f"{d[:2]}.{d[2:5]}.{d[5:8]}/{d[8:12]}-{d[12:]}"
    return raw or ""


def _brl(v) -> str:
    v = v or 0
    return f"R$ {v:,.2f}".replace(",", "X").replace(".", ",").replace("X", ".")


def _fmt_pct() -> str:
    """Percentual do desconto de frete do Clube (regra: 20%)."""
    return "20"


def _brl_neg(v) -> str:
    """Valor em R$; negativo sai como -R$ 6,66 (desconto)."""
    return f"-{_brl(abs(v))}" if (v or 0) < 0 else _brl(v)


def _num(v) -> str:
    if not v:
        return "0"
    return f"{int(v):,}".replace(",", ".")


def generate_client_invoice_pdf(
    cycle, agg_rows, summary, adjustments,
    client=None, asaas_cust=None, nome_override=None, cpf_cnpj_override=None,
    asaas_invoice_number=None, itau_nosso_numero=None, extras=None, empresa=None,
    tributos=None, nfse_numero=None,
) -> io.BytesIO:

    today = datetime.date.today()
    mes_ext = f"{MESES[cycle.month]} {cycle.year}"
    # Nº da cobrança: usa o número que o cliente reconhece no boleto —
    # fatura do Asaas ou nº do boleto Itaú, o que existir (Asaas tem
    # prioridade se o cliente tiver os dois). Sem nenhum, cai no id do ciclo.
    if asaas_invoice_number:
        numero = escape(str(asaas_invoice_number))
    elif itau_nosso_numero:
        numero = escape(str(itau_nosso_numero))
    else:
        numero = str(getattr(cycle, "id", 0)).zfill(6)
    data_emissao = today.strftime("%d/%m/%Y")

    def _ac(field):
        """Lê campo de asaas_cust (Row namedtuple ou dict)."""
        if asaas_cust is None:
            return None
        if hasattr(asaas_cust, field):
            return getattr(asaas_cust, field)
        if hasattr(asaas_cust, "_mapping"):
            return asaas_cust._mapping.get(field)
        return None

    # Prioridade: Asaas > nome_override (summary/billing) > client local > fallback
    razao    = escape(_ac("name") or nome_override or getattr(client, "nome", None) or "")
    cnpj_raw = cpf_cnpj_override or getattr(client, "cpf_cnpj", None) or ""
    cnpj     = escape(_fmt_doc(cnpj_raw))

    email_raw = _ac("email") or getattr(client, "email", None) or ""
    email     = escape(email_raw or "—")

    phone_raw = _ac("mobile_phone") or _ac("phone") or getattr(client, "telefone", None) or ""
    telefone  = escape(phone_raw or "—")

    # Monta endereço a partir dos campos do Asaas
    parts = []
    if _ac("address"):
        parts.append(_ac("address"))
        if _ac("address_number"):
            parts[-1] += f", {_ac('address_number')}"
        if _ac("complement"):
            parts.append(_ac("complement"))
    if _ac("province"):
        parts.append(_ac("province"))
    city_state = " / ".join(filter(None, [_ac("city"), _ac("state")]))
    if city_state:
        parts.append(city_state)
    if _ac("postal_code"):
        pc = _ac("postal_code")
        pc = pc.replace("-", "")
        if len(pc) == 8:
            pc = f"{pc[:5]}-{pc[5:]}"
        parts.append(f"CEP {pc}")
    endereco = escape(" — ".join(parts) if parts else (getattr(client, "endereco", None) or "—"))
    total    = (summary.total_final or 0) if summary else 0

    # Vencimento: do summary (campo due_date) ou padrão do dia 5
    due_date = None
    if summary:
        due_date = getattr(summary, "due_date", None) or getattr(summary, "vencimento", None)
    if due_date is None:
        dia = getattr(client, "dia_vencimento", None) or 5
        venc_m = cycle.month + 1 if cycle.month < 12 else 1
        venc_y = cycle.year if cycle.month < 12 else cycle.year + 1
        import calendar
        last_day = calendar.monthrange(venc_y, venc_m)[1]
        dia = min(dia, last_day)
        due_date = datetime.date(venc_y, venc_m, dia)
    vencimento = due_date.strftime("%d/%m/%Y") if hasattr(due_date, "strftime") else str(due_date)

    # ── Agrega linhas pré-computadas pelo SQL GROUP BY ───────────
    # agg_rows: (grupo, operadora, qtd, mens, atv, mb_exc, qtd_sms)
    by_op = defaultdict(lambda: {"qtd": 0, "mens": 0.0, "atv": 0.0})
    by_st = defaultdict(lambda: {"qtd": 0, "valor": 0.0})
    qtd_mb = 0.0
    qtd_sms = 0
    qtd_frete = 0
    qtd_msg = 0

    def _attr(row, name, idx):
        v = getattr(row, name, None)
        if v is None:
            try:
                v = row[idx]
            except Exception:
                v = None
        return v

    for row in agg_rows:
        grupo    = str(_attr(row, "grupo",    0) or "").strip()
        operadora = str(_attr(row, "operadora", 1) or "OUTROS").upper().strip()
        qtd      = int(_attr(row, "qtd",    2) or 0)
        mens     = float(_attr(row, "mens",  3) or 0)
        atv      = float(_attr(row, "atv",   4) or 0)
        mb_exc   = float(_attr(row, "mb_exc", 5) or 0)
        sms_qtd  = int(_attr(row, "qtd_sms", 6) or 0)

        key = next((o for o in OPERADORAS if operadora.startswith(o)), "OUTROS")

        if grupo == "ativo":
            by_op[key]["qtd"]  += qtd
            by_op[key]["mens"] += mens
            by_op[key]["atv"]  += atv
            qtd_mb  += mb_exc
            qtd_sms += sms_qtd
        elif grupo == "cancelamento":
            by_st["Cancelamento"]["qtd"] += qtd
        elif grupo == "pre_ativo":
            by_st["Pré-ativo"]["qtd"] += qtd
        elif grupo == "frete":
            qtd_frete += qtd
        elif grupo == "mensageria":
            qtd_msg += qtd

    val_exc    = (summary.total_excedente    or 0) if summary else 0
    val_sms    = (summary.total_sms          or 0) if summary else 0
    val_frete  = (summary.total_frete        or 0) if summary else 0
    val_msg    = (summary.total_mensageria   or 0) if summary else 0
    val_cancel = (summary.total_cancelamento or 0) if summary else 0
    val_multa  = (summary.total_multa        or 0) if summary else 0
    val_clube  = (getattr(summary, "total_clube", 0) or 0) if summary else 0        # mensalidade Clube Smart
    val_desc   = (getattr(summary, "total_desc_clube", 0) or 0) if summary else 0   # desconto de frete (positivo)

    # ── Operadoras table rows ───────────────────────────────
    op_rows = []
    tot_ativos = 0.0
    for op in OPERADORAS:
        d    = by_op.get(op, {})
        qtd  = d.get("qtd",  0)
        mens = d.get("mens", 0.0)
        atv  = d.get("atv",  0.0)
        sub  = mens + atv
        tot_ativos += sub
        if not (qtd or mens or atv):
            continue          # só aparecem as operadoras que o cliente tem
        op_rows.append(
            f"<tr><td>{op}</td><td>{_num(qtd)}</td>"
            f"<td>{_brl(mens)}</td><td>{_brl(atv)}</td>"
            f"<td class='td-green'>{_brl(sub)}</td></tr>"
        )

    if not op_rows:           # cliente sem nenhuma linha ativa: mantém a tabela com uma linha zerada
        op_rows.append(
            f"<tr><td>—</td><td>{_num(0)}</td><td>{_brl(0)}</td><td>{_brl(0)}</td>"
            f"<td class='td-green'>{_brl(0)}</td></tr>"
        )

    # ── Outros serviços ─────────────────────────────────────
    # ── Serviço extra (Clube Smart) ─────────────────────────
    # Parcelas de excedente/multa, desconto de frete e mensalidade do Clube. O que está em parcela sai das
    # linhas "Excedente" e "Cancelamento" de Outros Serviços (não conta duas vezes).
    import re as _re
    def _x(row, name, idx):
        v = getattr(row, name, None)
        if v is None:
            try:
                v = row[idx]
            except Exception:
                v = None
        return v

    extra_rows = []
    parcelas = []                                    # só as parcelas do Clube (layout novo: "Outros valores das linhas")
    parc_exc = parc_multa = 0.0
    n_desc = 0
    desc_tot = 0.0
    clube_tot = 0.0
    has_clube = False
    for r in (extras or []):
        st   = str(_x(r, "status", 0) or "")
        nome = str(_x(r, "nome_pedido", 1) or "")      # mesmo texto do "Nome do pedido" no detalhamento
        val  = float(_x(r, "total_linha", 2) or 0)
        if st == "Parcela Excedente":
            parc_exc += val
            # No PDF o valor vai nas colunas Valor/Subtotal: o item não repete "– Total R$ ..."
            extra_rows.append((_re.sub(r"\s+–\s+Total R\$.*$", "", nome), 1, val))
            parcelas.append(extra_rows[-1])
        elif st == "Parcela Multa":
            parc_multa += val
            # No PDF o item não repete "Multa total R$ ..." (o valor da parcela vai em Valor/Subtotal)
            extra_rows.append((_re.sub(r"Multa total R\$\s*[\d\.,]+\s+–\s+", "", nome), 1, val))
            parcelas.append(extra_rows[-1])
        elif st == "Desconto Frete Clube Smart":
            n_desc += 1                                  # descontos de frete (negativos) somados numa linha só
            desc_tot += val
        elif st == "Clube Smart":
            has_clube = True
            clube_tot += val
    if n_desc:
        extra_rows.insert(0, (f"Desconto Frete {_fmt_pct()}%", n_desc, desc_tot))
    if has_clube:   # mensalidade do Clube (R$ 0,00 até a 1ª cobrança): primeira linha do Clube, logo abaixo do Pacote Mensageria
        extra_rows.insert(0, ("Clube Smart", 1, clube_tot))
    extra_total = sum(v for _, _, v in extra_rows)

    val_exc_out   = val_exc - parc_exc
    if parc_exc and val_exc_out < 0.005:
        qtd_mb = 0   # excedente todo em parcela: os MB aparecem no "Parcelamento MB", não aqui
    val_multa_out = val_multa - parc_multa

    # Tabela única "Outros Serviços" com a coluna Categoria (Padrão | Clube Smart)
    qtd_mb_txt = f"{qtd_mb:,.0f} MB".replace(",", ".")
    padrao = [
        ("Cancelamento", _num(by_st["Cancelamento"]["qtd"]), val_cancel + val_multa_out),
        ("Pré-Ativo", _num(by_st["Pré-ativo"]["qtd"]), 0),
        ("Excedente de Dados (MB)", qtd_mb_txt, val_exc_out),
        ("SMS", _num(qtd_sms), val_sms),
        ("Frete", _num(qtd_frete), val_frete),
        ("Pacote Mensageria", _num(qtd_msg), val_msg),
    ]
    clube = [(lbl, _num(q), v) for lbl, q, v in extra_rows]
    outros_total = sum(v for _, _, v in padrao) + sum(v for _, _, v in clube)

    def _linha(lbl, cat, qtd, v):
        # Linhas do Clube Smart: fundo verde claro na linha toda (mesmo verde da coluna Subtotal)
        c = ' class="td-clube"' if cat == "Clube Smart" else ""
        return (f'<tr><td class="td-item{" td-clube" if c else ""}">{escape(lbl)}</td><td{c}>{cat}</td><td{c}>{qtd}</td>'
                f'<td{c}>{_brl_neg(v)}</td><td class="td-green">{_brl_neg(v)}</td></tr>')
    linhas_outros = "".join(_linha(l, "Padrão", q, v) for l, q, v in padrao) + \
                    "".join(_linha(l, "Clube Smart", q, v) for l, q, v in clube)

    # Dados da empresa e logo: Configurações → Empresa (07/12/2026). Campo vazio = texto/arquivo de antes.
    emp = empresa or {}
    logo_uri = emp.get("logo") if (emp.get("logo") or "").startswith("data:image") else f"file://{_LOGO_PATH}"
    emp_nome     = escape(emp.get("nome") or "Gestora Smart Sim Card, Hardware e Software Ltda")
    emp_endereco = escape(emp.get("endereco") or "Rua das Bandeiras, 35 - 2º Andar - Jardim - Santo André/SP - CEP: 09090-780")
    emp_cnpj  = escape(emp.get("cnpj") or "35.775.152/0001-40")
    emp_email = escape(emp.get("email") or "contasareceber@gestorasmart.com.br")
    emp_tel   = escape(emp.get("telefone") or "(11) 91731-2712")
    emp_contato  = " &nbsp;|&nbsp; ".join(escape(x) for x in [
        "CNPJ: " + (emp.get("cnpj") or "35.775.152/0001-40"),
        emp.get("email") or "contasareceber@gestorasmart.com.br",
        emp.get("telefone") or "(11) 91731-2712",
    ])

    if (cycle.year, cycle.month) >= LAYOUT_V2_DESDE:
        val_ajustes = float((getattr(summary, "total_ajustes", 0) or 0) if summary else 0)
        html_content = _html_v2(
            logo_uri=logo_uri, numero=numero, data_emissao=data_emissao, emp_nome=emp_nome, emp_endereco=emp_endereco,
            emp_contato=emp_contato, emp_cnpj=emp_cnpj, emp_email=emp_email, emp_tel=emp_tel, razao=razao, cnpj=cnpj, endereco=endereco, email=email, telefone=telefone,
            mes_ext=mes_ext, cycle=cycle, by_op=by_op, by_st=by_st, qtd_mb_txt=qtd_mb_txt,
            val_cancel_linha=val_cancel + val_multa_out, val_exc_out=val_exc_out, parcelas=parcelas,
            val_ajustes=val_ajustes, qtd_sms=qtd_sms, val_sms=val_sms, qtd_msg=qtd_msg, val_msg=val_msg,
            qtd_frete=qtd_frete, val_frete=val_frete, n_desc=n_desc, desc_tot=desc_tot, has_clube=has_clube,
            clube_tot=clube_tot, total=total, vencimento=vencimento, tributos=tributos or [], nfse_numero=nfse_numero)
        # Sempre 1 página: fatura com muitas linhas (várias operadoras, parcelas, ajustes) reduz a escala aos poucos;
        # a fatura comum fica na escala de sempre (0.88).
        # (o zoom do write_pdf só escala a saída; para caber mais, a página CSS fica maior e a saída reduz na mesma
        #  proporção — o arquivo final continua do mesmo tamanho de sempre.)
        doc, fator = None, 1.0
        for fator in (1.0, 0.95, 0.90, 0.85, 0.80, 0.75):
            pagina = (f"<style>@page {{ size: {210 / fator:.2f}mm {297 / fator:.2f}mm; margin: 0; }}</style></head>"
                      if fator < 1 else "</head>")
            doc = HTML(string=html_content.replace("</head>", pagina, 1)).render()
            if len(doc.pages) <= 1:
                break
        buf = io.BytesIO()
        doc.write_pdf(buf, zoom=0.88 * fator)
        buf.seek(0)
        return buf

    html_content = f"""<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="UTF-8">
<title>Cobrança Gestora Smart</title>
<style>{_CSS}</style>
</head>
<body>

  <div class="header">
    <div class="logo-block">
      <img class="logo-img" src="{logo_uri}">
    </div>
    <div class="doc-id">
      <div class="doc-number">COBRANÇA Nº {numero}</div>
      <div class="doc-date">Emissão: {data_emissao}</div>
    </div>
  </div>

  <div class="company-bar">
    <div class="cb-name">{emp_nome}</div>
    <div class="cb-details">
      {emp_endereco}<br>
      {emp_contato}
    </div>
  </div>

  <div class="client-block">
    <div class="block-header">Dados do Cliente</div>
    <div class="block-body">
      <strong>Razão Social:</strong> {razao}<br>
      <strong>CNPJ/CPF:</strong> {cnpj}<br>
      <strong>Endereço:</strong> {endereco}<br>
      <strong>E-mail:</strong> {email} &nbsp;|&nbsp; <strong>Tel:</strong> {telefone}
    </div>
  </div>

  <div class="period-bar">
    <strong>[ Competência {mes_ext} ]</strong> — Serviço de Valor Adicionado para gestão de
    Conectividade M2M &amp; IoT — Pode haver valores relacionados a Mensalidades,
    Taxas de ativação, Cancelamentos, Fretes e Dados adicionais.
  </div>

  <div class="section-title st-discriminacao">Discriminação dos Serviços</div>

  <table>
    <colgroup>
      <col style="width:28%;"><col style="width:16%;">
      <col style="width:22%;"><col style="width:16%;"><col style="width:18%;">
    </colgroup>
    <tr class="tbl-section-header">
      <td colspan="5">SIMCARDs Ativos</td>
    </tr>
    <tr class="tbl-col-header">
      <th>Operadora</th><th>Quantidade</th>
      <th>Valor</th><th>Ativação</th>
      <th class="th-green">Subtotal</th>
    </tr>
    <tbody>
      {"".join(op_rows)}
      <tr class="subtotal-row">
        <td colspan="4" style="text-align:left;padding-left:24px;">SUBTOTAL</td>
        <td class="td-green">{_brl(tot_ativos)}</td>
      </tr>
    </tbody>
  </table>

  <table>
    <colgroup>
      <col style="width:42%;"><col style="width:14%;"><col style="width:12%;">
      <col style="width:15%;"><col style="width:17%;">
    </colgroup>
    <tr class="tbl-section-header">
      <td colspan="5">Outros Serviços</td>
    </tr>
    <tr class="tbl-col-header">
      <th>Item</th><th>Categoria</th><th>Quantidade</th>
      <th>Valor</th><th class="th-green">Subtotal</th>
    </tr>
    <tbody>
      {linhas_outros}
      <tr class="subtotal-row">
        <td colspan="4" style="text-align:left;padding-left:24px;">SUBTOTAL</td>
        <td class="td-green">{_brl(outros_total)}</td>
      </tr>
    </tbody>
  </table>

  <div class="total-final">
    <span class="tf-label">Total Geral</span>
    <span class="tf-value">{_brl(total)}</span>
  </div>

  <div class="section-title st-pagamento">Condições de Pagamento</div>

  <table class="payment-table">
    <tr>
      <th>Nº</th><th>Vencimento</th><th>Valor (R$)</th>
      <th>Forma</th><th>Observações</th>
    </tr>
    <tbody>
      <tr>
        <td>1</td>
        <td>{vencimento}</td>
        <td><strong>{_brl(total)}</strong></td>
        <td><span class="badge-boleto">BOLETO</span> &nbsp;<span class="badge-pix">PIX</span></td>
        <td>{mes_ext}</td>
      </tr>
    </tbody>
  </table>

</body>
</html>"""

    buf = io.BytesIO()
    HTML(string=html_content).write_pdf(buf, zoom=0.88)
    buf.seek(0)
    return buf



_CSS_V2 = """
  /* logo: o arquivo tem ~34% de margem vazia em cima e ~27% embaixo (ver services/logo.py) — corta essa margem
     para a fatura caber em 1 página como no modelo */
  .logo-img { height: 112px; margin-top: -34px; margin-bottom: -27px; }
  body { padding: 18px 40px 12px 40px; }
  .header { padding-bottom: 6px; margin-bottom: 10px; }
  .company-bar { padding: 7px 14px; margin-bottom: 8px; }
  .block-body { padding: 7px 14px; line-height: 1.55; }
  .period-bar { padding: 7px 14px; margin-bottom: 10px; }
  table { margin-bottom: 6px; }
  .section-title { margin-top: 6px; }
  .total-final { margin-top: 4px; margin-bottom: 8px; }
  .section-title { text-align: left; margin-top: 4px; }
  .st-sub { color: var(--gray-dark); letter-spacing: 0.6px; }
  /* título dos tributos sem a linha embaixo e colado na própria tabela (respiro fica acima, separando de Serviços) */
  .section-title.st-trib { color: var(--gray-dark); border-bottom: none; padding-bottom: 0; margin-top: 12px; margin-bottom: 4px; }
  .clube-tag {
    display: inline-block; background: #E3F2DC; color: #3F8A2A; font-size: 8.5px; font-weight: 700;
    padding: 1px 6px; border-radius: 3px; margin-left: 6px; vertical-align: 1px;
  }
  td.td-neg { color: #B42318; }
  /* blocos do topo com fundo branco (pedido do Diego, 07/12/2026); a borda continua delimitando */
  .company-bar, .client-block, .period-bar { background: #fff; }
  /* linhas de dados com fundo branco (pedido do Diego, 07/12/2026); coluna Subtotal (verde claro), subtotais e cabeçalhos mantêm a cor */
  tbody tr, td { background: #fff; }
  td.td-green, td.td-clube { background: var(--green-light); }
  .subtotal-row td { background: #ECECEC; }
  .subtotal-row td.td-green { background: var(--green); }
  .tbl-section-header td { background: var(--gray-dark); }
  .tbl-section-header td.th-green { background: var(--green); }
  .trib-table th {
    background: #ECECEC; color: var(--gray-dark); font-size: 10px; font-weight: 700;
    padding: 4px 8px; text-align: center; border: 1px solid #E0E0E0;
  }
  .trib-table td { background: #fff; color: var(--text-muted); }
  .trib-table tr.trib-total td { font-weight: 700; color: var(--text); background: #fff; border-top: 2px solid #CCC; }
  .trib-table td.trib-tot { font-weight: 700; color: var(--text); }
  .total-nota { text-align: right; font-size: 9.5px; color: var(--text-muted); margin: -6px 0 10px 0; }
  .total-nota strong { color: var(--text); }
"""


# Ícones do layout novo (SVG em linha, traço simples; o WeasyPrint desenha direto, sem arquivo externo)
_ICONES = {
    "pessoa": '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.6-6.5 8-6.5s8 2.5 8 6.5"/>',
    "calendario": '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
    "pino": '<path d="M12 22s7-6.6 7-12a7 7 0 0 0-14 0c0 5.4 7 12 7 12z"/><circle cx="12" cy="10" r="2.5"/>',
    "email": '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/>',
    "fone": '<path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2"/>',
    "doc": '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 8h6M9 12h6M9 16h4"/>',
    "barras": '<path d="M5 20v-4M10 20v-8M15 20v-11M20 20v-15"/>',
    "camadas": '<path d="M12 3l9 5-9 5-9-5 9-5z"/><path d="M3 13l9 5 9-5"/>',
    "caixa": '<path d="M3 7l9-4 9 4-9 4-9-4z"/><path d="M3 7v10l9 4 9-4V7M12 11v10"/>',
    "pct": '<path d="M19 5L5 19"/><circle cx="7" cy="7" r="2.5"/><circle cx="17" cy="17" r="2.5"/>',
    "predio": '<rect x="4" y="3" width="11" height="18" rx="1"/><path d="M15 9h5v12h-5M8 7h3M8 11h3M8 15h3"/>',
    "moedas": '<ellipse cx="12" cy="6" rx="7" ry="3"/><path d="M5 6v6c0 1.7 3.1 3 7 3s7-1.3 7-3V6M5 12v6c0 1.7 3.1 3 7 3s7-1.3 7-3v-6"/>',
}


def _ic(nome: str, cor: str, tam: int = 11) -> str:
    return (f'<svg class="ic" width="{tam}" height="{tam}" viewBox="0 0 24 24" fill="none" stroke="{cor}" '
            f'stroke-width="2" stroke-linecap="round" stroke-linejoin="round">{_ICONES[nome]}</svg>')


# Roupa nova do layout novo (08/12/2026, a partir do modelo do Diego): faixas escuras com ícone por seção, cliente
# em cartão de 3 colunas, competência em destaque verde claro e Total Geral em degradê. Sem faixa escura no topo
# (a logo é escura) e sem onda no rodapé. Tributos continuam sem verde (pedido do Diego, 07/12/2026).
_CSS_V3 = """
  :root { --verde-escuro: #163B2C; --faixa: #1F2B26; --cinza-cab: #E9ECEA; }
  .ic { display: inline-block; vertical-align: -2px; }
  .hd { display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px; }
  .hd-id { text-align: right; border-left: 2px solid var(--green); padding-left: 16px; }
  .hd-num { font-size: 21px; font-weight: 800; color: var(--verde-escuro); letter-spacing: -0.3px; white-space: nowrap; }
  .hd-num span { color: var(--green); }
  .hd-date { font-size: 11px; color: var(--text-muted); margin-top: 3px; }
  .emp { border-bottom: 2px solid var(--green); padding-bottom: 7px; margin-bottom: 9px; }
  .emp-nome { font-size: 13px; font-weight: 800; color: var(--text); margin-bottom: 3px; }
  .emp-l { font-size: 10px; color: var(--text-muted); line-height: 1.75; }
  .emp-l .sep { display: inline-block; width: 1px; height: 10px; background: #BBB; margin: 0 9px; vertical-align: -1px; }
  table.cli, table.comp { table-layout: auto; margin-bottom: 8px; border-collapse: separate; border-spacing: 0; }
  table.cli td, table.comp td { border: none; text-align: left; vertical-align: middle; }
  table.cli { background: #F5F6F5; border-radius: 8px; }
  table.cli td { background: #F5F6F5; font-size: 10.5px; line-height: 1.7; padding: 7px 14px; }
  td.cli-tag { background: var(--verde-escuro) !important; color: #fff !important; width: 18%; border-radius: 8px;
    font-size: 10.5px !important; font-weight: 700; text-transform: uppercase; letter-spacing: 0.6px; line-height: 1.35 !important; }
  td.cli-tag .ic { float: left; margin: 1px 9px 0 0; }
  td.cli-a { width: 37%; border-right: 1px solid #D5D9D6 !important; }
  td.cli-b .ic { vertical-align: -2px; }
  table.comp { background: var(--green-light); border-radius: 8px; }
  table.comp td { background: var(--green-light); padding: 7px 14px; }
  td.comp-a { width: 24%; border-right: 1px solid #BFDDB1 !important; color: #2F6B22; }
  td.comp-a .ic { display: inline-block; vertical-align: middle; margin-right: 9px; }
  td.comp-a div { display: inline-block; vertical-align: middle; line-height: 1.25; }
  td.comp-a span { font-size: 10px; font-weight: 700; color: var(--text); }
  td.comp-a strong { font-size: 14px; color: #2F6B22; }
  td.comp-b { font-size: 10px; color: var(--text-muted); line-height: 1.55; }
  .sec { background: var(--faixa); color: #fff; font-size: 11px; font-weight: 700; text-transform: uppercase;
    letter-spacing: 0.7px; padding: 6px 12px; border-radius: 7px 7px 0 0; }
  .sec .ic { margin-right: 6px; }
  table.tb { margin-bottom: 9px; }
  .tb .tbl-col-header th { background: var(--cinza-cab); color: var(--text); font-weight: 700; border: 1px solid #DCE0DD; }
  .tb .tbl-col-header th.th-green { background: var(--green); color: #fff; }
  .tb td { border: 1px solid #E6E8E6; }
  td.td-op { font-weight: 700; }
  .tb .subtotal-row td { background: var(--cinza-cab); }
  .tb .subtotal-row td.td-green { background: var(--green); color: #fff; font-size: 12px; }
  .trib-table th { background: var(--cinza-cab); color: var(--text); }
  .total-final { background: linear-gradient(100deg, var(--verde-escuro) 0%, var(--verde-escuro) 52%, var(--green) 100%);
    border-radius: 8px; padding: 10px 22px; margin-top: 2px; }
  .total-final .tf-label { font-size: 14px; font-weight: 800; letter-spacing: 1px; opacity: 1; }
  .total-final .tf-label .ic { vertical-align: -4px; margin-right: 8px; }
  .total-final .tf-value { font-size: 24px; }
  .total-nota { margin: -4px 0 0 0; text-align: center; }
"""


# Propostas de acabamento (08/12/2026) levadas ao board: "c" (v3_modelo) e "b" (v4_modelo); "a" = topo verde-escuro. Fica só a escolhida
_ESTILO_V2 = "a"

_SWOOSH = ('<svg width="420" height="110" viewBox="0 0 420 110" preserveAspectRatio="none">'
           '<path d="M0 110 C120 100 220 60 300 0 L340 0 C260 70 150 105 40 110 Z" fill="#6BBF4E" opacity="0.55"/>'
           '<path d="M60 110 C180 95 270 55 360 0 L420 0 L420 0 C330 70 230 105 120 110 Z" fill="#9BE07F" opacity="0.25"/></svg>')
_ONDA = ('<svg width="100%" height="26" viewBox="0 0 800 34" preserveAspectRatio="none">'
         '<path d="M0 34 L0 22 C200 2 420 30 800 4 L800 34 Z" fill="#6BBF4E" opacity="0.35"/>'
         '<path d="M0 34 L0 28 C260 14 480 34 800 16 L800 34 Z" fill="#163B2C"/></svg>')


def _logo_claro(uri: str) -> str:
    """Versão da logo para fundo escuro: o texto escuro (cinza/preto) vira branco; as cores e a transparência ficam."""
    import base64
    from PIL import Image
    try:
        if uri.startswith("data:image"):
            dados = base64.b64decode(uri.split(",", 1)[1])
        else:
            with open(uri.replace("file://", ""), "rb") as f:
                dados = f.read()
        im = Image.open(io.BytesIO(dados)).convert("RGBA")
        px = im.load()
        for y in range(im.height):
            for x in range(im.width):
                r, g, b, a = px[x, y]
                if a and max(r, g, b) < 110 and max(r, g, b) - min(r, g, b) < 40:
                    px[x, y] = (255, 255, 255, a)
        out = io.BytesIO()
        im.save(out, "PNG")
        return "data:image/png;base64," + base64.b64encode(out.getvalue()).decode()
    except Exception:
        return uri


_CSS_CARDS = """
  table.cards { table-layout: fixed; border-collapse: separate; border-spacing: 0; margin-bottom: 9px; }
  table.cards td { border: none; text-align: left; vertical-align: top; }
  td.card-gap { width: 3%; background: #fff !important; }
  td.card-h { color: #fff; font-size: 11.5px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.6px;
    padding: 6px 12px; border-radius: 7px 7px 0 0; }
  td.card-h .ic { margin-right: 6px; vertical-align: -3px; }
  td.card-b { background: #F5F6F5; border-left: 4px solid var(--green) !important; border-radius: 0 0 7px 7px;
    padding: 8px 12px; font-size: 10.5px; line-height: 1.7; color: var(--text); }
  td.card-b .ic { margin-right: 4px; }
  .card-nome { font-size: 12.5px; font-weight: 800; line-height: 1.3; margin-bottom: 4px; }
  .card-div { border-top: 1px solid #D5D9D6; margin: 4px 0; }
  .hd { margin-bottom: 10px; padding-bottom: 8px; border-bottom: 2px solid var(--green); }
"""
_CSS_EST = {
    # A: fiel ao modelo — faixa verde-escura no topo com a logo branca, faixas em degradê verde, onda no rodapé
    "a": _CSS_CARDS + """
  body { padding-bottom: 54px; }
  .hd-a { position: relative; margin: -18px -40px 12px -40px; padding: 12px 40px 10px 40px; overflow: hidden;
    background: linear-gradient(110deg, #0E2B1F 0%, #163B2C 55%, #1F5233 100%);
    display: flex; justify-content: space-between; align-items: center; }
  .hd-a-swoosh { position: absolute; left: 230px; top: 0; }
  .hd-a .logo-img { position: relative; }
  .hd-a .hd-id { position: relative; display: flex; align-items: center; border-left: 2px solid #9BE07F; padding-left: 16px; }
  .hd-a .hd-id > .ic { margin-right: 12px; }
  .hd-a .hd-num { color: #fff; font-size: 22px; }
  .hd-a .hd-num span { color: #9BE07F; }
  .hd-a .hd-date { color: #E5EFE8; text-align: left; }
  td.card-h, .sec { background: linear-gradient(90deg, #12382A 0%, #1C5332 65%, #2E7A3A 100%); }
  .onda { position: fixed; left: 0; right: 0; bottom: 0; height: 26px; }
""",
    # B: sóbria — topo branco (logo original), faixas verde-escuro sólido, sem onda
    "b": _CSS_CARDS + """
  td.card-h, .sec { background: var(--verde-escuro); }
""",
    # C (= v3 apresentado ao board): topo branco, cliente em cartão de 3 colunas, faixas quase pretas (#1F2B26)
    "c": "",
}


def _html_v2(**k) -> str:
    """Layout novo da fatura: Linhas (ativas + outros valores) · Serviços · Tributos incluídos · Total."""
    from app.services import tributos as T

    # ── Linhas ativas (locação) ──
    op_rows, tot_ativos = [], 0.0
    for op in OPERADORAS + ["OUTROS"]:
        d = k["by_op"].get(op, {})
        qtd, mens, atv = d.get("qtd", 0), d.get("mens", 0.0), d.get("atv", 0.0)
        if not (qtd or mens or atv):
            continue
        tot_ativos += mens + atv
        op_rows.append(f"<tr><td class='td-op'>{op}</td><td>{_num(qtd)}</td><td>{_brl(mens)}</td><td>{_brl(atv)}</td>"
                       f"<td class='td-green'>{_brl(mens + atv)}</td></tr>")
    if not op_rows:
        op_rows.append(f"<tr><td>—</td><td>{_num(0)}</td><td>{_brl(0)}</td><td>{_brl(0)}</td><td class='td-green'>{_brl(0)}</td></tr>")

    def linha(lbl, qtd, v, clube=False):
        tag = '<span class="clube-tag">Clube SMART</span>' if clube else ""
        neg = " td-neg" if v < -0.004 else ""
        return (f'<tr><td class="td-item">{escape(lbl)}{tag}</td><td>{qtd}</td>'
                f'<td class="{neg.strip()}">{_brl_neg(v)}</td><td class="td-green{neg}">{_brl_neg(v)}</td></tr>')

    # ── Outros valores das linhas ──
    outros = [("Cancelamento de linhas", _num(k["by_st"]["Cancelamento"]["qtd"]), k["val_cancel_linha"], False),
              ("Pré-ativo", _num(k["by_st"]["Pré-ativo"]["qtd"]), 0.0, False),
              ("Uso adicional de dados (MB)", k["qtd_mb_txt"], k["val_exc_out"], False)]
    outros += [(lbl, _num(q), v, True) for lbl, q, v in k["parcelas"]]
    # Desconto do frete (Clube) fica em "Outros valores das linhas" (pedido do Diego, 07/12/2026): abate da base
    # de Linhas nos tributos, não da base de Serviços — o frete em Serviços aparece cheio.
    if k["n_desc"]:
        outros.append((f"Desconto no frete ({_fmt_pct()}%)", _num(k["n_desc"]), k["desc_tot"], True))

    # ── Serviços ──
    serv = [("SMS", _num(k["qtd_sms"]), k["val_sms"], False),
            ("Pacote de mensageria", _num(k["qtd_msg"]), k["val_msg"], False),
            ("Frete", _num(k["qtd_frete"]), k["val_frete"], False)]
    if k["has_clube"]:
        serv.append(("Clube SMART (mensalidade)", _num(1), k["clube_tot"], False))
    tot_serv = round(sum(v for *_, v, _c in serv), 2)

    # Ajustes: o banco guarda contestação de 2 jeitos (total já descontado com o componente intacto, OU o próprio
    # componente reduzido). A linha mostra exatamente a diferença entre o total da fatura e o que está listado,
    # para a fatura sempre fechar (e os tributos serem calculados sobre o valor real) — conferido em produção 07/12/2026.
    resto = round(k["total"] - (tot_ativos + sum(v for *_, v, _c in outros) + tot_serv), 2)
    if abs(resto) > 0.02:
        outros.append(("Ajustes (contestação)" if abs(k["val_ajustes"]) > 0.004 else "Outros ajustes", "—", resto, False))
    tot_linhas = round(tot_ativos + sum(v for *_, v, _c in outros), 2)

    # ── Tributos incluídos (por fora; só os preenchidos e vigentes na competência) ──
    tr = T.calcular(k["tributos"], k["cycle"].year, k["cycle"].month, {"linhas": tot_linhas, "servicos": tot_serv})
    trib_html, nota = "", ""
    if tr["tributos"]:
        def pct(a):
            return f"{a:.4f}".rstrip("0").rstrip(".").replace(".", ",")
        cab = "".join(f"<th>{escape(t['nome'])} ({pct(t['aliquota'])}%)</th>" for t in tr["tributos"])
        n = len(tr["tributos"])
        w_orig, w_tot = 16, 18
        w = (100 - w_orig - w_tot) / n
        cols = f'<col style="width:{w_orig}%;">' + "".join(f'<col style="width:{w:.2f}%;">' for _ in range(n)) + f'<col style="width:{w_tot}%;">'
        def row(rot, vals, tot, cls=""):
            return (f'<tr class="{cls}"><td>{rot}</td>' + "".join(f"<td>{_brl(v)}</td>" for v in vals)
                    + f'<td class="trib-tot">{_brl(tot)}</td></tr>')
        nomes = [t["nome"] for t in tr["tributos"]]
        corpo = (row("Linhas", [tr["linhas"][x] for x in nomes], sum(tr["linhas"].values()))
                 + row("Serviços", [tr["servicos"][x] for x in nomes], sum(tr["servicos"].values()))
                 + row("Total", [tr["total"][x] for x in nomes], tr["soma"], "trib-total"))
        trib_html = (f'<div class="sec">{_ic("pct", "#6BBF4E", 13)} Tributos incluídos</div>'
                     f'<table class="trib-table tb"><colgroup>{cols}</colgroup>'
                     f'<tr><th>Origem</th>{cab}<th>Total</th></tr><tbody>{corpo}</tbody></table>')
        base = []
        for x in nomes:
            b = x.split("(")[0].strip()
            if b not in base:
                base.append(b)
        so_reforma = all(b.upper() in ("CBS", "IBS") for b in base)
        rot = " e ".join([", ".join(base[:-1]), base[-1]] if len(base) > 1 else base)
        nota = (f'<div class="total-nota">dos quais <strong>{_brl(tr["soma"])}</strong> correspondem a {escape(rot)} destacados'
                + (", conforme a LC 214/2025" if so_reforma else "") + "</div>")

    nfse = f' · NFS-e nº {escape(str(k["nfse_numero"]))}' if k.get("nfse_numero") else ""

    # ── topo: cabeçalho + cartões "Dados da Smart" / "Dados do cliente" lado a lado ──
    est = _ESTILO_V2 if _ESTILO_V2 in _CSS_EST else "b"
    c_ic = "#6BBF4E"
    if est == "c":   # v3: topo branco, dados da Smart em linha, cliente em cartão de 3 colunas, faixas quase pretas
        topo = f"""<div class="hd">
    <div class="logo-block"><img class="logo-img" src="{k['logo_uri']}"></div>
    <div class="hd-id">
      <div class="hd-num">FATURA <span>Nº {k['numero']}</span></div>
      <div class="hd-date">{_ic('calendario', c_ic, 12)} Emissão: {k['data_emissao']}</div>
    </div>
  </div>
  <div class="emp">
    <div class="emp-nome">{k['emp_nome']}</div>
    <div class="emp-l">{_ic('pino', c_ic)} {k['emp_endereco']}</div>
    <div class="emp-l">{_ic('doc', c_ic)} CNPJ: {k['emp_cnpj']}<span class="sep"></span>{_ic('email', c_ic)} {k['emp_email']}<span class="sep"></span>{_ic('fone', c_ic)} {k['emp_tel']}</div>
  </div>
  <table class="cli"><tr>
    <td class="cli-tag">{_ic('pessoa', c_ic, 22)}<div>Dados do<br>cliente</div></td>
    <td class="cli-a"><strong>Razão Social:</strong> {k['razao']}<br><strong>CNPJ/CPF:</strong> {k['cnpj']}</td>
    <td class="cli-b">
      <div>{_ic('pino', c_ic)} <strong>Endereço:</strong> {k['endereco']}</div>
      <div>{_ic('email', c_ic)} <strong>E-mail:</strong> {k['email']}</div>
      <div>{_ic('fone', c_ic)} <strong>Tel:</strong> {k['telefone']}</div>
    </td>
  </tr></table>"""
        onda = ""
        cab = None
    elif est == "a":   # faixa verde-escura com a logo em branco
        cab = (f'<div class="hd-a"><div class="hd-a-swoosh">{_SWOOSH}</div>'
               f'<img class="logo-img" src="{_logo_claro(k["logo_uri"])}">'
               f'<div class="hd-id">{_ic("doc", "#FFFFFF", 30)}<div><div class="hd-num">FATURA <span>Nº {k["numero"]}</span></div>'
               f'<div class="hd-date">{_ic("calendario", "#9BE07F", 12)} Emissão: {k["data_emissao"]}</div></div></div></div>')
    else:
        cab = (f'<div class="hd"><div class="logo-block"><img class="logo-img" src="{k["logo_uri"]}"></div>'
               f'<div class="hd-id"><div class="hd-num">FATURA <span>Nº {k["numero"]}</span></div>'
               f'<div class="hd-date">{_ic("calendario", c_ic, 12)} Emissão: {k["data_emissao"]}</div></div></div>')
    if cab is not None:
      topo = cab + f"""
  <table class="cards">
    <tr><td class="card-h">{_ic('predio', '#FFFFFF', 15)} Dados da Smart</td><td class="card-gap"></td>
        <td class="card-h">{_ic('pessoa', '#FFFFFF', 15)} Dados do cliente</td></tr>
    <tr><td class="card-b">
          <div class="card-nome">{k['emp_nome']}</div>
          <div>{_ic('pino', c_ic)} {k['emp_endereco']}</div>
          <div>{_ic('doc', c_ic)} CNPJ: {k['emp_cnpj']}</div>
          <div>{_ic('email', c_ic)} {k['emp_email']}</div>
          <div>{_ic('fone', c_ic)} {k['emp_tel']}</div>
        </td><td class="card-gap"></td>
        <td class="card-b">
          <div><strong>Razão Social:</strong> {k['razao']}</div>
          <div><strong>CNPJ/CPF:</strong> {k['cnpj']}</div>
          <div class="card-div"></div>
          <div>{_ic('pino', c_ic)} <strong>Endereço:</strong> {k['endereco']}</div>
          <div>{_ic('email', c_ic)} <strong>E-mail:</strong> {k['email']}</div>
          <div>{_ic('fone', c_ic)} <strong>Tel:</strong> {k['telefone']}</div>
        </td></tr>
  </table>"""
      onda = f'<div class="onda">{_ONDA}</div>' if est == "a" else ""
    cg_ativas = '<col style="width:26%;"><col style="width:18%;"><col style="width:22%;"><col style="width:16%;"><col style="width:18%;">'
    cg_itens = '<col style="width:52%;"><col style="width:14%;"><col style="width:16%;"><col style="width:18%;">'

    return f"""<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="UTF-8">
<title>Fatura Gestora Smart</title>
<style>{_CSS}{_CSS_V2}{_CSS_V3}{_CSS_EST[est]}</style>
</head>
<body class="est-{est}">

{topo}

  <table class="comp"><tr>
    <td class="comp-a" style="white-space:nowrap;">{_ic('calendario', '#3F8A2A', 22)}<div><span>Competência</span><br><strong>{k['mes_ext']}</strong></div></td>
    <td class="comp-b">Locação de linhas e SIM cards para conectividade M2M/IoT e serviços complementares.
      Podem constar aluguéis, ativações, cancelamentos, uso adicional, fretes e serviços contratados.</td>
  </tr></table>

  <div class="sec">{_ic('barras', '#6BBF4E', 13)} Linhas Ativas (Locação)</div>
  <table class="tb">
    <colgroup>{cg_ativas}</colgroup>
    <tr class="tbl-col-header">
      <th>Operadora</th><th>Quantidade</th><th>Mensalidade</th><th>Ativação</th><th class="th-green">Subtotal</th>
    </tr>
    <tbody>{"".join(op_rows)}
      <tr class="subtotal-row">
        <td colspan="4" style="text-align:left;">SUBTOTAL LINHAS ATIVAS</td>
        <td class="td-green">{_brl(tot_ativos)}</td>
      </tr>
    </tbody>
  </table>

  <div class="sec">{_ic('camadas', '#6BBF4E', 13)} Outros Valores das Linhas</div>
  <table class="tb">
    <colgroup>{cg_itens}</colgroup>
    <tr class="tbl-col-header"><th>Item</th><th>Quantidade</th><th>Valor</th><th class="th-green">Subtotal</th></tr>
    <tbody>
      {"".join(linha(l, q, v, c) for l, q, v, c in outros)}
      <tr class="subtotal-row">
        <td colspan="3" style="text-align:left;">SUBTOTAL OUTROS VALORES</td>
        <td class="td-green">{_brl(tot_linhas - tot_ativos)}</td>
      </tr>
    </tbody>
  </table>

  <div class="sec">{_ic('caixa', '#6BBF4E', 13)} Serviços{nfse}</div>
  <table class="tb">
    <colgroup>{cg_itens}</colgroup>
    <tr class="tbl-col-header"><th>Serviço</th><th>Quantidade</th><th>Valor</th><th class="th-green">Subtotal</th></tr>
    <tbody>
      {"".join(linha(l, q, v, c) for l, q, v, c in serv)}
      <tr class="subtotal-row">
        <td colspan="3" style="text-align:left;">SUBTOTAL SERVIÇOS</td>
        <td class="td-green">{_brl(tot_serv)}</td>
      </tr>
    </tbody>
  </table>

  {trib_html}

  <div class="total-final">
    <span class="tf-label">{_ic('moedas', '#9BE07F', 20)} Total Geral</span>
    <span class="tf-value">{_brl(k['total'])}</span>
  </div>
  {nota}
  {onda}
</body>
</html>"""
