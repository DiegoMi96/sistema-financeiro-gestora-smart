"""Conferência BOLETO × CICLO da régua de cobrança (pedido do Diego, 30/11/2026).

Regra: a régua só cobra boleto que bate EXATAMENTE (ao centavo) com o ciclo de faturamento aprovado.
  • Ciclo do boleto = último ciclo APROVADO/FECHADO que terminou ANTES da emissão do boleto
    (ciclo 11/2026 termina em 19/11 → boletos emitidos a partir de 20/11 são dele).
    Emissão: Itaú `data_emissao`; Asaas `date_created`.
  • Cliente = CNPJ/CPF (só dígitos) do boleto × `id_smart` (ss_<dígitos>) do resumo do ciclo.
  • Valor: a SOMA dos boletos do cliente naquele ciclo (Asaas + Itaú, inclusive já pagos; cancelados/estornados
    não contam) tem de ser igual ao `total_final` do cliente no ciclo. Se a soma não bate mas UM boleto sozinho
    bate, esse vale e os outros são "a mais" (não fazem parte do ciclo).
  • Qualquer diferença (mesmo R$ 0,01), cliente fora do ciclo, ciclo não aprovado ou boleto sem data de emissão
    → o item fica em "conferir" na fila. O ANALISTA pode validar com motivo (tabela `cobranca_conferencia_validada`);
    a validação vale só para aquele valor — se o boleto mudar de valor, volta a pedir conferência.
  • AVULSA (Cobrança v2, 04/12/2026): boleto do Asaas SEM "[ Competência …" na descrição (SMS, placas, equipamentos,
    anuidade de simcard, parcelas de pedido…) não é de ciclo — não entra na soma do ciclo e nunca fica em "conferir".
    Itaú é sempre ciclo.
Só leitura nos dados de faturamento/bancos; nada aqui altera ciclo, boleto ou cobrança.
"""
import calendar
import re
from datetime import date, timedelta

from sqlalchemy import text as _t

TOL = 0.005
RE_CICLO = re.compile(r"\[\s*compet", re.I)


def eh_ciclo_asaas(descricao) -> bool:
    """Boleto do Asaas de CICLO: descrição com "[ Competência …". Sem isso = avulsa."""
    return bool(RE_CICLO.search(str(descricao or "")))
STATUS_FORA_ASAAS = ("REFUNDED", "REFUND_REQUESTED", "REFUND_IN_PROGRESS", "DELETED", "CHARGEBACK_REQUESTED")


def doc_norm(v) -> str:
    """CPF/CNPJ só dígitos com os zeros à esquerda (o cadastro do ciclo às vezes guarda sem: ss_604241097 = CPF 00604241097)."""
    d = re.sub(r"\D", "", str(v or ""))
    if not d:
        return ""
    return d.zfill(11) if len(d) <= 11 else d.zfill(14)


def _variantes(docs) -> list:
    out = set()
    for c in docs:
        d = re.sub(r"\D", "", str(c or ""))
        if d:
            out |= {d, d.lstrip("0"), doc_norm(d)}
    return sorted(out)


def _dig(v) -> str:
    return re.sub(r"\D", "", str(v or ""))


def _brl(v: float) -> str:
    s = f"{float(v or 0):,.2f}"
    return "R$ " + s.replace(",", "X").replace(".", ",").replace("X", ".")


def _fim_ciclo(data_fim, mes: int, ano: int) -> date:
    return data_fim or date(ano, mes, calendar.monthrange(ano, mes)[1])


def ref_cnpj(db, ref: str) -> str:
    """CNPJ/CPF (dígitos) de um boleto_ref asaas:<id>:<venc> | itau:<nosso>:<venc>."""
    p = (ref or "").split(":")
    if len(p) < 2:
        return ""
    if p[0] == "asaas":
        return _dig(db.execute(_t("SELECT customer_cpf_cnpj FROM asaas_payments_sync WHERE asaas_id = :a"), {"a": p[1]}).scalar())
    if p[0] == "itau":
        return _dig(db.execute(_t("SELECT cpf_cnpj FROM itau_boletos WHERE nosso_numero = :n"), {"n": p[1]}).scalar())
    return ""


def _inicio_ciclo(data_inicio, mes: int, ano: int) -> date:
    return data_inicio or date(ano, mes, 1)


def conferir(db, cnpjs=None) -> dict:
    """{boleto_ref: {"ok": bool, "motivo": str, "ciclo": "MM/AAAA"|None, "valor": float, "validado": bool}}.
    `cnpjs` (dígitos) limita a conferência a esses clientes; None = todos."""
    ciclos = sorted(
        ({"id": r.id, "rot": f"{r.month:02d}/{r.year}", "fim": _fim_ciclo(r.data_fim, r.month, r.year),
          "inicio": _inicio_ciclo(r.data_inicio, r.month, r.year)}
         for r in db.execute(_t("SELECT id, month, year, data_fim, data_inicio FROM billing_cycles WHERE status IN ('APROVADO','FECHADO')"))),
        key=lambda c: c["fim"])
    if cnpjs is not None:
        cnpjs = _variantes(cnpjs)
        if not cnpjs:
            return {}
    filtro_a = "AND regexp_replace(COALESCE(customer_cpf_cnpj,''), '\\D', '', 'g') = ANY(:c)" if cnpjs is not None else ""
    filtro_i = "AND regexp_replace(COALESCE(cpf_cnpj,''), '\\D', '', 'g') = ANY(:c)" if cnpjs is not None else ""
    desde = (ciclos[0]["fim"] - timedelta(days=400)) if ciclos else date(2000, 1, 1)
    par = {"c": cnpjs, "st": list(STATUS_FORA_ASAAS), "d": desde}
    bols = []
    out = {}
    for r in db.execute(_t(f"""SELECT asaas_id, customer_cpf_cnpj, value, due_date, date_created, description FROM asaas_payments_sync
                                WHERE NOT (status = ANY(:st)) AND COALESCE(due_date, :d) >= :d {filtro_a}"""), par):
        if r.due_date is None:
            continue
        if not eh_ciclo_asaas(r.description):              # avulsa: fora da conferência com o ciclo
            out[f"asaas:{r.asaas_id}:{r.due_date.isoformat()}"] = {"ok": True, "ciclo": None, "valor": float(r.value or 0), "motivo": "", "avulsa": True}
            continue
        bols.append({"ref": f"asaas:{r.asaas_id}:{r.due_date.isoformat()}", "cnpj": doc_norm(r.customer_cpf_cnpj),
                     "valor": float(r.value or 0), "emissao": r.date_created.date() if hasattr(r.date_created, "date") else r.date_created})
    for r in db.execute(_t(f"""SELECT nosso_numero, cpf_cnpj, valor_titulo, data_vencimento, data_emissao FROM itau_boletos
                                WHERE COALESCE(status,'') <> 'cancelada' AND COALESCE(data_vencimento, :d) >= :d {filtro_i}"""), par):
        if r.data_vencimento is None:
            continue
        bols.append({"ref": f"itau:{r.nosso_numero}:{r.data_vencimento.isoformat()}", "cnpj": doc_norm(r.cpf_cnpj),
                     "valor": float(r.valor_titulo or 0), "emissao": r.data_emissao})

    def ciclo_de(emissao):
        if not emissao:
            return None
        # Usa data_inicio do ciclo: boleto emitido dentro ou após o início do ciclo pertence a ele.
        # Antes usávamos fim < emissao, mas ciclos rolantes (ex.: 19/11→19/12) têm boletos
        # emitidos ANTES do fim do ciclo, então o critério errado os jogava no ciclo anterior.
        cand = [c for c in ciclos if c["inicio"] <= emissao]
        return cand[-1] if cand else None

    resumo = {}
    ids = sorted({c["id"] for c in ciclos})
    if ids:
        for r in db.execute(_t(f"""SELECT cycle_id, id_smart, total_final FROM billing_client_summaries WHERE cycle_id = ANY(:i)
                                   {"AND regexp_replace(COALESCE(id_smart,''), '\\D', '', 'g') = ANY(:c)" if cnpjs is not None else ""}"""),
                                {"i": ids, "c": cnpjs}):
            resumo[(r.cycle_id, doc_norm(r.id_smart))] = float(r.total_final or 0)

    grupos = {}
    for b in bols:
        c = ciclo_de(b["emissao"])
        if not b["cnpj"]:
            out[b["ref"]] = {"ok": False, "ciclo": None, "valor": b["valor"], "motivo": "boleto sem CNPJ/CPF do pagador"}
        elif not b["emissao"]:
            out[b["ref"]] = {"ok": False, "ciclo": None, "valor": b["valor"], "motivo": "boleto sem data de emissão — não dá para saber o ciclo"}
        elif c is None:
            out[b["ref"]] = {"ok": False, "ciclo": None, "valor": b["valor"],
                             "motivo": f"emitido em {b['emissao'].strftime('%d/%m/%Y')}, antes de qualquer ciclo aprovado"}
        else:
            grupos.setdefault((c["id"], b["cnpj"]), (c, []))[1].append(b)
    for (cid, cnpj), (c, lista) in grupos.items():
        total = resumo.get((cid, cnpj))
        if total is None:
            for b in lista:
                out[b["ref"]] = {"ok": False, "ciclo": c["rot"], "valor": b["valor"],
                                 "motivo": f"cliente não está no ciclo {c['rot']} (emitido em {b['emissao'].strftime('%d/%m/%Y')})"}
            continue
        soma = round(sum(b["valor"] for b in lista), 2)
        if abs(soma - total) < TOL:
            for b in lista:
                out[b["ref"]] = {"ok": True, "ciclo": c["rot"], "valor": b["valor"], "motivo": ""}
            continue
        exato = next((b for b in sorted(lista, key=lambda x: x["ref"]) if abs(b["valor"] - total) < TOL), None)
        for b in lista:
            if exato is not None and b is exato:
                out[b["ref"]] = {"ok": True, "ciclo": c["rot"], "valor": b["valor"], "motivo": ""}
            elif exato is not None:
                out[b["ref"]] = {"ok": False, "ciclo": c["rot"], "valor": b["valor"],
                                 "motivo": f"boleto a mais: o ciclo {c['rot']} tem {_brl(total)} para este cliente e já existe o boleto com esse valor; "
                                           f"este ({_brl(b['valor'])}) não faz parte do ciclo"}
            else:
                n = len(lista)
                out[b["ref"]] = {"ok": False, "ciclo": c["rot"], "valor": b["valor"],
                                 "motivo": (f"valor diferente do ciclo {c['rot']}: boleto {_brl(soma)} × ciclo {_brl(total)} (diferença {_brl(soma - total)})" if n == 1 else
                                            f"soma dos {n} boletos {_brl(soma)} × ciclo {c['rot']} {_brl(total)} (diferença {_brl(soma - total)})")}
    # validações do analista (valem só para o mesmo valor)
    pend = [r for r, v in out.items() if not v["ok"]]
    if pend:
        val = {r.boleto_ref: float(r.valor or 0) for r in db.execute(
            _t("SELECT boleto_ref, valor FROM cobranca_conferencia_validada WHERE boleto_ref = ANY(:r)"), {"r": pend})}
        for r in pend:
            if r in val and abs(val[r] - out[r]["valor"]) < TOL:
                out[r]["ok"] = True
                out[r]["validado"] = True
    return out


def situacao(conf: dict, refs: list) -> tuple:
    """(ok, motivo) de um item da fila (1 boleto, ou vários no aviso de lançamento)."""
    motivos = []
    for r in refs:
        v = conf.get((r or "").split("#")[0])          # item manual/teste: "<ref>#…" é o mesmo boleto
        if v is None:
            motivos.append("boleto não encontrado para conferir com o ciclo")
        elif not v["ok"]:
            motivos.append(v["motivo"])
    if motivos:
        return False, ("Conferir com o ciclo: " + "; ".join(dict.fromkeys(motivos)))[:300]
    return True, ""


def refs_do_item(db, e) -> list:
    if e.etapa == "lancamento":
        return [r[0].split("#")[0] for r in db.execute(_t("SELECT boleto_ref FROM cobranca_envio_boletos WHERE envio_id = :i"), {"i": e.id})]
    return [e.boleto_ref.split("#")[0]] if e.boleto_ref and e.boleto_ref.split(":")[0] in ("asaas", "itau") else []


def conferir_item(db, e) -> tuple:
    """(ok, motivo) de um item já gravado na fila — consulta só os clientes do item."""
    refs = refs_do_item(db, e)
    if not refs:
        return True, ""
    cnpjs = {e.cnpj} | {ref_cnpj(db, r) for r in refs}
    return situacao(conferir(db, cnpjs), refs)


def ciclos_do_item(db, e) -> list:
    """Ciclos (ids de billing_cycles, sem repetir) dos boletos de ciclo de um item da fila que passaram na conferência.
    Usado para anexar o PDF detalhado do ciclo ao e-mail (07/12/2026). Avulsa e boleto que não confere ficam de fora."""
    refs = refs_do_item(db, e)
    if not refs:
        return []
    cnpjs = {e.cnpj} | {ref_cnpj(db, r) for r in refs}
    conf = conferir(db, cnpjs)
    rots = []
    for r in refs:
        v = conf.get(r)
        if v and v.get("ok") and v.get("ciclo") and v["ciclo"] not in rots:
            rots.append(v["ciclo"])
    if not rots:
        return []
    ids = {f"{r.month:02d}/{r.year}": r.id for r in db.execute(_t("SELECT id, month, year FROM billing_cycles WHERE status IN ('APROVADO','FECHADO')"))}
    return [ids[x] for x in rots if x in ids]
