#!/usr/bin/env python3
"""Gera a VERSÃO DE APRESENTAÇÃO da Controladoria (link para investidor/comprador, sem login).

Pedido do Diego (01/12/2026): "um HTML puro, com o mesmo layout, consumindo da mesma planilha,
sem dar acesso ao sistema". O index.html da Controladoria NÃO é alterado: este script lê o
arquivo e grava uma CÓPIA em backend/app/static/apresentacao_controladoria.html com:
  • um shim no início do <head> que
      - isola o localStorage/sessionStorage da página (memória) — a página nunca lê nem grava o
        login real de quem abrir o link no mesmo navegador;
      - troca as chamadas /api/* da Controladoria: /api/sync?tab=X → rota pública do link
        (só abas da Controladoria, só leitura); /api/auth/me → visitante só-leitura;
        usuários/configuração/planilha → bloqueados; /api/settings/public (logo) → normal;
  • CSS que esconde só o que é administrativo: aba Configurações e o menu do usuário
    (Gerenciar acessos / Sair).
O resto — layout, gráficos, cálculos, abas — é exatamente o mesmo código.

Sempre que o controladoria/index.html mudar, rodar de novo:
    python3 controladoria/gerar_apresentacao.py
e publicar o backend (o arquivo é servido por app/routers/apresentacao.py).
"""
import os

AQUI = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(AQUI, "index.html")
DST = os.path.join(AQUI, "..", "backend", "app", "static", "apresentacao_controladoria.html")

SHIM = r"""<script>
/* ── VERSÃO DE APRESENTAÇÃO (gerada por controladoria/gerar_apresentacao.py — não editar à mão) ── */
(function () {
  var BASE = location.pathname.replace(/\/+$/, '');           // /api/public/apresentacao/<token>
  function memStorage(seed) {
    var m = Object.assign({}, seed || {});
    return {
      getItem: function (k) { return Object.prototype.hasOwnProperty.call(m, k) ? m[k] : null; },
      setItem: function (k, v) { m[k] = String(v); },
      removeItem: function (k) { delete m[k]; },
      clear: function () { m = {}; },
      key: function (i) { return Object.keys(m)[i] || null; },
      get length() { return Object.keys(m).length; }
    };
  }
  try { Object.defineProperty(window, 'localStorage', { value: memStorage({ token: 'apresentacao' }), configurable: true }); } catch (e) {}
  try { Object.defineProperty(window, 'sessionStorage', { value: memStorage(), configurable: true }); } catch (e) {}
  var J = function (obj, st) { return Promise.resolve(new Response(JSON.stringify(obj), { status: st || 200, headers: { 'Content-Type': 'application/json' } })); };
  var real = window.fetch.bind(window);
  window.fetch = function (u, o) {
    var url = String(u && u.url ? u.url : u);
    var p = url.replace(/^https?:\/\/[^/]+/, '');
    if (p.indexOf('/api/sync') === 0) {
      var q = p.indexOf('?') >= 0 ? p.slice(p.indexOf('?')) : '';
      return real(BASE + '/sync' + q, { cache: 'no-store' });
    }
    if (p.indexOf('/api/auth/me') === 0) {
      return J({ name: 'Apresentação', email: '', permissions: {
        can_view_controladoria: true, can_view_ctrl_indicadores: true, can_view_ctrl_dre: true, can_view_ctrl_sales: true,
        can_view_ctrl_ops: true, can_view_ctrl_logistics: true, can_view_ctrl_rh: true, can_view_ctrl_fluxo_caixa: true } });
    }
    if (p.indexOf('/api/auth/users') === 0) return J([]);
    if (p.indexOf('/api/cache/clear') === 0) return J({ ok: true });
    if (p.indexOf('/api/settings/public') === 0) return real(u, o);
    if (p.indexOf('/api/') === 0) return J({ detail: 'indisponível na apresentação' }, 403);
    return real(u, o);
  };
})();
</script>
<meta name="robots" content="noindex, nofollow">
<style>
  /* só o administrativo sai; o resto é a Controladoria como está */
  .nav-item[data-page="settings"], section.page[data-page="settings"], .logout-wrap, #profileMenu, button[onclick="trocarModulo()"] { display: none !important; }
</style>
"""

src = open(SRC, encoding="utf-8").read()
i = src.find("<head>")
assert i != -1, "index.html sem <head>"
out = src[: i + len("<head>")] + "\n" + SHIM + src[i + len("<head>"):]
# o título "Sistema" do menu só agrupa Configurações, que não existe na apresentação (pedido do Diego, 01/12/2026)
assert out.count('<div class="nav-section">Sistema</div>') == 1, "título 'Sistema' do menu mudou no index.html"
out = out.replace('<div class="nav-section">Sistema</div>', '', 1)
os.makedirs(os.path.dirname(DST), exist_ok=True)
open(DST, "w", encoding="utf-8").write(out)
print(f"gerado: {os.path.relpath(DST)} ({len(out):,} bytes)")
