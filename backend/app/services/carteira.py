"""Carteira da Cobrança (Cobrança v2, aprovada pelo Diego em 04/12/2026 — ver docs/COBRANCA_V2.md).

Tudo o que está para receber, dos dois bancos, num lugar só:
  • Asaas: pela API (tabela asaas_payments_sync, atualizada pela sincronização);
  • Itaú: pela planilha que o analista sobe no Painel (tabela itau_boletos).
Tipo do boleto: Asaas com "[ Competência …" na descrição = boleto de CICLO; sem isso = AVULSA (SMS, placas,
equipamentos, anuidade de simcard, parcelas de pedido…). Itaú = sempre ciclo.
SÓ LEITURA: nada aqui altera boleto, ciclo ou fila.
"""
import calendar
import re
from datetime import date, timedelta

from sqlalchemy import text as _t
from sqlalchemy.orm import Session

from app.services import cobranca as svc
from app.services import conferencia_ciclo as cc

ABERTOS_ASAAS = ("PENDING", "OVERDUE", "DUNNING_REQUESTED")
PAGOS_ASAAS = ("RECEIVED", "CONFIRMED", "RECEIVED_IN_CASH", "DUNNING_RECEIVED")
MESES = ["", "Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"]


def _rot(mes: int, ano: int) -> str:
    return f"{mes:02d}/{ano}"


_MES_N = {"JANEIRO": 1, "FEVEREIRO": 2, "MARCO": 3, "MARÇO": 3, "ABRIL": 4, "MAIO": 5, "JUNHO": 6, "JULHO": 7, "AGOSTO": 8,
          "SETEMBRO": 9, "OUTUBRO": 10, "NOVEMBRO": 11, "DEZEMBRO": 12}
_RE_COMP = re.compile(r"\[\s*compet[eê]ncia\s+([^\]]+)\]", re.I)


def ciclo_do_boleto(descricao, venc: date) -> str:
    """Ciclo (MM/AAAA) de um boleto de ciclo: o mês da "[ Competência MÊS ]" da descrição (vários meses = o último);
    sem isso, o mês anterior ao vencimento (mesma regra da competência da régua). Ano: o do vencimento, ou o anterior
    quando o mês da competência é igual/maior que o do vencimento (ex.: DEZEMBRO com vencimento em janeiro)."""
    mes = None
    m = _RE_COMP.search(str(descricao or ""))
    if m:
        achados = [_MES_N[w] for w in re.findall(r"[A-Za-zÇç]+", m.group(1).upper()) if w in _MES_N]
        mes = achados[-1] if achados else None
    if mes is None:
        mes = venc.month - 1 or 12
    ano = venc.year if mes < venc.month else venc.year - 1
    return _rot(mes, ano)


def _ultima_comunicacao(db: Session) -> dict:
    """boleto_ref (sem sufixo) → {"etapa": nome, "em": iso} do último e-mail/WhatsApp REAL enviado (modo teste não conta)."""
    nomes = {r.chave: r.nome for r in db.execute(_t("SELECT chave, nome FROM cobranca_etapas"))}
    out = {}
    linhas = db.execute(_t("""
        SELECT split_part(e.boleto_ref, '#', 1) AS ref, e.etapa, e.canal, e.enviado_em
          FROM cobranca_envios e
         WHERE e.status = 'enviado' AND NOT COALESCE(e.modo_teste, false) AND e.etapa <> 'lancamento' AND e.enviado_em IS NOT NULL
        UNION ALL
        SELECT split_part(b.boleto_ref, '#', 1), e.etapa, e.canal, e.enviado_em
          FROM cobranca_envio_boletos b JOIN cobranca_envios e ON e.id = b.envio_id
         WHERE e.status = 'enviado' AND NOT COALESCE(e.modo_teste, false) AND e.enviado_em IS NOT NULL""")).fetchall()
    for r in linhas:
        atual = out.get(r.ref)
        if atual is None or r.enviado_em.isoformat() > atual["em"]:
            out[r.ref] = {"etapa": nomes.get(r.etapa, r.etapa), "canal": r.canal, "em": r.enviado_em.isoformat()}
    return out


def carteira(db: Session, hoje: date = None) -> dict:
    hoje = hoje or svc.hoje_br()
    svc.garantir_etapas(db)
    cfg = svc.carregar_cfg(db)
    excl = svc._excluidos(db)
    desde_aberto = hoje - timedelta(days=400)
    m = hoje.month - 3
    desde_pago = date(hoje.year + (m - 1) // 12, (m - 1) % 12 + 1, 1)          # pagos: vencimento nos últimos ~3 meses

    conf = cc.conferir(db)
    ult = _ultima_comunicacao(db)
    rows = []
    for r in db.execute(_t("""
        SELECT asaas_id, customer_name, customer_cpf_cnpj, external_reference, value, due_date, payment_date, status,
               invoice_url, description, invoice_number
          FROM asaas_payments_sync
         WHERE COALESCE(billing_type,'BOLETO') = ANY(:bt) AND COALESCE(value,0) > 0 AND due_date IS NOT NULL
           AND ((status = ANY(:ab) AND due_date >= :da) OR (status = ANY(:pg) AND due_date >= :dp))"""),
            {"bt": list(svc.TIPOS_ASAAS), "ab": list(ABERTOS_ASAAS), "pg": list(PAGOS_ASAAS), "da": desde_aberto, "dp": desde_pago}):
        doc = svc.so_digitos(r.customer_cpf_cnpj)
        if doc in excl:
            continue
        ref = f"asaas:{r.asaas_id}:{r.due_date.isoformat()}"
        ciclo = cc.eh_ciclo_asaas(r.description)
        cf = conf.get(ref) or {}
        aberto = r.status in ABERTOS_ASAAS
        rows.append({"ref": ref, "b": "Asaas", "t": "ciclo" if ciclo else "avulsa", "c": ciclo_do_boleto(r.description, r.due_date) if ciclo else None,
                     "id": svc.id_canonico(r.external_reference, doc), "doc": doc, "n": r.customer_name or "",
                     "v": r.due_date.isoformat(), "val": round(float(r.value or 0), 2),
                     "s": "aberto" if aberto else "pago", "neg": r.status.startswith("DUNNING_REQ"),
                     "pg": r.payment_date.isoformat() if r.payment_date else None,
                     "d": "" if ciclo else (r.description or "")[:120], "nb": r.invoice_number or r.asaas_id,
                     "link": bool((r.invoice_url or "").startswith("http")), "pdf": None,
                     "conf": (cf.get("motivo") or "") if (aberto and ciclo and cf and not cf.get("ok")) else "",
                     "u": ult.get(ref)})
    pdfs = {x[0] for x in db.execute(_t("SELECT nosso_numero FROM cobranca_boletos_itau"))}
    for r in db.execute(_t("""
        SELECT nosso_numero, pagador, cpf_cnpj, valor_titulo, data_vencimento, data_pagamento, data_baixa, status
          FROM itau_boletos
         WHERE COALESCE(status,'') <> 'cancelada' AND COALESCE(valor_titulo,0) > 0 AND data_vencimento IS NOT NULL
           AND data_vencimento >= :da"""), {"da": desde_aberto}):
        pago = bool(r.data_pagamento) or (r.status or "") == "paga"
        if not pago and r.data_baixa:
            continue                                         # baixado sem pagamento: não está mais para receber
        if pago and r.data_vencimento < desde_pago:
            continue
        doc = svc.so_digitos(r.cpf_cnpj)
        if doc in excl:
            continue
        ref = f"itau:{r.nosso_numero}:{r.data_vencimento.isoformat()}"
        cf = conf.get(ref) or {}
        rows.append({"ref": ref, "b": "Itaú", "t": "ciclo", "c": ciclo_do_boleto("", r.data_vencimento), "id": f"ss_{doc}" if doc else None, "doc": doc,
                     "n": r.pagador or "", "v": r.data_vencimento.isoformat(), "val": round(float(r.valor_titulo or 0), 2),
                     "s": "pago" if pago else "aberto", "neg": False,
                     "pg": r.data_pagamento.isoformat() if r.data_pagamento else None, "d": "", "nb": r.nosso_numero,
                     "link": False, "pdf": r.nosso_numero in pdfs,
                     "conf": (cf.get("motivo") or "") if (not pago and cf and not cf.get("ok")) else "", "u": ult.get(ref)})

    # ciclos aprovados (filtro "Ciclo") e clientes do ciclo SEM boleto emitido
    ciclos = []
    for c in db.execute(_t("""SELECT id, month, year, data_fim FROM billing_cycles WHERE status IN ('APROVADO','FECHADO')
                                ORDER BY year DESC, month DESC LIMIT 3""")):
        ciclos.append({"id": c.id, "rot": _rot(c.month, c.year), "nome": f"{MESES[c.month]}/{c.year}"})
    com_boleto = {(r["c"], cc.doc_norm(r["doc"])) for r in rows if r["t"] == "ciclo" and r["c"]}
    if ciclos:                                           # criados pelo sistema (Lançamento Asaas) e ainda não sincronizados
        rot_id = {c["id"]: c["rot"] for c in ciclos}
        for r in db.execute(_t("""SELECT cycle_id, id_smart FROM asaas_remessa_itens WHERE cycle_id = ANY(:i) AND ambiente = 'producao'
                                   AND status IN ('criada','existente') AND asaas_payment_id IS NOT NULL"""), {"i": list(rot_id)}):
            com_boleto.add((rot_id[r.cycle_id], cc.doc_norm(r.id_smart)))
    nomes = {}
    for r in db.execute(_t("SELECT id_smart, nome FROM client_profiles")):
        nomes[r.id_smart] = r.nome
    if ciclos:
        for r in db.execute(_t("""SELECT s.cycle_id, s.id_smart, s.total_final FROM billing_client_summaries s
                                   WHERE s.cycle_id = ANY(:i) AND COALESCE(s.total_final,0) > 0"""), {"i": [c["id"] for c in ciclos]}):
            c = next(x for x in ciclos if x["id"] == r.cycle_id)
            doc = cc.doc_norm(r.id_smart)
            if not doc or doc in excl or re.sub(r"\D", "", r.id_smart or "") in excl or (c["rot"], doc) in com_boleto:
                continue
            rows.append({"ref": f"semboleto:{r.cycle_id}:{doc}", "b": "", "t": "ciclo", "c": c["rot"], "id": r.id_smart, "doc": doc,
                         "n": nomes.get(r.id_smart) or r.id_smart, "v": None, "val": round(float(r.total_final or 0), 2),
                         "s": "semboleto", "neg": False, "pg": None, "d": "", "nb": None, "link": False, "pdf": None, "conf": "", "u": None})

    # contato por cliente (e-mail do cadastro tem prioridade; endereço devolvido não conta) + WhatsApp autorizado + pausa
    contatos = svc.mapa_contatos(db)
    invalidos = {r[0] for r in db.execute(_t("SELECT email FROM cobranca_emails_invalidos WHERE NOT COALESCE(liberado, false)"))}
    consent = {r[0]: r[1] for r in db.execute(_t("SELECT id_smart, status FROM cobranca_whatsapp_consent"))}
    pausados = svc._pausados(db, hoje)
    clientes = {}
    for r in rows:
        k = r["id"] or r["doc"]
        if k in clientes:
            continue
        c = contatos.get(r["id"]) or contatos.get(r["doc"]) or {}
        bruta = svc.emails_validos(c.get("email"))
        lista = [x for x in bruta if x not in invalidos]
        clientes[k] = {"email": ", ".join(lista), "devolvido": bool(bruta and not lista), "wa": consent.get(r["id"]) == "aceitou",
                       "pausado": r["id"] in pausados}

    etapas = [{"chave": e.chave, "nome": e.nome, "dias": e.dias, "ativa": bool(e.ativa), "email": "email" in str(e.canais or "")}
              for e in db.execute(_t("SELECT chave, nome, dias, ativa, canais FROM cobranca_etapas ORDER BY ordem"))]
    return {"hoje": hoje.isoformat(), "linhas": rows, "clientes": clientes, "ciclos": ciclos, "etapas": etapas,
            "frescor": svc.frescor(db, cfg)}


# ── Gerar e-mails pela Carteira (vão para a Fila, aguardando aprovação — nada sai sozinho) ──────────────────

MENSAGENS = ("auto", "lancamento", "lembrete", "vence_hoje", "atraso", "bloqueio")


def _boleto_atual(db: Session, ref: str):
    """Boleto em aberto AGORA (Asaas PENDING/OVERDUE; Itaú sem pagamento/baixa), no formato da régua. None = não está em aberto."""
    p = (ref or "").split(":")
    if len(p) != 3:
        return None
    if p[0] == "asaas":
        r = db.execute(_t("""SELECT asaas_id, customer_name, customer_cpf_cnpj, external_reference, value, due_date, invoice_url, description
                               FROM asaas_payments_sync WHERE asaas_id = :a AND status = ANY(:st)"""),
                       {"a": p[1], "st": list(svc.STATUS_ABERTOS_ASAAS)}).fetchone()
        if not r or not r.due_date or r.due_date.isoformat() != p[2]:
            return None
        doc = svc.so_digitos(r.customer_cpf_cnpj)
        return dict(origem="asaas", ref=ref, ref_id=r.asaas_id, cnpj=doc, id_smart=svc.id_canonico(r.external_reference, doc),
                    nome=r.customer_name, valor=float(r.value or 0), venc=r.due_date, link=r.invoice_url, desc=(r.description or "")[:300],
                    boleto_ok=bool((r.invoice_url or "").startswith("http")), ciclo=cc.eh_ciclo_asaas(r.description))
    if p[0] == "itau":
        r = db.execute(_t("""SELECT i.nosso_numero, i.pagador, i.cpf_cnpj, i.valor_titulo, i.data_vencimento,
                                    EXISTS (SELECT 1 FROM cobranca_boletos_itau b WHERE b.nosso_numero = i.nosso_numero) AS tem_pdf
                               FROM itau_boletos i
                              WHERE i.nosso_numero = :n AND i.data_pagamento IS NULL AND i.data_baixa IS NULL
                                AND COALESCE(i.status,'') NOT IN ('paga','cancelada')"""), {"n": p[1]}).fetchone()
        if not r or not r.data_vencimento or r.data_vencimento.isoformat() != p[2]:
            return None
        doc = svc.so_digitos(r.cpf_cnpj)
        return dict(origem="itau", ref=ref, ref_id=r.nosso_numero, cnpj=doc, id_smart=f"ss_{doc}" if doc else None, nome=r.pagador,
                    valor=float(r.valor_titulo or 0), venc=r.data_vencimento, link=None, desc="", boleto_ok=bool(r.tem_pdf), ciclo=True)
    return None


def mensagem_do_boleto(msg: str, venc: date, hoje: date) -> tuple:
    """(etapa, motivo_recusa). "auto" escolhe pela situação; mensagem escolhida que não combina com o boleto é recusada."""
    d = (venc - hoje).days
    if msg == "auto":
        return ("lembrete" if d > 0 else "vence_hoje" if d == 0 else "atraso"), ""
    if msg == "lembrete" and d <= 0:
        return msg, "Lembrete é só para boleto a vencer"
    if msg == "vence_hoje" and d != 0:
        return msg, "Vencimento é só para boleto que vence hoje"
    if msg in ("atraso", "bloqueio") and d >= 0:
        return msg, "Em atraso/Bloqueio é só para boleto vencido"
    if msg == "lancamento" and d < 0:
        return msg, "Lançamento é só para boleto que ainda não venceu"
    return msg, ""


def gerar_manual(db: Session, refs: list, msg: str, hoje: date = None) -> dict:
    """Cria itens na Fila (status pendente/travado) para os boletos escolhidos. Idempotente no dia: repetir não duplica."""
    from app.models.extra import CobrancaEtapa
    hoje = hoje or svc.hoje_br()
    if msg not in MENSAGENS:
        raise ValueError("mensagem inválida")
    svc.garantir_etapas(db)
    etapas = {e.chave: e for e in db.query(CobrancaEtapa).all()}
    contatos, excl, pausados = svc.mapa_contatos(db), svc._excluidos(db), svc._pausados(db, hoje)
    invalidos = {r[0] for r in db.execute(_t("SELECT email FROM cobranca_emails_invalidos WHERE NOT COALESCE(liberado, false)"))}
    bols, recusados = [], []
    for ref in dict.fromkeys(refs or []):
        b = _boleto_atual(db, ref)
        if b is None:
            recusados.append({"ref": ref, "motivo": "boleto não está mais em aberto (pagou, foi cancelado ou mudou o vencimento)"})
            continue
        if not b["id_smart"] or b["cnpj"] in excl:
            recusados.append({"ref": ref, "nome": b["nome"], "motivo": "cliente fora da régua (sem identificação ou excluído)"})
            continue
        if b["id_smart"] in pausados:
            recusados.append({"ref": ref, "nome": b["nome"], "motivo": "cliente pausado ou arquivado na régua"})
            continue
        etapa, mot = mensagem_do_boleto(msg, b["venc"], hoje)
        if mot:
            recusados.append({"ref": ref, "nome": b["nome"], "motivo": mot})
            continue
        b["etapa"] = etapa
        bols.append(b)
    refs_conf = [b["ref"] for b in bols if b["ciclo"]]
    conf = cc.conferir(db, {b["cnpj"] for b in bols if b["ciclo"]}) if refs_conf else {}

    def destino(b):
        c = contatos.get(b["id_smart"]) or contatos.get(b["cnpj"]) or {}
        bruta = svc.emails_validos(c.get("email"))
        lista = [x for x in bruta if x not in invalidos]
        return lista, bruta, c.get("origem")

    criados, travados, repetidos = 0, 0, 0
    sufixo = f"#m{hoje.strftime('%Y%m%d')}"
    # lançamento: 1 e-mail por cliente com todos os boletos escolhidos dele
    lanc = [b for b in bols if b["etapa"] == "lancamento"]
    por_cli = {}
    for b in lanc:
        por_cli.setdefault(b["id_smart"], []).append(b)
    for id_smart, grupo in por_cli.items():
        grupo.sort(key=lambda x: (x["venc"], x["ref"]))
        lista, bruta, origem = destino(grupo[0])
        n = (db.execute(_t("SELECT count(*) FROM cobranca_envios WHERE etapa = 'lancamento' AND id_smart = :s"), {"s": id_smart}).scalar() or 0) + 1
        ref_l = f"lanc:{id_smart}:{hoje.isoformat()}:m{n}"
        ok = svc._inserir(db, etapa="lancamento", canal="email", ref=ref_l, status="pendente", origem="lancamento", id_smart=id_smart,
                          cnpj=grupo[0]["cnpj"], nome=(grupo[0]["nome"] or "")[:300], venc=grupo[0]["venc"], valor=sum(x["valor"] for x in grupo),
                          destino=", ".join(lista) or None, destino_origem=origem if lista else None, desc=f"{len(grupo)} boleto(s)")
        if not ok:
            repetidos += len(grupo)
            continue
        eid = db.execute(_t("SELECT id FROM cobranca_envios WHERE etapa='lancamento' AND boleto_ref=:r AND canal='email'"), {"r": ref_l}).scalar()
        db.execute(_t("UPDATE cobranca_envios SET manual = TRUE WHERE id = :i"), {"i": eid})
        for b in grupo:
            db.execute(_t("""INSERT INTO cobranca_envio_boletos (envio_id, boleto_ref, origem, ref_id, vencimento, valor, link)
                              VALUES (:i, :r, :o, :f, :v, :val, :l) ON CONFLICT (boleto_ref) DO NOTHING"""),
                       {"i": eid, "r": b["ref"] + f"#m{eid}", "o": b["origem"], "f": b["ref_id"], "v": b["venc"], "val": b["valor"], "l": b["link"]})
        svc._recalcular_grupo(db, eid, lista, devolvido=bool(bruta and not lista), conf=conf)
        st = db.execute(_t("SELECT status FROM cobranca_envios WHERE id = :i"), {"i": eid}).scalar()
        criados += 1
        travados += st != "pendente"
    # demais mensagens: 1 item por boleto
    for b in bols:
        if b["etapa"] == "lancamento":
            continue
        et = etapas.get(b["etapa"])
        lista, bruta, origem = destino(b)
        conf_ok, conf_mot = cc.situacao(conf, [b["ref"]]) if b["ciclo"] else (True, "")
        status, erro = "pendente", None
        if not lista:
            status, erro = "sem_contato", ("e-mail devolvido anteriormente: " + ", ".join(bruta)) if bruta else None
        elif not conf_ok:
            status, erro = "conferir", conf_mot
        elif et is not None and et.anexa_boleto and not b["boleto_ok"]:
            status = "sem_boleto"
            erro = ("boleto do Itaú ainda não foi enviado ao sistema (aba Boletos Itaú)" if b["origem"] == "itau"
                    else "fatura do Asaas sem link — conferir o boleto no Asaas")
        ok = svc._inserir(db, etapa=b["etapa"], canal="email", ref=b["ref"] + sufixo, status=status, erro=erro, origem=b["origem"],
                          id_smart=b["id_smart"], cnpj=b["cnpj"], nome=(b["nome"] or "")[:300], venc=b["venc"], valor=b["valor"],
                          link=b["link"], desc=b["desc"], destino=", ".join(lista or bruta) or None,
                          destino_origem=origem if (lista or bruta) else None)
        if not ok:
            repetidos += 1
            continue
        db.execute(_t("UPDATE cobranca_envios SET manual = TRUE WHERE etapa = :e AND boleto_ref = :r AND canal = 'email'"),
                   {"e": b["etapa"], "r": b["ref"] + sufixo})
        criados += 1
        travados += status != "pendente"
    db.commit()
    return {"criados": criados, "travados": travados, "repetidos": repetidos, "recusados": recusados}


def previa_manual(db: Session, refs: list, msg: str, id_smart: str, hoje: date = None) -> dict:
    """Prévia do e-mail REAL (layout da régua) que o cliente `id_smart` receberia com esta escolha. Não grava nada."""
    from app.models.extra import CobrancaEtapa
    hoje = hoje or svc.hoje_br()
    cfg = svc.carregar_cfg(db)
    bols = [b for b in (_boleto_atual(db, r) for r in dict.fromkeys(refs or [])) if b and b["id_smart"] == id_smart]
    if not bols:
        return {"erro": "nenhum boleto em aberto deste cliente na seleção"}
    bols.sort(key=lambda x: (x["venc"], x["ref"]))
    etapa, mot = mensagem_do_boleto(msg, bols[0]["venc"], hoje)
    if mot:
        return {"erro": mot}
    et = db.get(CobrancaEtapa, etapa)
    c = svc.mapa_contatos(db)
    cont = c.get(id_smart) or c.get(bols[0]["cnpj"]) or {}
    para = cont.get("email") or ""

    class _E:
        pass
    e = _E()
    b = bols[0]
    e.nome, e.valor, e.vencimento, e.link, e.origem, e.boleto_ref, e.id = b["nome"], b["valor"], b["venc"], b["link"], b["origem"], b["ref"], 0
    if etapa == "lancamento":
        dados = []
        for x in bols:
            if x["venc"] < hoje:
                continue
            anexo = None
            if x["origem"] == "itau":
                r = db.execute(_t("SELECT linha_digitavel FROM cobranca_boletos_itau WHERE nosso_numero = :n"), {"n": x["ref_id"]}).fetchone()
                anexo = {"bytes": b"", "linha": r[0]} if r else None
            dados.append({"valor": x["valor"], "venc": x["venc"], "link": x["link"] if (x["link"] or "").startswith("http") else None,
                          "anexo": anexo, "origem": x["origem"], "ref_id": x["ref_id"]})
        m = svc.montar_email_lancamento(e, et, cfg, hoje, dados)
    else:
        anexo = None
        if b["origem"] == "itau":
            r = db.execute(_t("SELECT linha_digitavel FROM cobranca_boletos_itau WHERE nosso_numero = :n"), {"n": b["ref_id"]}).fetchone()
            anexo = {"bytes": b"", "linha": r[0]} if r else None
        m = svc.montar_email(e, et, cfg, hoje, anexo)
    html = svc.html_com_imagens(m["html"], m["inline"]) if hasattr(svc, "html_com_imagens") else m["html"]
    return {"assunto": m["assunto"], "para": para, "mensagem": et.nome if et else etapa, "html": html,
            "boletos": len(bols) if etapa == "lancamento" else 1}
