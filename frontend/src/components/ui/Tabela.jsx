import { useState } from 'react'

// Peças de tabela padrão do sistema (04/12/2026) — mesmas da Comunicação de Cobrança:
// setas de ordenação ↑↓ e rodapé "Registros por página · Anterior/páginas/Próximo · Ir para página".

// Setas: coluna ordenada mostra ↑ ou ↓ (verde); as outras mostram ↑↓ (cinza)
export function Setas({ ativo, dir }) {
  return <span className={`gs-si ${ativo ? 'on' : ''}`}>{ativo ? (dir === 'desc' || dir === -1 ? '↓' : '↑') : '↑↓'}</span>
}

// Rodapé de paginação. por/setPor são opcionais (sem eles, não mostra "Registros por página").
export function Paginacao({ page, pages, setPage, por, setPor, info, opcoes = [10, 25, 50, 100] }) {
  const [ir, setIr] = useState('')
  const total = Math.max(1, pages || 1)
  const p = Math.min(Math.max(1, page), total)
  const nums = []
  for (let n = 1; n <= total; n++) if (n === 1 || n === total || Math.abs(n - p) <= 1) nums.push(n); else if (nums[nums.length - 1] !== '…') nums.push('…')
  const go = () => { setPage(Math.min(total, Math.max(1, +ir || 1))); setIr('') }
  return (
    <div className="gs-pager">
      <div className="pp">{setPor ? <><select value={por} onChange={e => { setPor(+e.target.value); setPage(1) }}>{opcoes.map(n => <option key={n}>{n}</option>)}</select> Registros por página</> : null}</div>
      <div><div className="pgs">
        <button disabled={p <= 1} onClick={() => setPage(p - 1)}>‹ Anterior</button>
        {nums.map((n, i) => n === '…' ? <span key={'s' + i}>…</span> : <button key={n} className={n === p ? 'on' : ''} onClick={() => setPage(n)}>{n}</button>)}
        <button disabled={p >= total} onClick={() => setPage(p + 1)}>Próximo ›</button>
      </div>{info && <div className="info">{info}</div>}</div>
      <div className="go">Ir para página <span className="go-box"><input type="number" min="1" max={total} value={ir} onChange={e => setIr(e.target.value)} onKeyDown={e => e.key === 'Enter' && go()} /><button onClick={go}>Ok</button></span></div>
    </div>
  )
}
