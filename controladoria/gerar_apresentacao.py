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
    if (p.indexOf(BASE + '/') === 0) return real(u, o);        // rotas do próprio link (ex.: /previsao)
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

# ── aba nova "Previsão" (só na apresentação; pedido do Diego, 01/12/2026) — logo abaixo de DFC Gerencial ──
ANCORA_NAV = '<div class="nav-item" data-page="dfc" title="DFC Gerencial">'
k = out.find(ANCORA_NAV); assert k != -1, "item DFC Gerencial do menu mudou no index.html"
k = out.find("</div>", k) + len("</div>")
NAV_PREV = """
    <div class="nav-item" data-page="previsao" title="Previsão">
      <svg fill="none" stroke="currentColor" viewBox="0 0 24 24" stroke-width="2"><path stroke-linecap="round" stroke-linejoin="round" d="M3 3v18h18M7 15l4-4 3 3 6-6M20 8v-3h-3"/></svg>
      <span class="nav-label">Previsão</span>
    </div>"""
out = out[:k] + NAV_PREV + out[k:]
ANCORA_SEC = '<section class="page" data-page="settings">'
assert out.count(ANCORA_SEC) == 1, "seção Configurações mudou no index.html"
SEC_PREV = """<section class="page" data-page="previsao">
      <div class="page-head">
        <div>
          <h2 class="page-title">Previsão</h2>
          <p class="page-sub" id="prevSub">Projeção mensal do fluxo de caixa</p>
        </div>
      </div>
      <div class="chart-card" style="margin-bottom:14px">
        <div class="chart-head">
          <div>
            <div class="chart-title">PREVISÃO — FLUXO DE CAIXA PROJETADO</div>
            <div style="font-size:11.5px;color:var(--text-2);margin-top:4px">Clique na seta ▶ para abrir o detalhe de cada grupo.</div>
          </div>
        </div>
        <div style="overflow-x:auto">
          <table class="dfc-tbl" id="prevTbl"><thead id="prevThead"></thead><tbody id="prevTbody"><tr><td class="cat">Carregando…</td></tr></tbody></table>
        </div>
      </div>
      <!-- Indicadores em card separado, como os Indicadores de Caixa do DFC Gerencial -->
      <div class="chart-card" style="margin-top:16px;display:none" id="prevIndCard">
        <div class="chart-head">
          <div>
            <div class="chart-title">INDICADORES — PREVISÃO</div>
            <div class="chart-sub">Margem de contribuição e EBITDA projetados, mês a mês</div>
          </div>
        </div>
        <div style="overflow-x:auto;margin-top:4px">
          <table class="dfc-tbl" id="prevIndTbl"><thead id="prevIndThead"></thead><tbody id="prevIndTbody"></tbody></table>
        </div>
      </div>
    </section>
    """
out = out.replace(ANCORA_SEC, SEC_PREV + ANCORA_SEC, 1)
# a Controladoria só mostra abas da lista ALL_PAGES (controle de acesso): a Previsão entra na lista e no título da página
A_PAGES = "  { key: 'dfc',       label: 'DFC Gerencial'        },\n];"
assert out.count(A_PAGES) == 1, "lista ALL_PAGES mudou no index.html"
out = out.replace(A_PAGES, "  { key: 'dfc',       label: 'DFC Gerencial'        },\n  { key: 'previsao',  label: 'Previsão'             },\n];", 1)
A_NAMES = "dfc: 'DFC Gerencial',\n  settings: 'Configurações'"
assert out.count(A_NAMES) == 1, "pageNames mudou no index.html"
out = out.replace(A_NAMES, "dfc: 'DFC Gerencial', previsao: 'Previsão',\n  settings: 'Configurações'", 1)
JS_PREV = r"""<script>
/* Previsão (só na apresentação) — dados de GET <link>/previsao */
(function () {
  var BASE = location.pathname.replace(/\/+$/, '');
  var MES = ['JAN','FEV','MAR','ABR','MAI','JUN','JUL','AGO','SET','OUT','NOV','DEZ'];
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]; }); }
  function num(v, pct) {
    if (v === null || v === undefined) return '<td class="num"></td>';
    if (pct) return '<td class="num' + (v < 0 ? ' neg' : '') + '">' + (v * 100).toLocaleString('pt-BR', {minimumFractionDigits: 2, maximumFractionDigits: 2}) + '%</td>';
    var r = Math.round(v);
    return '<td class="num' + (r < 0 ? ' neg' : '') + '">' + r.toLocaleString('pt-BR') + '</td>';
  }
  function classe(lbl) {
    var l = lbl.toLowerCase();
    if (l.indexOf('receita') >= 0) return 'receita';
    if (l.indexOf('resultado') === 0) return 'resultado';
    if (l.indexOf('saldo') === 0) return 'saldo';
    if (l.indexOf('custo total') === 0) return 'dfc-total';
    return '';
  }
  function render(d) {
    var n = d.meses.length;
    var th = '<tr><th class="cat">DESCRIÇÃO</th>' + d.meses.map(function (m) { var p = m.split('-'); return '<th class="num">' + MES[+p[1] - 1] + '/' + p[0].slice(2) + '</th>'; }).join('') + '</tr>';
    document.getElementById('prevThead').innerHTML = th;
    var html = '', ind = '', indic = false;
    d.linhas.forEach(function (l, i) {
      var lw = l.label.toLowerCase();
      if (!indic && (lw.indexOf('margem') === 0 || lw.indexOf('ebitda') === 0)) indic = true;
      if (indic) {                                   // indicadores vão para o card de baixo
        ind += '<tr><td class="cat">' + esc(l.label) + '</td>' + l.valores.map(function (v) { return num(v, l.pct); }).join('') + '</tr>';
        return;
      }
      var subs = l.subs || [], g = 'prev-grp-' + i;
      var btn = subs.length ? '<button class="dfc-expand-btn" onclick="toggleDFCGroup(this,\'' + g + '\')" title="Expandir">▶</button>' : '';
      html += '<tr class="' + classe(l.label) + '"><td class="cat">' + btn + esc(l.label) + '</td>' + l.valores.map(function (v) { return num(v, l.pct); }).join('') + '</tr>';
      subs.forEach(function (s, j) {
        html += '<tr class="dfc-sub' + (j === subs.length - 1 ? ' dfc-sub-last' : '') + '" data-grp="' + g + '" style="display:none"><td class="cat">' + esc(s.label) + '</td>' + s.valores.map(function (v) { return num(v, s.pct); }).join('') + '</tr>';
      });
    });
    document.getElementById('prevTbody').innerHTML = html;
    if (ind) {
      document.getElementById('prevIndThead').innerHTML = th.replace('DESCRIÇÃO', 'INDICADOR');
      document.getElementById('prevIndTbody').innerHTML = ind;
      document.getElementById('prevIndCard').style.display = '';
    }
    var a = d.meses[0].split('-'), b = d.meses[n - 1].split('-');
    document.getElementById('prevSub').textContent = 'Projeção mensal do fluxo de caixa · ' + MES[+a[1]-1].toLowerCase() + '/' + a[0].slice(2) + ' a ' + MES[+b[1]-1].toLowerCase() + '/' + b[0].slice(2);
  }
  fetch(BASE + '/previsao', { cache: 'no-store' }).then(function (r) { if (!r.ok) throw 0; return r.json(); }).then(render).catch(function () {
    document.getElementById('prevTbody').innerHTML = '<tr><td class="cat">Previsão ainda não disponível.</td></tr>';
  });
})();
</script>
"""
j = out.rfind("</body>"); assert j != -1
out = out[:j] + JS_PREV + out[j:]

os.makedirs(os.path.dirname(DST), exist_ok=True)
open(DST, "w", encoding="utf-8").write(out)
print(f"gerado: {os.path.relpath(DST)} ({len(out):,} bytes)")
