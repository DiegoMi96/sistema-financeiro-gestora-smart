"""Link público de APRESENTAÇÃO da Controladoria (pedido do Diego, 01/12/2026).

Para mostrar a Controladoria a um investidor/comprador SEM dar acesso ao sistema de gestão:
  GET /public/apresentacao/{token}            → a página (cópia fiel do controladoria/index.html,
                                                gerada por controladoria/gerar_apresentacao.py)
  GET /public/apresentacao/{token}/sync?tab=  → CSV da aba da planilha (mesma leitura do /sheets/sync)
Pelo nginx: https://sistema.gestorasmart.com.br/api/public/apresentacao/<token>

Proteções:
  • o link só funciona com o token guardado em system_settings 'apresentacao_controladoria_token'
    (comparação em tempo constante; vazio/apagado = link desligado → 404 em tudo);
  • só as abas que a Controladoria lê ("2026", "Saidas_2026", "Operadoras_2026", "Previsao_2026"
    e os mesmos de outros anos) — nenhuma outra aba da planilha;
  • só leitura; nada do sistema (usuários, faturamento, cobrança…) passa por aqui;
  • cache de 5 min por aba (muita gente abrindo o link não estoura a cota do Google).
"""
import os
import re
import secrets
import threading
import time

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import HTMLResponse, PlainTextResponse
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.database import get_db

router = APIRouter(prefix="/public/apresentacao", tags=["Apresentação (público)"])

_CHAVE = "apresentacao_controladoria_token"
_ABA_OK = re.compile(r"^(?:\d{4}|Saidas_\d{4}|Operadoras_\d{4}|Previsao_\d{4})$")
_HTML = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "static", "apresentacao_controladoria.html")
_CACHE: dict = {}
_LOCK = threading.Lock()
_TTL = 300
_HDR = {"Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow", "Referrer-Policy": "no-referrer",
        "X-Content-Type-Options": "nosniff"}


def _checa(db: Session, token: str) -> None:
    valido = db.execute(text("SELECT value FROM system_settings WHERE key = :k"), {"k": _CHAVE}).scalar() or ""
    if len(valido) < 20 or not secrets.compare_digest(valido.encode(), (token or "").encode()):
        raise HTTPException(404, "Não encontrado")


@router.get("/{token}", response_class=HTMLResponse)
def pagina(token: str, db: Session = Depends(get_db)):
    _checa(db, token)
    try:
        with open(_HTML, encoding="utf-8") as f:
            html = f.read()
    except OSError:
        raise HTTPException(503, "Apresentação indisponível")
    return HTMLResponse(html, headers=_HDR)


@router.get("/{token}/sync")
def aba(token: str, tab: str, db: Session = Depends(get_db)):
    _checa(db, token)
    if not _ABA_OK.match(tab or ""):
        raise HTTPException(404, "Aba não disponível na apresentação")
    agora = time.time()
    with _LOCK:
        c = _CACHE.get(tab)
        if c and agora - c[0] < _TTL:
            return PlainTextResponse(c[1], media_type="text/csv; charset=utf-8", headers=_HDR)
    from app.routers.sheets import _get_sheets_config
    from app.services.google_sheets import read_tab_csv
    sid, sa = _get_sheets_config(db)
    if not sid or not sa:
        raise HTTPException(503, "Planilha não configurada")
    try:
        csv = read_tab_csv(sid, sa, tab)
    except Exception:
        raise HTTPException(404, "Aba não encontrada")     # ex.: Previsao_2025 que não existe — a página trata
    with _LOCK:
        _CACHE[tab] = (agora, csv)
    return PlainTextResponse(csv, media_type="text/csv; charset=utf-8", headers=_HDR)


@router.get("/{token}/previsao")
def previsao(token: str, db: Session = Depends(get_db)):
    """Previsão carregada da planilha do Diego (services/previsao_apresentacao.py) — só leitura."""
    _checa(db, token)
    from fastapi.responses import Response
    from app.services.previsao_apresentacao import CHAVE
    js = db.execute(text("SELECT value FROM system_settings WHERE key = :k"), {"k": CHAVE}).scalar()
    if not js:
        raise HTTPException(404, "Previsão ainda não carregada")
    return Response(js, media_type="application/json", headers=_HDR)
