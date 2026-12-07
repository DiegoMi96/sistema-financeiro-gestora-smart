"""Tributos destacados na fatura (Configurações → Empresa) — decisão do Diego 07/12/2026.

- Lista em system_settings.tributos_fatura (JSON): [{nome, aliquota (% ou null), incide, desde}].
  incide: "ambos" | "linhas" | "servicos"; desde: "AAAA-MM" (competência a partir da qual vale) ou "".
- Só entra no PDF o tributo com alíquota preenchida (inclusive 0%) e vigente na competência da fatura.
  Mesmo nome repetido com "desde" diferentes = histórico de alíquota: vale o mais recente ≤ competência.
- Cálculo SEMPRE "por fora" (modelo de CBS/IBS): o valor da fatura NÃO muda; os tributos são destacados
  dentro dele. base = valor ÷ (1 + soma das alíquotas que incidem naquela origem); tributo = base × alíquota.
  Conferido com o modelo do Diego (Fatura 933): linhas R$ 118.685,32, CBS 11,2% + IBS(E) 0,1% →
  base 106.635,51; CBS R$ 11.943,17; IBS(E) R$ 106,64.
"""
import json
import re

PADRAO = [{"nome": n, "aliquota": None, "incide": "ambos", "desde": ""}
          for n in ("CBS", "IBS (E)", "IBS (M)", "ISS", "PIS", "COFINS", "ICMS")]
INCIDE = ("ambos", "linhas", "servicos")


def validar(lista) -> list:
    """Normaliza e valida a lista vinda da tela. ValueError com mensagem em português."""
    if isinstance(lista, str):
        try:
            lista = json.loads(lista or "[]")
        except Exception:
            raise ValueError("Tributos: formato inválido.")
    if not isinstance(lista, list) or len(lista) > 40:
        raise ValueError("Tributos: lista inválida.")
    out = []
    for t in lista:
        nome = str((t or {}).get("nome") or "").strip()[:30]
        if not nome:
            continue
        a = (t or {}).get("aliquota")
        if a in ("", None):
            aliq = None
        else:
            try:
                aliq = round(float(str(a).replace(",", ".")), 4)
            except Exception:
                raise ValueError(f"Tributos: alíquota inválida em {nome}.")
            if not 0 <= aliq < 100:
                raise ValueError(f"Tributos: a alíquota de {nome} deve ficar entre 0 e 100%.")
        inc = (t or {}).get("incide") or "ambos"
        if inc not in INCIDE:
            raise ValueError(f"Tributos: 'incide sobre' inválido em {nome}.")
        desde = str((t or {}).get("desde") or "").strip()
        if desde and not re.fullmatch(r"\d{4}-(0[1-9]|1[0-2])", desde):
            raise ValueError(f"Tributos: 'vale a partir de' inválido em {nome} (use mês/ano).")
        out.append({"nome": nome, "aliquota": aliq, "incide": inc, "desde": desde})
    return out


def carregar(db) -> list:
    from sqlalchemy import text
    try:
        v = db.execute(text("SELECT value FROM system_settings WHERE key = 'tributos_fatura'")).scalar()
    except Exception:
        v = None
    if not v:
        return [dict(x) for x in PADRAO]
    try:
        return validar(v)
    except ValueError:
        return [dict(x) for x in PADRAO]


def vigentes(lista: list, ano: int, mes: int) -> list:
    """Tributos com alíquota preenchida (inclusive 0%) valendo na competência (ano, mes), na ordem da lista."""
    comp = f"{ano:04d}-{mes:02d}"
    escolhido = {}
    for t in lista:
        if t["desde"] and t["desde"] > comp:
            continue
        atual = escolhido.get(t["nome"].lower())
        if atual is None or (t["desde"] or "") >= (atual["desde"] or ""):
            escolhido[t["nome"].lower()] = t
    ordem = []
    for t in lista:
        e = escolhido.get(t["nome"].lower())
        if e is not None and e not in ordem and e["aliquota"] is not None:   # 0% preenchido também aparece
            ordem.append(e)
    return ordem


def calcular(lista: list, ano: int, mes: int, valores: dict) -> dict:
    """valores = {"linhas": R$, "servicos": R$}. Devolve {"tributos": [...], "linhas": {nome: R$}, "servicos": {...},
    "total": {nome: R$}, "soma": R$}. Sem tributo vigente → tributos = []."""
    ts = vigentes(lista, ano, mes)
    res = {"tributos": [{"nome": t["nome"], "aliquota": t["aliquota"]} for t in ts], "total": {}, "soma": 0.0}
    for origem in ("linhas", "servicos"):
        aplic = [t for t in ts if t["incide"] in ("ambos", origem)]
        soma_aliq = sum(t["aliquota"] for t in aplic) / 100.0
        base = (valores.get(origem) or 0) / (1 + soma_aliq) if soma_aliq else 0
        res[origem] = {t["nome"]: (round(base * t["aliquota"] / 100.0, 2) if t in aplic else 0.0) for t in ts}
    for t in ts:
        res["total"][t["nome"]] = round(res["linhas"][t["nome"]] + res["servicos"][t["nome"]], 2)
    res["soma"] = round(sum(res["total"].values()), 2)
    return res
