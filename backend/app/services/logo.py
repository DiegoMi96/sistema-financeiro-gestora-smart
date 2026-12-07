"""Logo da empresa (Configurações → Empresa) — normalizado na hora de salvar.

Por que existe (07/12/2026): todos os lugares que mostram o logo (menu do Faturamento, Comissionamento,
cadastro público, Controladoria, Guardião, Estoque e o PDF da fatura) usam um recorte fixo calibrado
para a margem vazia do logo original (arquivo 761×416, desenho na caixa x 59–718, y 142–302).
Um logo novo com outra margem sairia cortado ou deslocado. Solução: ao salvar, o desenho do arquivo
enviado (sem a margem transparente/branca) é encaixado (contain, centralizado) exatamente nessa caixa,
numa tela transparente com a mesma proporção (em 2× para ficar nítido no PDF). Resultado: qualquer logo
novo aparece do mesmo tamanho e no mesmo lugar em todo o sistema, sem mexer em nenhuma tela.
"""
import base64
import io

# geometria do logo original (proporção da tela e caixa do desenho), em 2×
_ESCALA = 2
_TELA = (761 * _ESCALA, 416 * _ESCALA)
_CAIXA = (59 * _ESCALA, 142 * _ESCALA, 718 * _ESCALA, 302 * _ESCALA)


def _desenho(im):
    """Recorta a imagem RGBA no desenho (ignora fundo transparente e branco)."""
    from PIL import Image
    w, h = im.size
    px = im.load()
    mask = Image.new("L", (w, h), 0)
    mp = mask.load()
    for y in range(h):
        for x in range(w):
            r, g, b, a = px[x, y]
            if a > 16 and not (r > 245 and g > 245 and b > 245):
                mp[x, y] = 255
    box = mask.getbbox()
    return im.crop(box) if box else im


def normalizar_png(dados: bytes) -> bytes:
    from PIL import Image
    im = Image.open(io.BytesIO(dados)).convert("RGBA")
    if max(im.size) > 1600:                       # acelera a varredura sem perder nitidez útil
        im.thumbnail((1600, 1600), Image.LANCZOS)
    d = _desenho(im)
    cw, ch = _CAIXA[2] - _CAIXA[0], _CAIXA[3] - _CAIXA[1]
    esc = min(cw / d.width, ch / d.height)
    nw, nh = max(1, round(d.width * esc)), max(1, round(d.height * esc))
    d = d.resize((nw, nh), Image.LANCZOS)
    tela = Image.new("RGBA", _TELA, (0, 0, 0, 0))
    tela.paste(d, (_CAIXA[0] + (cw - nw) // 2, _CAIXA[1] + (ch - nh) // 2), d)
    out = io.BytesIO()
    tela.save(out, "PNG", optimize=True)
    return out.getvalue()


def normalizar_logo(data_url: str) -> str:
    """data:image/...;base64,... → data:image/png;base64,... normalizado. Vazio/inválido → devolve como veio."""
    if not data_url or not data_url.startswith("data:image") or "," not in data_url:
        return data_url
    try:
        bruto = base64.b64decode(data_url.split(",", 1)[1])
        return "data:image/png;base64," + base64.b64encode(normalizar_png(bruto)).decode()
    except Exception:
        return data_url
