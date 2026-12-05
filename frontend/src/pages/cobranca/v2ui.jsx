import { useState } from 'react'

// Peças do layout v2 da Cobrança (filtros numa linha, tabela ordenável, paginação) — usadas nas abas neutras.
export const Ico = ({ d }) => <svg className="i" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24">{d}</svg>
export const ICO = {
  busca: <><circle cx="11" cy="11" r="7" /><path d="M21 21l-4.3-4.3" /></>,
  sit: <><circle cx="12" cy="12" r="9" /><path d="M8 12l3 3 5-6" /></>,
  cal: <><rect x="4" y="5" width="16" height="15" rx="2" /><path d="M4 10h16M9 3v4M15 3v4" /></>,
}

// Barra de filtros: campos = [{ l, ico, el }]; tags = [[rótulo, limpar]]
export function Filtros({ campos, tags, limpar, vazio = 'Sem filtros.' }) {
  return (
    <div className="fbar">
      <div className="frow" style={{ flexWrap: 'nowrap' }}>
        {campos.map(c => <div key={c.l} className="fld" style={{ flex: '1 1 0', minWidth: 0 }}><label><Ico d={ICO[c.ico] || ICO.sit} />{c.l}</label>{c.el}</div>)}
      </div>
      <div className="tags">
        {tags.length ? <>{tags.map(([l, fn]) => <span key={l} className="tag">{l}<button onClick={fn}>×</button></span>)}<button className="btn link" onClick={limpar}>limpar filtros</button></>
          : <span className="muted">{vazio}</span>}
      </div>
    </div>
  )
}

// Ordenação no navegador: cols = [{ k, l, v: row => valor, r? }]
export function useOrdem(k0, dir0 = 1) {
  const [ord, setOrd] = useState({ k: k0, dir: dir0 })
  const ordenar = k => setOrd(o => ({ k, dir: o.k === k ? -o.dir : 1 }))
  const th = c => <th key={c.k} className={`sortable ${ord.k === c.k ? 'sorted' : ''} ${c.r ? 'r' : ''} ${c.l === 'Cliente' ? 'l' : ''}`} onClick={() => ordenar(c.k)} title="Ordenar">{c.l}<span className="si">{ord.k === c.k ? (ord.dir > 0 ? '↑' : '↓') : '↑↓'}</span></th>
  const aplicar = (rows, cols) => {
    const c = cols.find(x => x.k === ord.k); if (!c) return rows
    return [...rows].sort((a, b) => { const p = c.v(a) ?? '', q = c.v(b) ?? ''; return (p < q ? -1 : p > q ? 1 : 0) * ord.dir })
  }
  return { th, aplicar }
}

// Paginação: page/pages/total; por (registros por página) opcional
export function Pager({ page, pages, total, por, setPor, setPage, info }) {
  const [ir, setIr] = useState('')
  const p = Math.min(page, Math.max(1, pages))
  const nums = []
  for (let n = 1; n <= pages; n++) if (n === 1 || n === pages || Math.abs(n - p) <= 1) nums.push(n); else if (nums[nums.length - 1] !== '…') nums.push('…')
  const go = () => { setPage(Math.min(pages, Math.max(1, +ir || 1))); setIr('') }
  return (
    <div className="pager">
      <div className="pp">{setPor ? <><select value={por} onChange={e => { setPor(+e.target.value); setPage(1) }}>{[10, 25, 50, 100].map(n => <option key={n}>{n}</option>)}</select> Registros por página</> : null}</div>
      <div><div className="pgs">
        <button disabled={p <= 1} onClick={() => setPage(p - 1)}>‹ Anterior</button>
        {nums.map((n, i) => n === '…' ? <span key={'s' + i}>…</span> : <button key={n} className={n === p ? 'on' : ''} onClick={() => setPage(n)}>{n}</button>)}
        <button disabled={p >= pages} onClick={() => setPage(p + 1)}>Próximo ›</button>
      </div><div className="info">{info ?? (total ? `${total} registro(s)` : 'Nenhum registro')}</div></div>
      <div className="go">Ir para página <span className="go-box"><input type="number" min="1" max={pages} value={ir} onChange={e => setIr(e.target.value)} onKeyDown={e => e.key === 'Enter' && go()} /><button onClick={go}>Ok</button></span></div>
    </div>
  )
}
