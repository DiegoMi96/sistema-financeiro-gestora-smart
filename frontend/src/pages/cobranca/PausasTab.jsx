import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { PauseCircle, CalendarClock, Infinity as Sem } from 'lucide-react'
import toast from 'react-hot-toast'
import { cobrancaApi } from '../../services/api'
import { dataBR } from './ui'
import { Card } from './CarteiraTab'
import { Filtros, useOrdem, Pager } from './v2ui'

const COLS = [
  { k: 'nome', l: 'Cliente', v: p => p.nome || '' },
  { k: 'motivo', l: 'Motivo', v: p => p.motivo || '' },
  { k: 'ate', l: 'Até', v: p => p.ate || '9999' },
]

// Aba Pausas (layout v2, neutro). Mesmas funções de antes: pausar por CNPJ/CPF e retomar.
export default function PausasTab({ onChange }) {
  const { data, refetch } = useQuery({ queryKey: ['cobranca-pausas'], queryFn: () => cobrancaApi.pausas().then(r => r.data), staleTime: 0 })
  const [id, setId] = useState('')
  const [ate, setAte] = useState('')
  const [motivo, setMotivo] = useState('')
  const [busca, setBusca] = useState('')
  const [prazo, setPrazo] = useState('')
  const [page, setPage] = useState(1)
  const [por, setPor] = useState(25)
  const { th, aplicar } = useOrdem('nome')

  const criar = async () => {
    const idc = id.trim().startsWith('ss_') ? id.trim() : `ss_${id.replace(/\D/g, '')}`
    try { await cobrancaApi.criarPausa({ id_smart: idc, ate: ate || null, motivo }); toast.success('Cliente pausado'); setId(''); setAte(''); setMotivo(''); refetch(); onChange() }
    catch (e) { toast.error(e.response?.data?.detail || 'Erro ao pausar') }
  }
  const retomar = async (p) => {
    try { await cobrancaApi.removerPausa(p.id); toast.success('Cliente volta para a régua'); refetch(); onChange() } catch { toast.error('Erro ao retomar') }
  }

  const todos = data || []
  const q = busca.trim().toLowerCase()
  const filtrados = aplicar(todos.filter(p => (!prazo || (prazo === 'com' ? p.ate : !p.ate))
    && (!q || (p.nome || '').toLowerCase().includes(q) || (p.id_smart || '').includes(q.replace(/\D/g, '') || q) || (p.motivo || '').toLowerCase().includes(q))), COLS)
  const pages = Math.max(1, Math.ceil(filtrados.length / por))
  const pg = Math.min(page, pages)
  const linhas = filtrados.slice((pg - 1) * por, pg * por)
  const filtra = v => { setPrazo(prazo === v ? '' : v); setPage(1) }

  return (
    <div>
      <div className="kc" style={{ gridTemplateColumns: 'repeat(3,minmax(0,1fr))' }}>
        <Card k="tot" icon={<PauseCircle />} titulo="Clientes pausados" valor={String(todos.length)} sub="não recebem nada da régua" alvo="" ativo={prazo || 'x'} onTop={() => filtra('')} dica={<><b>O que é</b>Clientes fora da régua (negociação, promessa de pagamento). Nenhuma mensagem sai para eles.</>} />
        <Card k="hj" icon={<CalendarClock />} titulo="Com prazo" valor={String(todos.filter(p => p.ate).length)} sub="voltam sozinhos na data" alvo="com" ativo={prazo} onTop={() => filtra('com')} dica={<><b>O que é</b>Pausas com data final: depois dela o cliente volta para a régua.</>} />
        <Card k="tot" icon={<Sem />} titulo="Sem prazo" valor={String(todos.filter(p => !p.ate).length)} sub="até alguém retomar" alvo="sem" ativo={prazo} onTop={() => filtra('sem')} dica={<><b>O que é</b>Pausas sem data: o cliente só volta quando alguém clicar em Retomar.</>} />
      </div>

      <div className="card" style={{ marginTop: 12, marginBottom: 12 }}>
        <div style={{ fontWeight: 700, marginBottom: 8 }}>Pausar um cliente</div>
        <div className="frow" style={{ flexWrap: 'wrap', alignItems: 'flex-end' }}>
          <div className="fld" style={{ width: 200 }}><label>CNPJ/CPF</label><input type="text" value={id} onChange={e => setId(e.target.value)} placeholder="só números" /></div>
          <div className="fld" style={{ width: 180 }}><label>Até (opcional)</label><input type="date" value={ate} onChange={e => setAte(e.target.value)} /></div>
          <div className="fld" style={{ flex: '1 1 240px' }}><label>Motivo</label><input type="text" value={motivo} onChange={e => setMotivo(e.target.value)} placeholder="Ex.: promessa de pagamento" style={{ width: '100%' }} /></div>
          <button className="btn g" onClick={criar} disabled={!id.trim()}>Pausar</button>
        </div>
      </div>

      <Filtros
        campos={[
          { l: 'Prazo', ico: 'cal', el: <select value={prazo} onChange={e => { setPrazo(e.target.value); setPage(1) }} style={{ width: '100%', minWidth: 0 }}><option value="">Todos</option><option value="com">Com prazo</option><option value="sem">Sem prazo</option></select> },
          { l: 'Buscar', ico: 'busca', el: <input type="text" value={busca} placeholder="Cliente, CNPJ ou motivo" onChange={e => { setBusca(e.target.value); setPage(1) }} style={{ width: '100%', minWidth: 0 }} /> },
        ]}
        tags={[...(prazo ? [['Prazo: ' + (prazo === 'com' ? 'com prazo' : 'sem prazo'), () => setPrazo('')]] : []), ...(busca ? [['Busca: ' + busca, () => setBusca('')]] : [])]}
        limpar={() => { setPrazo(''); setBusca(''); setPage(1) }} />
      <div className="tbl"><table>
        <thead><tr>{COLS.map(th)}<th className="r">Ações</th></tr></thead>
        <tbody>
          {!linhas.length && <tr><td colSpan={4} className="c muted" style={{ padding: 30 }}>{todos.length ? 'Nada com esses filtros.' : 'Nenhum cliente pausado.'}</td></tr>}
          {linhas.map(p => (
            <tr key={p.id}>
              <td><div className="gs-nome" title={p.nome}>{p.nome}</div><div className="gs-id">{p.id_smart}</div></td>
              <td style={{ whiteSpace: 'normal', maxWidth: 360 }}>{p.motivo || <span className="muted">sem motivo</span>}</td>
              <td style={{ whiteSpace: 'nowrap' }}>{p.ate ? dataBR(p.ate) : <span className="muted">sem prazo</span>}</td>
              <td className="r"><button className="btn sm" onClick={() => retomar(p)}>Retomar</button></td>
            </tr>
          ))}
        </tbody>
      </table></div>
      <Pager page={pg} pages={pages} total={filtrados.length} por={por} setPor={setPor} setPage={setPage} />
    </div>
  )
}
