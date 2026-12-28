import { useEffect, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { UploadCloud, FileText, Trash2, CheckCircle2, Landmark, Paperclip, FileWarning } from 'lucide-react'
import toast from 'react-hot-toast'
import { cobrancaApi } from '../../services/api'
import { brl, dataBR, horaBR } from './ui'
import { Card } from './CarteiraTab'
import { Filtros, useOrdem, Pager } from './v2ui'

const COLS = [
  { k: 'cli', l: 'Cliente', v: b => b.pagador || '' },
  { k: 'nn', l: 'Nº', v: b => +b.nosso_numero || 0 },
  { k: 'venc', l: 'Vencimento', v: b => b.data_vencimento || '' },
  { k: 'valor', l: 'Valor (R$)', r: true, v: b => b.valor_titulo || 0 },
  { k: 'pdf', l: 'PDF', v: b => (b.tem_pdf ? 1 : 0) },
]

const ST = {
  ok:                  { rotulo: 'Pronto para vincular', cls: 'bg-green-50 text-green-700' },
  vinculado:           { rotulo: 'Vinculado', cls: 'bg-green-100 text-green-800' },
  substituido:         { rotulo: 'PDF substituído', cls: 'bg-green-100 text-green-800' },
  ja_tem:              { rotulo: 'Boleto já tem PDF', cls: 'bg-gray-100 text-gray-600' },
  duplicado:           { rotulo: 'Repetido neste lote', cls: 'bg-gray-100 text-gray-600' },
  divergente:          { rotulo: 'Valor/vencimento diferente', cls: 'bg-amber-50 text-amber-800' },
  ambiguo:             { rotulo: 'Mais de um boleto', cls: 'bg-amber-50 text-amber-800' },
  sem_correspondencia: { rotulo: 'Não achei o boleto', cls: 'bg-red-50 text-red-700' },
  ilegivel:            { rotulo: 'PDF sem texto', cls: 'bg-red-50 text-red-700' },
  outro_ciclo:         { rotulo: 'É de outro ciclo', cls: 'bg-amber-50 text-amber-800' },
  invalido:            { rotulo: 'Arquivo inválido', cls: 'bg-red-50 text-red-700' },
}

export default function BoletosItauTab({ onChange }) {
  const qc = useQueryClient()
  const inputRef = useRef(null)
  const [arquivos, setArquivos] = useState([])          // File[] escolhidos
  const [analise, setAnalise] = useState(null)          // resposta do modo "analisar"
  const [manual, setManual] = useState({})              // {nomeArquivo: nosso_numero}
  const [substituir, setSubstituir] = useState(false)
  const [ocupado, setOcupado] = useState(false)
  const [filtroStatus, setFiltroStatus] = useState(null)   // filtra a lista de conferência por status
  const [busca, setBusca] = useState('')
  const [soSem, setSoSem] = useState(true)
  const [ciclo, setCiclo] = useState('')          // mês de emissão escolhido (obrigatório para subir PDFs)
  const [todos, setTodos] = useState(false)   // false = só o ciclo atual (vencimento de hoje em diante); true = inclui os já vencidos
  const [page, setPage] = useState(1)
  const [por, setPor] = useState(50)
  const { th, aplicar } = useOrdem('venc')

  const { data: ciclos } = useQuery({ queryKey: ['cobranca-boletos-itau-ciclos'], queryFn: () => cobrancaApi.ciclosBoletosItau().then(r => r.data), staleTime: 0 })
  useEffect(() => { if (!ciclo && ciclos?.length) setCiclo(ciclos[0].ciclo) }, [ciclos])  // eslint-disable-line react-hooks/exhaustive-deps
  const rotuloCiclo = (ciclos || []).find(c => c.ciclo === ciclo)?.rotulo || ''
  const { data, refetch } = useQuery({
    queryKey: ['cobranca-boletos-itau', ciclo, busca, soSem, todos, page, por],
    enabled: !!ciclo,
    queryFn: () => cobrancaApi.boletosItau({ search: busca, so_sem_pdf: soSem, escopo: todos ? 'todos' : 'ciclo', ciclo, page, limit: por }).then(r => r.data),
    staleTime: 0, placeholderData: prev => prev,
  })
  const { data: semPdf } = useQuery({
    queryKey: ['cobranca-boletos-itau-sem', ciclo], enabled: !!ciclo, queryFn: () => cobrancaApi.boletosItau({ so_sem_pdf: true, escopo: 'todos', ciclo, limit: 200 }).then(r => r.data.itens), staleTime: 0,
  })

  const enviar = async (lista, modo) => {
    const fd = new FormData()
    lista.forEach(f => fd.append('files', f))
    fd.append('modo', modo)
    fd.append('ciclo', ciclo)
    fd.append('atribuicoes', JSON.stringify(manual))
    fd.append('substituir', substituir ? 'true' : 'false')
    return (await cobrancaApi.uploadBoletosItau(fd)).data
  }

  const escolher = async (e) => {
    const lista = [...(e.target.files || [])]
    e.target.value = ''
    if (!lista.length) return
    setOcupado(true); setManual({}); setAnalise(null)
    try { setArquivos(lista); setAnalise(await enviar(lista, 'analisar')) }
    catch (er) { toast.error(er.response?.data?.detail || 'Não foi possível ler os arquivos') }
    finally { setOcupado(false) }
  }
  const reanalisar = async () => {
    setOcupado(true)
    try { setAnalise(await enviar(arquivos, 'analisar')) } catch (er) { toast.error(er.response?.data?.detail || 'Erro') } finally { setOcupado(false) }
  }
  const vincular = async () => {
    setOcupado(true)
    try {
      const r = await enviar(arquivos, 'vincular')
      const n = (r.resumo.vinculado || 0) + (r.resumo.substituido || 0)
      toast.success(`${n} boleto(s) vinculado(s). Os e-mails desses boletos voltaram para aprovação.`)
      setAnalise(r); setArquivos([]); setManual({}); refetch(); qc.invalidateQueries({ queryKey: ['cobranca-boletos-itau-sem'] }); qc.invalidateQueries({ queryKey: ['cobranca-boletos-itau-ciclos'] }); onChange()
    } catch (er) { toast.error(er.response?.data?.detail || 'Erro ao vincular') } finally { setOcupado(false) }
  }
  const verPdf = async (nosso) => {
    try { const { data: blob } = await cobrancaApi.pdfBoletoItau(nosso); window.open(URL.createObjectURL(blob), '_blank') } catch { toast.error('Não foi possível abrir o PDF') }
  }
  const remover = async (nosso) => {
    if (!window.confirm('Remover o PDF deste boleto? Os e-mails ainda não enviados dele ficam aguardando boleto.')) return
    try { await cobrancaApi.removerBoletoItau(nosso); toast.success('PDF removido'); refetch(); qc.invalidateQueries({ queryKey: ['cobranca-boletos-itau-sem'] }); qc.invalidateQueries({ queryKey: ['cobranca-boletos-itau-ciclos'] }); onChange() } catch { toast.error('Erro ao remover') }
  }

  const cicloSel = (ciclos || []).find(c => c.ciclo === ciclo)
  const itens = analise?.itens || []
  const itensFiltrados = filtroStatus ? itens.filter(i => i.status === filtroStatus) : itens
  const prontos = itens.filter(i => (i.status === 'ok' && analise?.modo === 'analisar') || manual[i.arquivo]).length
  const precisaManual = i => ['divergente', 'ambiguo', 'sem_correspondencia', 'ilegivel', 'outro_ciclo'].includes(i.status)

  return (
    <div>
      <div className="kc" style={{ gridTemplateColumns: 'repeat(3,minmax(0,1fr))' }}>
        <Card k="tot" icon={<Landmark />} titulo="Em aberto no ciclo" valor={String(cicloSel?.abertos ?? 0)} sub={ciclo ? `ciclo de ${rotuloCiclo}` : 'escolha o ciclo'} itens={null}
          dica={<><b>O que é</b>Boletos do Itaú em aberto do ciclo escolhido, vindos da planilha que o analista sobe no Painel.</>} />
        <Card k="av" icon={<Paperclip />} titulo="Com PDF" valor={String(Math.max(0, (cicloSel?.abertos ?? 0) - (cicloSel?.sem_pdf ?? 0)))} sub="prontos para o e-mail" alvo="com" ativo={soSem ? 'sem' : 'com'} onTop={() => { setSoSem(false); setPage(1) }}
          dica={<><b>O que é</b>Boletos que já têm o PDF vinculado — o e-mail sai com ele anexado.</>} />
        <Card k="hj" icon={<FileWarning />} titulo="Aguardando PDF" valor={String(cicloSel?.sem_pdf ?? 0)} sub="o e-mail fica travado" alvo="sem" ativo={soSem ? 'sem' : 'com'} onTop={() => { setSoSem(true); setPage(1) }}
          dica={<><b>O que é</b>Boletos sem PDF: ficam como “Aguardando boleto” na Fila e o e-mail não sai. Suba os PDFs abaixo para liberar.</>} />
      </div>

      <div className="card up-card">
        <div className="up-row">
          <div className="fld" style={{ width: 300 }}><label>Ciclo dos boletos <span className="muted" style={{ fontWeight: 400 }}>(mês de emissão)</span></label>
            <select value={ciclo} onChange={e => { setCiclo(e.target.value); setManual({}); setAnalise(null); setArquivos([]); setPage(1) }} disabled={ocupado || !(ciclos || []).length}>
              {!(ciclos || []).length && <option value="">Nenhum boleto do Itaú em aberto — suba a planilha do Itaú primeiro</option>}
              {(ciclos || []).map(c => <option key={c.ciclo} value={c.ciclo}>{c.rotulo} — {c.abertos} em aberto · {c.sem_pdf} sem PDF</option>)}
            </select>
            <div className="muted" style={{ fontSize: 12, marginTop: 4 }}>O PDF só é ligado a um boleto deste ciclo; de outro ciclo, avisa e não grava.</div></div>
          <div className="drop" onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); if (!ciclo || ocupado) return; escolher({ target: { files: e.dataTransfer.files, value: '' } }) }}>
            <input ref={inputRef} type="file" accept=".pdf,.zip" multiple className="hidden" onChange={escolher} />
            <div className="ic"><UploadCloud /></div>
            <div><b>{ocupado ? 'Lendo os arquivos…' : 'Solte aqui os PDFs ou o ZIP dos boletos'}</b> <span className="muted">ou</span>{' '}
              <button className="btn link" disabled={ocupado || !ciclo} onClick={() => inputRef.current?.click()}>escolha os arquivos</button>
              <div className="muted" style={{ marginTop: 2, fontSize: 12.5 }}>Até 2 MB por PDF · só PDFs de boleto · o sistema liga cada PDF pelo CNPJ do pagador, vencimento e valor · nada é gravado antes da sua confirmação</div></div>
          </div>
        </div>
      </div>

      {analise && (
        <div className="border border-gray-100 rounded-xl overflow-hidden bg-white" style={{ marginTop: 12 }}>
          <div className="px-4 py-3 bg-gray-50 flex items-center gap-3 flex-wrap text-sm">
            <span className="font-medium text-gray-800">{analise.modo === 'vincular' ? 'Resultado' : 'Conferência'}: {analise.total} arquivo(s)</span>
            {Object.entries(analise.resumo).map(([k, n]) => (
              <button key={k} onClick={() => setFiltroStatus(f => f === k ? null : k)}
                className={`text-xs px-2 py-0.5 rounded-full border transition-all ${(ST[k] || {}).cls} ${filtroStatus === k ? 'ring-2 ring-offset-1 ring-gray-400 font-semibold' : 'border-transparent'}`}>
                {n} {(ST[k] || {}).rotulo || k}{filtroStatus === k ? ' ×' : ''}
              </button>
            ))}
            <div className="ml-auto flex items-center gap-2 flex-wrap justify-end">
              <label className="text-xs text-gray-600 flex items-center gap-1.5 cursor-pointer"><input type="checkbox" checked={substituir} onChange={e => { setSubstituir(e.target.checked) }} /> substituir PDFs que já existem</label>
              {analise.modo === 'analisar' && (<>
                <button onClick={() => { setAnalise(null); setArquivos([]); setManual({}) }} className="text-xs px-3 py-1.5 rounded-lg border border-gray-200 bg-white">Descartar</button>
                <button onClick={reanalisar} disabled={ocupado} className="text-xs px-3 py-1.5 rounded-lg border border-gray-200 bg-white disabled:opacity-40">Conferir de novo</button>
                <button onClick={vincular} disabled={ocupado || prontos === 0} className="text-xs px-4 py-1.5 rounded-lg bg-green-600 text-white disabled:opacity-40 font-medium">Vincular {prontos} PDF(s)</button>
              </>)}
            </div>
          </div>
          <table className="w-full text-sm">
            <thead className="text-xs text-gray-500 bg-white"><tr><th className="text-left px-3 py-2">Arquivo</th><th className="text-left px-3 py-2">Resultado</th><th className="text-left px-3 py-2">Boleto</th><th className="text-left px-3 py-2 w-64">Vínculo manual</th></tr></thead>
            <tbody>
              {itensFiltrados.map(i => (
                <tr key={i.arquivo} className="border-t border-gray-100 align-top">
                  <td className="px-3 py-2 text-gray-800 max-w-[220px] truncate" title={i.arquivo}><FileText size={13} className="inline mr-1 text-gray-400" />{i.arquivo}</td>
                  <td className="px-3 py-2"><span className={`text-xs px-2 py-0.5 rounded-full whitespace-nowrap ${(ST[i.status] || {}).cls}`}>{(ST[i.status] || {}).rotulo || i.status}</span><p className="text-xs text-gray-400 mt-0.5 max-w-[220px]">{i.motivo}</p></td>
                  <td className="px-3 py-2 text-gray-600">{i.boleto ? <><p className="truncate max-w-[220px]">{i.boleto.pagador}</p><p className="text-xs text-gray-400">nº {i.boleto.nosso_numero} · venc. {dataBR(i.boleto.vencimento)} · {brl(i.boleto.valor)}</p></> : '—'}</td>
                  <td className="px-3 py-2">
                    {analise.modo === 'analisar' && precisaManual(i) && (
                      <select value={manual[i.arquivo] || ''} onChange={e => setManual(m => ({ ...m, [i.arquivo]: e.target.value || undefined }))} className="w-full text-xs border border-gray-200 rounded-lg px-2 py-1.5">
                        <option value="">— escolher o boleto —</option>
                        {(semPdf || []).map(b => <option key={b.nosso_numero} value={b.nosso_numero}>{b.pagador} · {dataBR(b.data_vencimento)} · {brl(b.valor_titulo)} · nº {b.nosso_numero}</option>)}
                      </select>
                    )}
                    {manual[i.arquivo] && <p className="text-xs text-green-700 mt-1"><CheckCircle2 size={12} className="inline" /> vai para o nº {manual[i.arquivo]}</p>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div style={{ marginTop: 14 }}>
        <Filtros
          campos={[
            { l: 'Mostrar', ico: 'sit', el: <div className="seg"><button className={soSem ? 'on' : ''} onClick={() => { setSoSem(true); setPage(1) }}>Aguardando PDF</button><button className={!soSem ? 'on' : ''} onClick={() => { setSoSem(false); setPage(1) }}>Todos</button></div> },
            { l: 'Vencimento', ico: 'cal', el: <select value={todos ? 'todos' : 'ciclo'} onChange={e => { setTodos(e.target.value === 'todos'); setPage(1) }} style={{ width: '100%', minWidth: 0 }}><option value="ciclo">De hoje em diante</option><option value="todos">Incluir já vencidos</option></select> },
            { l: 'Buscar', ico: 'busca', el: <input type="text" value={busca} onChange={e => { setBusca(e.target.value); setPage(1) }} placeholder="Cliente, CNPJ ou nº" style={{ width: '100%', minWidth: 0 }} /> },
          ]}
          tags={[...(!soSem ? [['Mostrar: todos', () => setSoSem(true)]] : []), ...(todos ? [['Incluindo vencidos', () => setTodos(false)]] : []), ...(busca ? [['Busca: ' + busca, () => setBusca('')]] : [])]}
          limpar={() => { setSoSem(true); setTodos(false); setBusca(''); setPage(1) }} vazio="Mostrando os boletos a vencer que aguardam PDF." />
        {data && !todos && data.vencidos_sem_pdf > 0 && (
          <div className="muted" style={{ fontSize: 12.5, margin: '0 0 10px' }}>{data.vencidos_sem_pdf} boleto(s) já vencido(s) deste ciclo sem PDF ficaram de fora: o PDF só é usado no Lançamento e no Vencimento; atraso e bloqueio saem só com texto. Escolha “Incluir já vencidos” para vê-los.</div>
        )}
        <div className="tbl"><table>
          <thead><tr>{COLS.map(th)}<th className="r">Ações</th></tr></thead>
          <tbody>
            {(data?.itens || []).length === 0 && <tr><td colSpan={6} className="c muted" style={{ padding: 30 }}>{soSem ? 'Nenhum boleto aguardando PDF.' : 'Nenhum boleto.'}</td></tr>}
            {aplicar(data?.itens || [], COLS).map(b => (
              <tr key={b.nosso_numero}>
                <td><div className="gs-nome" title={b.pagador}>{b.pagador}</div></td>
                <td><span className="mono">{b.nosso_numero}</span></td>
                <td style={{ whiteSpace: 'nowrap' }}>{dataBR(b.data_vencimento)}</td>
                <td className="r"><b>{brl(b.valor_titulo)}</b></td>
                <td>{b.tem_pdf ? <><span className="badge b-g">✓ Vinculado{b.vinculo === 'manual' ? ' (manual)' : ''}</span><div className="muted" style={{ fontSize: 12 }}>{b.arquivo_nome || 'PDF'} · {horaBR(b.enviado_em)}</div></> : <span className="badge b-a">Falta o PDF</span>}</td>
                <td className="r" style={{ whiteSpace: 'nowrap' }}>{b.tem_pdf && <><button className="btn link sm" onClick={() => verPdf(b.nosso_numero)}><FileText size={13} /> ver PDF</button>{' '}<button className="btn link sm" style={{ color: '#991B1B' }} onClick={() => remover(b.nosso_numero)}><Trash2 size={13} /> remover</button></>}</td>
              </tr>
            ))}
          </tbody>
        </table></div>
        {data && <Pager page={page} pages={data.pages || 1} total={data.total} por={por} setPor={setPor} setPage={setPage}
          info={`${data.total} ${todos ? 'na lista' : 'a vencer'} · ${data.sem_pdf} sem PDF · ciclo de ${rotuloCiclo}`} />}
      </div>
    </div>
  )
}
