"""Previsão da apresentação (link público da Controladoria) — pedido do Diego, 01/12/2026.

Lê a planilha de previsão do Diego (ex.: PREVISAO.xlsx, aba "DFC Diario Atualizado…") e transforma em JSON:
  • cabeçalho = linha com "DESCRIÇÃO"; meses = células de data dessa linha, SÓ as colunas visíveis no Excel
    (as ocultas ficam de fora, como no print que ele apresenta);
  • linha de nível 0 (sem recuo de grupo) = linha principal; linhas de nível 1 logo abaixo = sub-linhas dela;
  • para em "Margem EBITDA" (o que vem depois é rascunho da planilha);
  • valores exatamente como a planilha calculou (valores salvos pelo Excel) — nada é recalculado aqui;
  • linhas com formato % viram percentual.
Gravado em system_settings 'apresentacao_previsao_json'; o link lê por GET /public/apresentacao/{token}/previsao.
"""
import io
import json
from datetime import date, datetime

CHAVE = "apresentacao_previsao_json"


def _mes(v):
    if isinstance(v, (datetime, date)):
        return f"{v.year:04d}-{v.month:02d}"
    return None


def ler_planilha(conteudo: bytes, nome_arquivo: str = "") -> dict:
    import openpyxl
    from openpyxl.utils import get_column_letter
    wb_f = openpyxl.load_workbook(io.BytesIO(conteudo))                 # estrutura (ocultas, níveis, formatos)
    wb_v = openpyxl.load_workbook(io.BytesIO(conteudo), data_only=True) # valores calculados
    ws, wv = wb_f.worksheets[0], wb_v.worksheets[0]

    def oculta(col):
        letra = get_column_letter(col)
        for d in ws.column_dimensions.values():
            if d.hidden and d.min and d.max and d.min <= col <= d.max:
                return True
        d = ws.column_dimensions.get(letra)
        return bool(d and d.hidden)

    cab = None
    for r in range(1, min(ws.max_row, 40) + 1):
        if any(str(ws.cell(r, c).value or "").strip().upper() == "DESCRIÇÃO" for c in range(1, 6)):
            cab = r
            break
    if cab is None:
        raise ValueError("não achei a linha de cabeçalho (DESCRIÇÃO)")
    col_desc = next(c for c in range(1, 6) if str(ws.cell(cab, c).value or "").strip().upper() == "DESCRIÇÃO")
    cols = [(c, _mes(wv.cell(cab, c).value)) for c in range(col_desc + 1, ws.max_column + 1)]
    cols = [(c, m) for c, m in cols if m and not oculta(c)]
    if not cols:
        raise ValueError("nenhuma coluna de mês visível")

    linhas, atual = [], None
    for r in range(cab + 1, ws.max_row + 1):
        rot = wv.cell(r, col_desc).value
        rot = str(rot).strip() if rot is not None else ""
        nivel = ws.row_dimensions[r].outline_level or 0
        vals = []
        for c, _ in cols:
            v = wv.cell(r, c).value
            vals.append(round(float(v), 6) if isinstance(v, (int, float)) and not isinstance(v, bool) else None)
        tem = any(v is not None for v in vals)
        if not rot and not tem:
            continue
        pct = "%" in str(ws.cell(r, cols[0][0]).number_format or "")
        item = {"label": rot or "(sem descrição na planilha)", "valores": vals, "pct": pct}
        if nivel >= 1 and atual is not None:
            atual.setdefault("subs", []).append(item)
        else:
            if not rot:
                continue
            atual = item
            linhas.append(item)
            if rot.lower().startswith("margem ebitda"):
                break
    # duas linhas "Margem de Contribuição" (R$ e %): a de % ganha o sufixo
    for it in linhas:
        if it["pct"] and not it["label"].endswith("(%)"):
            it["label"] = f'{it["label"]} (%)'
    return {"meses": [m for _, m in cols], "linhas": linhas, "arquivo": nome_arquivo,
            "importado_em": datetime.now().strftime("%Y-%m-%d %H:%M")}


if __name__ == "__main__":      # uso: python -m app.services.previsao_apresentacao arquivo.xlsx  → imprime o JSON
    import sys
    with open(sys.argv[1], "rb") as f:
        print(json.dumps(ler_planilha(f.read(), sys.argv[1].rsplit("/", 1)[-1]), ensure_ascii=False))
