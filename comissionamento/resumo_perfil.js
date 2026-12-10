/*
 * Aba "Resumo" dos perfis Diretor Comercial, Gestor de Operações e Diretor Administrativo
 * (layout aprovado pelo Diego em 09/12/2026 — prévias em prototipos/*_resumo.html).
 *
 * SÓ LEITURA: não grava nada. Usa as funções de cálculo do próprio perfil
 * (passadas no adaptador) e, para o total da Smart / participação, as funções
 * da Visão Consolidada do index.html pai (mesma origem). Se o pai não estiver
 * disponível, a participação mostra "—".
 *
 * Adaptador (cada perfil monta o seu):
 *   pessoa, sub, bonusCat ('diretorComercial' | 'gestor'), primeiraEtapa(m) -> [titulo, texto]
 *   meses() -> ['AAAA-MM', ...] com lançamento
 *   comp(m) -> [{ k, nome, val }]   (sem a bonificação extra; o Resumo soma)
 *   kpis(m, ant) -> [{ ic, label, val, sub, verde }]
 *   metasSub, metas(m) -> html das linhas <tr>
 *   detCols -> ['Satisfação', ...] (mesma ordem de comp)
 *   exportar() (opcional)
 */
(function () {
  const css = `
#tab-resumo{--rv:#3CB54A;--rvm:#1c4d24;--rb:#E5E7EB;--rm:#6B7280}
.header{align-items:center!important}
.rs-top{display:flex;justify-content:flex-end;align-items:center;gap:10px}
.rs-mes{--rb:#E5E7EB;display:flex;align-items:center;gap:10px;background:#fff;border:1px solid var(--rb);border-radius:10px;padding:7px 12px;cursor:pointer}
.rs-mes small{display:block;font-size:10px;color:#6B7280}
.rs-mes input{border:none;background:transparent;padding:0;font-size:13px;font-weight:600;width:auto;outline:none}
.rs-exp{--rb:#E5E7EB;--rvm:#1c4d24;display:flex;align-items:center;gap:6px;border:1px solid var(--rb);background:#fff;border-radius:10px;padding:10px 14px;font-size:12.5px;font-weight:600;color:var(--rvm);cursor:pointer;font-family:'Inter',sans-serif}
.rs-exp:hover{background:#F3F4F6}
#tab-resumo .rs-card{background:#fff;border:1px solid var(--rb);border-radius:14px}
#tab-resumo .rs-kpis{display:grid;grid-template-columns:minmax(0,1.3fr) repeat(4,minmax(0,1fr));gap:12px;margin-bottom:14px}
#tab-resumo .rs-kpi{padding:16px;display:flex;gap:12px;align-items:center;min-width:0}
#tab-resumo .rs-ic{width:40px;height:40px;border-radius:10px;background:#EAF5EC;color:var(--rvm);display:grid;place-items:center;flex-shrink:0}
#tab-resumo .rs-kl{font-size:12px;color:var(--rm);line-height:1.3}
#tab-resumo .rs-kv{font-size:clamp(17px,1.6vw,22px);font-weight:700;margin-top:1px;white-space:nowrap;color:#111827;line-height:1.25}
#tab-resumo .rs-kv.g{color:var(--rvm)}
#tab-resumo .rs-ks{font-size:11px;color:var(--rm);margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#tab-resumo .rs-kpi>div:last-child{min-width:0}
#tab-resumo .up{color:#1c7a2c;font-weight:600}#tab-resumo .dn{color:#b83232;font-weight:600}
#tab-resumo .rs-g2{display:grid;grid-template-columns:1.45fr 1fr;gap:14px;margin-bottom:14px}
#tab-resumo .rs-box{padding:18px 20px;margin-bottom:14px}
#tab-resumo .rs-g2 .rs-box{margin-bottom:0}
#tab-resumo .rs-box h3{font-size:15px;font-weight:700;color:#111827}
#tab-resumo .rs-box .s{font-size:12px;color:var(--rm);margin:2px 0 12px}
#tab-resumo svg text{font-family:'Inter',sans-serif}
#tab-resumo .rs-evo text{font-size:10px;fill:#6B7280}
#tab-resumo .rs-evo text.tip{fill:#fff;font-size:11px}
/* Composição: ocupa a altura toda do card (mesma da Evolução) — rosca maior e centralizada */
#tab-resumo .rs-g2 .rs-box{display:flex;flex-direction:column}
#tab-resumo .rs-donut{display:flex;align-items:center;gap:26px;flex:1}
#tab-resumo .rs-donut svg{width:150px;height:150px}
#tab-resumo .rs-leg{flex:1}
#tab-resumo .rs-leg div{display:grid;grid-template-columns:12px 1fr auto 46px;gap:8px;align-items:center;font-size:12px;padding:6px 0}
#tab-resumo .rs-leg b{width:10px;height:10px;border-radius:3px;display:block}
#tab-resumo .rs-leg .v{text-align:right;font-weight:600}#tab-resumo .rs-leg .p{text-align:right;color:var(--rm)}
#tab-resumo .rs-leg .z{color:#C4C9C6}
#tab-resumo table{width:100%;border-collapse:collapse}
#tab-resumo th{font-size:10px;font-weight:600;text-transform:uppercase;letter-spacing:.04em;color:#6B7280;background:#F9FAFB;padding:9px 8px;text-align:right;border-bottom:1px solid var(--rb);white-space:nowrap}
#tab-resumo th.l,#tab-resumo td.l{text-align:left}
#tab-resumo td{font-size:12px;padding:9px 8px;text-align:right;border-bottom:1px solid #F1F3F2;white-space:nowrap}
#tab-resumo td.n{font-weight:600}
#tab-resumo .vz{color:#C4C9C6}
#tab-resumo .pill{display:inline-block;font-size:11px;font-weight:600;border-radius:6px;padding:2px 8px}
#tab-resumo .pill.ok{background:#EAF5EC;color:#1c4d24}#tab-resumo .pill.no{background:#F3F4F6;color:#6B7280}
#tab-resumo .bar{height:6px;background:#F1F3F2;border-radius:4px;overflow:hidden;width:90px;display:inline-block;vertical-align:middle;margin-right:6px}
#tab-resumo .bar i{display:block;height:100%;background:var(--rv);border-radius:4px}
#tab-resumo .steps{display:flex;align-items:flex-start;justify-content:space-between;position:relative;padding:8px 10px 0}
#tab-resumo .steps:before{content:'';position:absolute;left:12%;right:12%;top:22px;height:2px;background:#E5E7EB}
#tab-resumo .st{position:relative;z-index:1;text-align:center;flex:1}
#tab-resumo .st .c{width:28px;height:28px;border-radius:50%;margin:0 auto 8px;display:grid;place-items:center;background:#fff;border:2px solid #D1D5DB;color:#fff;font-size:14px;font-weight:700}
#tab-resumo .st.ok .c{background:#3CB54A;border-color:#3CB54A}
#tab-resumo .st.cur .c{border-color:#3CB54A;box-shadow:0 0 0 4px rgba(60,181,74,.15)}
#tab-resumo .st.cur .c:after{content:'';width:10px;height:10px;border-radius:50%;background:#3CB54A}
#tab-resumo .st b{display:block;font-size:12px;color:#111827}#tab-resumo .st span{font-size:11px;color:var(--rm)}
#tab-resumo .st.ok b{color:#1c7a2c}
/* Metas e faixas: colunas fixas, tudo centralizado menos o indicador */
#tab-resumo table.rs-metas{table-layout:fixed}
#tab-resumo table.rs-metas th,#tab-resumo table.rs-metas td{text-align:center;padding:14px 10px;vertical-align:middle}
#tab-resumo table.rs-metas th:first-child,#tab-resumo table.rs-metas td:first-child{text-align:left;padding-left:14px}
#tab-resumo table.rs-metas th{padding:10px}
#tab-resumo table.rs-metas td{font-size:12.5px;white-space:normal}
#tab-resumo table.rs-metas td:first-child{font-weight:600;color:#111827}
#tab-resumo table.rs-metas td:nth-child(4){font-weight:700;color:var(--rvm)}
#tab-resumo table.rs-metas tbody tr:last-child td{border-bottom:none}
#tab-resumo table.rs-metas tbody tr:hover td{background:#FAFBFA}
#tab-resumo table.rs-metas .pill{padding:4px 10px;border-radius:999px}
#tab-resumo table.rs-metas .bar{display:block;width:120px;height:6px;margin:0 auto 6px}
#tab-resumo table.rs-metas td:nth-child(5){font-size:12px;color:#374151}
/* Lançamento do mês: painel recolhível, só campos */
#tab-resumo .rs-lanc{margin-bottom:14px;overflow:hidden}
#tab-resumo .rs-lanc-tg{all:unset;box-sizing:border-box;width:100%;display:flex;align-items:center;gap:12px;padding:16px 20px;cursor:pointer}
#tab-resumo .rs-lanc-tg:hover{background:#FAFBFA}
#tab-resumo .rs-lanc-tg h3{font-size:15px;font-weight:700;color:#111827;font-family:'Inter',sans-serif}
#tab-resumo .rs-lanc-tg .s{font-size:12px;color:var(--rm);margin:2px 0 0;font-family:'Inter',sans-serif}
#tab-resumo .rs-lanc-tg .tx{flex:1;min-width:0}
#tab-resumo .rs-chev{width:30px;height:30px;border-radius:8px;border:1px solid var(--rb);display:grid;place-items:center;color:#374151;transition:transform .2s}
#tab-resumo .rs-lanc.aberto .rs-chev{transform:rotate(180deg)}
#tab-resumo .rs-lanc-body{display:none;padding:4px 20px 20px;border-top:1px solid #F1F3F2}
#tab-resumo .rs-lanc.aberto .rs-lanc-body{display:block}
#tab-resumo .rs-lanc-nota{font-size:12px;color:#374151;background:#F6FAF6;border:1px solid #E3EFE4;border-radius:10px;padding:9px 12px;margin-top:14px}
#tab-resumo .rs-lanc-nota.trava{background:#FEF3C7;border-color:#FDE68A;color:#92400E}
#tab-resumo .rs-fields{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:14px;margin-top:16px}
#tab-resumo .rs-f{display:block;min-width:0}
#tab-resumo .rs-fl{display:block;font-size:12px;font-weight:600;color:#374151;margin-bottom:6px}
#tab-resumo .rs-in{display:flex;align-items:center;border:1px solid #D1D5DB;border-radius:10px;background:#fff;height:42px;padding:0 12px;gap:6px;transition:border-color .15s,box-shadow .15s}
#tab-resumo .rs-in:focus-within{border-color:var(--rv);box-shadow:0 0 0 3px rgba(60,181,74,.15)}
#tab-resumo .rs-in input{all:unset;flex:1;min-width:0;font-size:14px;font-weight:600;color:#111827;font-family:'Inter',sans-serif}
#tab-resumo .rs-in em{font-style:normal;font-size:12px;color:var(--rm)}
#tab-resumo .rs-f small{display:block;font-size:11px;color:#9CA3AF;margin-top:5px}
#tab-resumo .rs-chk{display:flex;align-items:center;gap:10px;height:42px;border:1px solid #D1D5DB;border-radius:10px;padding:0 12px;cursor:pointer;font-size:13px;font-weight:600;color:#111827}
#tab-resumo .rs-chk input{width:16px;height:16px;accent-color:#3CB54A;margin:0}
#tab-resumo .rs-f.off{opacity:.55;pointer-events:none}
#tab-resumo .rs-acts{display:flex;justify-content:flex-end;gap:10px;margin-top:18px}
#tab-resumo .rs-bt{border:1px solid transparent;border-radius:10px;padding:10px 18px;font-size:13px;font-weight:600;cursor:pointer;font-family:'Inter',sans-serif}
#tab-resumo .rs-bt.pri{background:var(--rvm);color:#fff}#tab-resumo .rs-bt.pri:hover{background:#163d1c}
#tab-resumo .rs-bt.del{background:#fff;color:#b83232;border-color:#F3C9C9}#tab-resumo .rs-bt.del:hover{background:#FEF2F2}
#tab-resumo .rs-bt:disabled{opacity:.45;cursor:not-allowed}
.rs-pend{display:inline-block;font-size:11px;font-weight:600;border-radius:6px;padding:2px 8px;background:#FEF3C7;color:#92400E}
@media (max-width:1000px){#tab-resumo .rs-fields{grid-template-columns:1fr 1fr}#tab-resumo .rs-kpis{grid-template-columns:1fr 1fr}#tab-resumo .rs-g2{grid-template-columns:1fr}}
`;
  const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);

  const MES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  const br = x => (Number(x) || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const rs = x => 'R$ ' + br(x);
  const p1 = x => (Number(x) || 0).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const lbl = m => MES[+m.slice(5) - 1] + '/' + m.slice(2, 4);
  const ant = m => { const [y, mm] = m.split('-').map(Number); return mm === 1 ? `${y - 1}-12` : `${y}-${String(mm - 1).padStart(2, '0')}`; };
  const IC = {
    pen: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
    din: '<ellipse cx="12" cy="6" rx="8" ry="3"/><path d="M4 6v6c0 1.7 3.6 3 8 3s8-1.3 8-3V6"/><path d="M4 12v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6"/>',
    bar: '<path d="M5 20V12M12 20V5M19 20v-9"/>', up: '<path d="M3 17l6-6 4 4 8-8"/><path d="M15 7h6v6"/>',
    box: '<path d="M12 3l9 5v8l-9 5-9-5V8z"/><path d="M3 8l9 5 9-5M12 13v8"/>',
    pie: '<path d="M12 3a9 9 0 1 0 9 9h-9z"/><path d="M15 3.5A9 9 0 0 1 20.5 9H15z"/>',
    sat: '<circle cx="12" cy="12" r="9"/><path d="M8 14s1.5 2 4 2 4-2 4-2M9 9h.01M15 9h.01"/>',
    efi: '<path d="M13 2L4 14h7l-1 8 9-12h-7z"/>', aud: '<circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/>',
  };
  const ic = k => `<div class="rs-ic"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${IC[k] || IC.din}</svg></div>`;
  const PALETA = ['#1c4d24', '#3CB54A', '#0d8f63', '#b8863f', '#7ecfab', '#0f2340', '#b45309', '#1d4ed8'];
  const lsGet = (k, d) => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } };

  // texto de variação; melhorBaixo = cair é bom (desperdício)
  function variacao(a, b, suf, melhorBaixo) {
    if (b == null || !b) return '<span>sem mês anterior</span>';
    const p = (a - b) / b * 100, bom = melhorBaixo ? p <= 0 : p >= 0;
    return `<span class="${bom ? 'up' : 'dn'}">${p >= 0 ? '↑' : '↓'} ${p1(Math.abs(p))}%</span> vs. ${suf}`;
  }
  function totalSmart(m) {
    try {
      const f = window.parent && window.parent !== window && window.parent.consTotalPorPerfil;
      if (typeof f !== 'function') return null;
      return Object.values(f(m)).reduce((a, v) => a + (v || 0), 0);
    } catch { return null; }
  }

  let A = null;
  function compCom(m) {
    const bonus = Number((lsGet('cons_bonus_extra', {})[m] || {})[A.bonusCat]) || 0;
    const c = A.comp(m).concat([{ k: 'bonus', nome: 'Bonificação extra', val: bonus }]);
    return { itens: c, total: c.reduce((a, x) => a + (x.val || 0), 0) };
  }

  function render() {
    const el = document.getElementById('tab-resumo'); if (!el || !A) return;
    const inp = document.getElementById('rs_mes');
    const m = inp.value; if (!m) return;
    const c = compCom(m), pa = ant(m), cp = compCom(pa), temAnt = A.meses().includes(pa);
    const tSmart = totalSmart(m);
    const pend = A.naoSalvo ? A.naoSalvo(m) : false;
    const k0 = `<div class="rs-card rs-kpi">${ic('din')}<div style="min-width:0"><div class="rs-kl">Comissão do mês</div><div class="rs-kv g">${rs(c.total)}</div><div class="rs-ks">${pend ? '<span class="rs-pend">prévia · não salvo</span>' : variacao(c.total, temAnt ? cp.total : null, lbl(pa))}</div></div></div>`;
    const pe = document.getElementById('rs_pend'); if (pe) pe.style.display = pend ? '' : 'none';
    syncLanc(m);
    const kp = A.kpis(m, temAnt ? pa : null, { variacao, lbl, rs, p1 }).map(k =>
      `<div class="rs-card rs-kpi">${ic(k.ic)}<div style="min-width:0"><div class="rs-kl">${k.label}</div><div class="rs-kv">${k.val}</div><div class="rs-ks">${k.sub}</div></div></div>`).join('');
    const kPart = `<div class="rs-card rs-kpi">${ic('pie')}<div><div class="rs-kl">Participação no total</div><div class="rs-kv">${tSmart ? p1(c.total / tSmart * 100) + '%' : '—'}</div><div class="rs-ks">${tSmart ? 'de ' + rs(tSmart) + ' do mês' : 'total da Smart indisponível'}</div></div></div>`;
    document.getElementById('rs_kpis').innerHTML = k0 + kp + kPart;

    // composição (rosca)
    const tot = c.total; let ang = -Math.PI / 2, g = '';
    c.itens.forEach((it, i) => {
      it.cor = PALETA[i % PALETA.length];
      if (!it.val || tot <= 0) return;
      const f = it.val / tot, a2 = ang + f * 2 * Math.PI, R = 66, r = 44, cx = 75, cy = 75, lg = f > .5 ? 1 : 0;
      const p = (An, RR) => [cx + RR * Math.cos(An), cy + RR * Math.sin(An)];
      const [x1, y1] = p(ang, R), [x2, y2] = p(a2 - 0.0001, R), [x3, y3] = p(a2 - 0.0001, r), [x4, y4] = p(ang, r);
      g += `<path d="M${x1},${y1}A${R},${R} 0 ${lg} 1 ${x2},${y2}L${x3},${y3}A${r},${r} 0 ${lg} 0 ${x4},${y4}Z" fill="${it.cor}"/>`;
      ang = a2;
    });
    if (tot <= 0) g += `<circle cx="75" cy="75" r="55" fill="none" stroke="#E5E7EB" stroke-width="22"/>`;
    g += `<text x="75" y="73" text-anchor="middle" font-size="14" font-weight="700" fill="#111827">${rs(tot)}</text><text x="75" y="90" text-anchor="middle" font-size="10" fill="#6B7280">${lbl(m)}</text>`;
    document.getElementById('rs_dn').innerHTML = g;
    document.getElementById('rs_comp_sub').textContent = 'Quanto cada regra pagou em ' + lbl(m);
    document.getElementById('rs_leg').innerHTML = c.itens.map(it => `<div class="${it.val ? '' : 'z'}"><b style="background:${it.val ? it.cor : '#E5E7EB'}"></b><span>${it.nome}</span><span class="v">${it.val ? rs(it.val) : '—'}</span><span class="p">${it.val && tot > 0 ? p1(it.val / tot * 100) + '%' : ''}</span></div>`).join('');

    document.getElementById('rs_metas').innerHTML = A.metas(m, { rs, br, p1 });


    const ap = lsGet('aprovacoes_mes', {})[m];
    const aprov = !!(ap && ap.aprovado), aprovEm = aprov ? String(ap.aprovadoEm || '').split(',')[0] : '';
    const bonus = c.itens[c.itens.length - 1].val;
    const p0 = A.primeiraEtapa(m);
    const etapas = [
      [p0[0], p0[1], p0[2]],
      ['Cálculo', A.meses().includes(m) ? 'Concluído' : 'Sem lançamento', A.meses().includes(m)],
      ['Bonificação extra', bonus ? 'Lançada' : (aprov ? 'Sem bonificação' : 'Pendente'), !!bonus || aprov],
      ['Aprovação do mês', aprov ? 'Aprovado em ' + aprovEm : 'Pendente', aprov],
    ];
    const cur = etapas.findIndex(e => !e[2]);
    document.getElementById('rs_steps').innerHTML = etapas.map((e, i) => `<div class="st ${e[2] ? 'ok' : (i === cur ? 'cur' : '')}"><div class="c">${e[2] ? '✓' : ''}</div><b>${e[0]}</b><span>${e[1]}</span></div>`).join('');
    document.getElementById('rs_st_sub').textContent = aprov ? 'Mês fechado — valores travados' : 'Mês em processamento';

    evo(m);
  }

  function evo(sel) {
    let ms = A.meses().slice();
    if (!ms.includes(sel)) ms.push(sel);
    ms = ms.filter(x => x <= sel).sort().slice(-12);
    // Altura fixa (190px) e largura = a do card, em pixels reais: o gráfico não cresce
    // com a tela (antes a proporção 560×200 deixava ~320px de altura em monitor largo).
    const svgEl = document.getElementById('rs_evo'), W = Math.max(360, Math.round(svgEl.clientWidth || 560)), H = 190, pl = 64, pr = 20, pt = 30, pb = 26;
    svgEl.setAttribute('viewBox', `0 0 ${W} ${H}`);
    const tots = ms.map(m => compCom(m).total);
    const maxV = Math.max(...tots, 1);
    const passo = Math.pow(10, Math.floor(Math.log10(maxV)));
    const vmax = Math.ceil(maxV * 1.2 / passo) * passo;
    const n = ms.length, x = i => n === 1 ? (pl + W - pr) / 2 : pl + 40 + i * (W - pl - pr - 80) / (n - 1), y = v => pt + (1 - v / vmax) * (H - pt - pb);
    let g = '';
    for (let k = 0; k <= 4; k++) { const v = vmax * k / 4; g += `<line x1="${pl}" x2="${W - pr}" y1="${y(v)}" y2="${y(v)}" stroke="#EEF0EF"/><text x="${pl - 6}" y="${y(v) + 3}" text-anchor="end">${rs(v).replace(',00', '')}</text>`; }
    ms.forEach((m, i) => { g += `<text x="${x(i)}" y="${H - 8}" text-anchor="middle">${lbl(m)}</text>`; });
    const pts = ms.map((m, i) => [x(i), y(tots[i]), m, tots[i]]);
    if (pts.length > 1) {
      const lin = pts.map(p => p[0] + ',' + p[1]).join(' L');
      g += `<path d="M${pts[0][0]},${y(0)} L${lin} L${pts[pts.length - 1][0]},${y(0)}Z" fill="#3CB54A" opacity=".12"/><path d="M${lin}" fill="none" stroke="#1c4d24" stroke-width="2.5" stroke-linejoin="round"/>`;
    }
    pts.forEach(p => {
      const on = p[2] === sel;
      g += `<circle cx="${p[0]}" cy="${p[1]}" r="${on ? 6 : 4.5}" fill="${on ? '#1c4d24' : '#fff'}" stroke="#1c4d24" stroke-width="2.5"><title>${lbl(p[2])}: ${rs(p[3])}</title></circle>`;
      if (on) { const t = rs(p[3]), w = t.length * 6.6 + 16, xr = Math.min(Math.max(p[0] - w / 2, pl), W - pr - w); g += `<rect x="${xr}" y="${p[1] - 30}" width="${w}" height="20" rx="5" fill="#1c4d24"/><text x="${xr + w / 2}" y="${p[1] - 16}" text-anchor="middle" font-size="11" font-weight="700" class="tip">${t}</text>`; }
    });
    document.getElementById('rs_evo').innerHTML = g;
  }

  const bonusDe = m => Number((lsGet('cons_bonus_extra', {})[m] || {})[A.bonusCat]) || 0;
  function salvarBonus(inp) {
    const m = document.getElementById('rs_mes').value, L = A.lancamento;
    if (L && L.travado(m)) { inp.value = bonusDe(m) ? brFmt(bonusDe(m)) : ''; return; }
    let t = String(inp.value || '').trim();
    if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.');
    const v = Math.max(0, Math.round((parseFloat(t) || 0) * 100) / 100);
    const store = lsGet('cons_bonus_extra', {});
    store[m] = { ...(store[m] || {}), [A.bonusCat]: v };
    if (!v) delete store[m][A.bonusCat];
    if (!Object.keys(store[m]).length) delete store[m];
    try { localStorage.setItem('cons_bonus_extra', JSON.stringify(store)); } catch (e) { if (typeof showToast === 'function') showToast('Não foi possível salvar a bonificação extra', '#b83232'); return; }
    inp.value = v ? brFmt(v) : '';
    if (typeof showToast === 'function') showToast(v ? 'Bonificação extra salva ✓' : 'Bonificação extra removida');
    render();
  }
  function syncLanc(m) {
    const L = A.lancamento, sec = document.getElementById('rs_lanc'); if (!L || !sec) return;
    const bi = document.getElementById('rs_bonus');
    if (bi && bi !== document.activeElement) { const v = bonusDe(m); bi.value = v ? brFmt(v) : ''; }
    sec.querySelectorAll('[data-o]').forEach(inp => {
      if (inp === document.activeElement) return;
      const o = document.getElementById(inp.dataset.o); if (!o) return;
      if (inp.type === 'checkbox') inp.checked = o.checked; else if (inp.value !== o.value) inp.value = o.value;
    });
    const trava = L.travado(m);
    sec.querySelectorAll('.rs-f').forEach(f => f.classList.toggle('off', !!trava));
    document.getElementById('rs_save').disabled = !!trava; document.getElementById('rs_del').disabled = !!trava;
    const nota = trava || (L.nota ? L.nota(m) : ''), n = document.getElementById('rs_lanc_nota');
    n.style.display = nota ? '' : 'none'; n.innerHTML = nota || ''; n.classList.toggle('trava', !!trava);
    document.getElementById('rs_lanc_st').textContent = L.status(m);
  }
  function montar() {
    const el = document.getElementById('tab-resumo');
    el.innerHTML = `
  <div class="rs-top">
    <label class="rs-mes"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#374151" stroke-width="2"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18"/></svg>
      <span><small>Mês do Comissionamento</small><input type="month" id="rs_mes"></span></label>
    ${A.exportar ? '<button type="button" class="rs-exp" id="rs_exp"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 3v12M7 10l5 5 5-5M4 21h16"/></svg>Exportar</button>' : ''}
  </div>
  <section class="rs-kpis" id="rs_kpis"></section>
  <section class="rs-g2">
    <div class="rs-card rs-box"><h3>Evolução da comissão</h3><div class="s">Total do ${A.titulo} por mês · passe o mouse num ponto para ver o valor</div><svg class="rs-evo" id="rs_evo" viewBox="0 0 560 190" style="width:100%;height:190px;display:block"></svg></div>
    <div class="rs-card rs-box"><h3>Composição do mês</h3><div class="s" id="rs_comp_sub"></div><div class="rs-donut"><svg id="rs_dn" viewBox="0 0 150 150" style="flex-shrink:0"></svg><div class="rs-leg" id="rs_leg"></div></div></div>
  </section>
  <section class="rs-card rs-box">
    <h3>Metas e faixas do mês</h3><div class="s">${A.metasSub}</div>
    <table class="rs-metas"><colgroup><col style="width:21%"><col style="width:13%"><col style="width:19%"><col style="width:12%"><col style="width:21%"><col style="width:14%"></colgroup><thead><tr><th>Indicador</th><th>Realizado</th><th>Faixa atingida</th><th>Comissão</th><th>Próxima faixa</th><th>Falta</th></tr></thead><tbody id="rs_metas"></tbody></table>
  </section>
  <section class="rs-card rs-box">
    <h3>Status do fechamento</h3><div class="s" id="rs_st_sub"></div>
    <div class="steps" id="rs_steps"></div>
  </section>`;
    // Filtro do mês + Exportar vão para a linha do título (mesmo lugar da Visão Consolidada)
    // e só aparecem com a aba Resumo aberta (as outras abas têm o próprio seletor de mês).
    const top = el.querySelector('.rs-top'), hdr = document.querySelector('.header');
    if (top && hdr) {
      hdr.appendChild(top);
      const sync = () => { top.style.display = el.classList.contains('active') ? '' : 'none'; };
      document.querySelectorAll('.tab-btn').forEach(b => b.addEventListener('click', () => setTimeout(sync, 0)));
      sync();
    }
    // Lançamento do mês (09/12/2026, pedido do Diego): painel recolhível SÓ com os campos.
    // Os campos novos espelham os da aba antiga (que fica oculta e continua fazendo o
    // cálculo/salvar de sempre): digitou aqui → copia pro campo original → updateCalc().
    const L = A.lancamento;
    if (L) {
      const bt = document.querySelector('.tab-btn[data-tab="calc"]'); if (bt) bt.style.display = 'none';
      const chev = '<span class="rs-chev"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M6 9l6 6 6-6"/></svg></span>';
      const campo = f => f.tipo === 'check'
        ? `<div class="rs-f" data-f="${f.id}"><span class="rs-fl">${f.label}</span><label class="rs-chk"><input type="checkbox" data-o="${f.id}">${f.texto || 'Sim'}</label>${f.hint ? `<small>${f.hint}</small>` : ''}</div>`
        : `<label class="rs-f" data-f="${f.id}"><span class="rs-fl">${f.label}</span><span class="rs-in">${f.pre ? `<em>${f.pre}</em>` : ''}<input type="text" inputmode="decimal" data-o="${f.id}" placeholder="0">${f.suf ? `<em>${f.suf}</em>` : ''}</span>${f.hint ? `<small>${f.hint}</small>` : ''}</label>`;
      const sec = document.createElement('section'); sec.className = 'rs-card rs-lanc'; sec.id = 'rs_lanc';
      sec.innerHTML = `<button type="button" class="rs-lanc-tg">${ic('pen')}<div class="tx"><h3>Lançamento do mês</h3><div class="s" id="rs_lanc_st"></div></div><span class="rs-pend" id="rs_pend" style="display:none">alterações não salvas</span>${chev}</button>
        <div class="rs-lanc-body"><div class="rs-lanc-nota" id="rs_lanc_nota" style="display:none"></div>
        <div class="rs-fields">${L.campos.map(campo).join('')}<label class="rs-f" data-f="bonus"><span class="rs-fl">Bonificação extra</span><span class="rs-in"><em>R$</em><input type="text" inputmode="decimal" id="rs_bonus" placeholder="0,00"></span><small>Opcional · salva ao sair do campo e entra no total e na Visão Consolidada</small></label></div>
        <div class="rs-acts"><button type="button" class="rs-bt del" id="rs_del">Excluir lançamento</button><button type="button" class="rs-bt pri" id="rs_save">Salvar lançamento</button></div></div>`;
      el.appendChild(sec);
      sec.querySelector('.rs-lanc-tg').addEventListener('click', () => sec.classList.toggle('aberto'));
      sec.querySelectorAll('[data-o]').forEach(inp => {
        const o = document.getElementById(inp.dataset.o), f = L.campos.find(x => x.id === inp.dataset.o);
        if (inp.type === 'checkbox') { inp.addEventListener('change', () => { o.checked = inp.checked; updateCalc(); }); return; }
        // disparar: o campo original tem lógica própria no oninput/onblur (ex.: dividendo
        // manual do Diretor Adm.) — repassa os eventos em vez de só chamar updateCalc().
        if (f.disparar) {
          inp.addEventListener('input', () => { o.value = inp.value; o.dispatchEvent(new Event('input')); });
          inp.addEventListener('focus', () => { if (inp.value) inp.value = String(parseNum(inp.value)).replace('.', ','); });
          inp.addEventListener('blur', () => { o.value = inp.value; o.dispatchEvent(new Event('blur')); inp.value = o.value; });
          return;
        }
        inp.addEventListener('input', () => { o.value = inp.value; updateCalc(); });
        if (f.tipo === 'br') {
          inp.addEventListener('focus', () => { if (inp.value) inp.value = String(parseNum(inp.value)).replace('.', ','); });
          inp.addEventListener('blur', () => { inp.value = inp.value ? brFmt(parseNum(inp.value)) : ''; o.value = inp.value; updateCalc(); });
        }
      });
      // Bonificação extra (10/12/2026, pedido do Diego): antes era digitada só na Visão
      // Consolidada; agora fica aqui. Mesma chave (cons_bonus_extra[mês][bonusCat]) — o
      // cálculo da Consolidada não muda. Salva sozinha ao sair do campo.
      const bi = document.getElementById('rs_bonus');
      bi.addEventListener('focus', () => { if (bi.value) bi.value = String(parseNum(bi.value)).replace('.', ','); });
      bi.addEventListener('change', () => salvarBonus(bi));
      bi.addEventListener('blur', () => { const v = bonusDe(document.getElementById('rs_mes').value); bi.value = v ? brFmt(v) : ''; });
      document.getElementById('rs_save').addEventListener('click', () => saveMes());
      document.getElementById('rs_del').addEventListener('click', () => excluirMes());
      if (L.mover) L.mover();
    }
    const meses = A.meses().slice().sort();
    const agora = new Date(), mAtual = `${agora.getFullYear()}-${String(agora.getMonth() + 1).padStart(2, '0')}`;
    document.getElementById('rs_mes').value = meses.includes(mAtual) ? mAtual : (meses[meses.length - 1] || mAtual);
    const trocar = () => {
      if (L) { const mi = document.getElementById('mesInput'); mi.value = document.getElementById('rs_mes').value; L.trocarMes(); }
      render();
      if (L) document.getElementById('rs_lanc').classList.toggle('aberto', !!L.abrir(document.getElementById('rs_mes').value));
    };
    document.getElementById('rs_mes').addEventListener('change', trocar);
    if (L) trocar();
    const ex = document.getElementById('rs_exp'); if (ex) ex.addEventListener('click', () => A.exportar());
  }

  let rsResize; window.addEventListener('resize', () => { clearTimeout(rsResize); rsResize = setTimeout(() => { try { if (A) render(); } catch (e) {} }, 150); });
  window.RESUMO = {
    init(adapter) { A = adapter; try { montar(); render(); } catch (e) { console.error('Resumo:', e); } },
    render() { try { render(); } catch (e) { console.error('Resumo:', e); } },
    util: { rs, br, p1, lbl },
  };
})();
