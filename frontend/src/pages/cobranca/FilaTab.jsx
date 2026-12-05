import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { CheckCircle2, Lock, Clock, Send, PauseCircle, Trash2, RotateCcw, CheckCheck, Mail, MessageCircle, RefreshCw } from 'lucide-react'
import toast from 'react-hot-toast'
import { cobrancaApi } from '../../services/api'
import { Chip, EntregaChip, Modal, Confirmar, brl, dataBR, horaBR } from './ui'
import { Card } from './CarteiraTab'

// Fila de envios — layout v2 (protótipo aprovado em 04/12/2026): cards, filtros numa linha, coluna "O que falta"
// com o botão que resolve, ordenação e paginação no servidor. Mesmas funções de antes (aprovar, validar ciclo,
// pausar, remover, reenviar, prévia, estados do WhatsApp).
const SITUACOES = [
  ['pendente', 'Prontos (aguardando aprovação)'], ['travados', 'Travados'], ['aprovado,enviando', 'Aprovados'], ['hoje', 'Enviados hoje'],
  ['enviado', 'Enviados (todos)'], ['falhou', 'Falhas'], ['resolvido,cancelado,concluido', 'Resolvidos / removidos'], ['', 'Todas'],
]
const TRAVADOS = 'sem_contato,sem_boleto,conferir,devolvido'
const SELECIONAVEIS = ['pendente', 'falhou', 'sem_contato', 'sem_boleto', 'conferir', 'aprovado']

const Ico = ({ children }) => <svg className="i" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24">{children}</svg>

// O que falta para o item sair + o botão que resolve
function oQueFalta(i) {
  if (i.status === 'sem_contato') return i.canal === 'whatsapp' ? ['Sem telefone válido no cadastro', 'Abrir Clientes', 'clientes'] : ['Sem e-mail no cadastro', 'Abrir Clientes', 'clientes']
  if (i.status === 'sem_boleto') return i.origem === 'asaas' ? ['Falta o link da fatura no Asaas', null, null] : ['Falta o PDF do boleto do Itaú', 'Vincular PDF', 'boletos']
  if (i.status === 'conferir') return [(i.erro || 'Não bate com o ciclo').replace(/^Conferir com o ciclo: /, 'Não bate com o ciclo: '), 'Ver e validar', 'validar']
  if (i.status === 'devolvido') return ['E-mail devolvido', 'Ver devolvidos', 'pend']
  if (i.status === 'falhou') return [i.erro || 'Falhou no envio', 'Reenviar', 'reenviar']
  return null
}

export default function FilaTab({ resumo, onChange, irAba }) {
  const [sit, setSit] = useState('pendente')
  const [etapa, setEtapa] = useState('')
  const [canal, setCanal] = useState('')
  const [banco, setBanco] = useState('')
  const [busca, setBusca] = useState('')
  const [page, setPage] = useState(1)
  const [por, setPor] = useState(25)
  const [ord, setOrd] = useState({ k: 'vencimento', desc: false })
  const [sel, setSel] = useState({})
  const [previa, setPrevia] = useState(null)
  const [conf, setConf] = useState(null)
  const [ocupado, setOcupado] = useState(false)
  const [atualizando, setAtualizando] = useState(false)
  const [pausar, setPausar] = useState(null)
  const [motivo, setMotivo] = useState('')
  const [validar, setValidar] = useState(null)     // ids dos itens "conferir com o ciclo" que o analista vai liberar
  const [motivoVal, setMotivoVal] = useState('')
  const [irPara, setIrPara] = useState('')

  const { data: et } = useQuery({ queryKey: ['cobranca-etapas'], queryFn: () => cobrancaApi.etapas().then(r => r.data), staleTime: 60000 })
  const nomes = Object.fromEntries((et?.etapas || []).map(e => [e.chave, e.nome]))
  const status = sit === 'travados' ? TRAVADOS : sit === 'hoje' ? 'enviado' : sit
  const { data } = useQuery({
    queryKey: ['cobranca-envios', status, sit === 'hoje', etapa, canal, banco, busca, page, por, ord.k, ord.desc],
    queryFn: () => cobrancaApi.envios({ status: status || undefined, hoje: sit === 'hoje' || undefined, etapa: etapa || undefined, canal: canal || undefined,
      origem: banco || undefined, search: busca, page, limit: por, ordem: ord.k, desc: ord.desc || undefined }).then(r => r.data),
    staleTime: 0, placeholderData: prev => prev,
  })
  const itens = data?.itens || []
  const ids = Object.keys(sel).filter(k => sel[k]).map(Number)
  const wa = resumo?.whatsapp
  const ct = resumo?.contagem || {}
  const pe = resumo?.por_etapa || []
  const prontos = pe.filter(x => x.status === 'pendente' && ['email', 'whatsapp'].includes(x.canal))
  const nProntos = prontos.reduce((a, x) => a + x.n, 0)
  const nTrav = TRAVADOS.split(',').reduce((a, k) => a + (ct[k] || 0), 0)
  const nAprov = (ct.aprovado || 0) + (ct.enviando || 0)
  const nHoje = (resumo?.enviados_hoje || 0) + (wa?.enviados_hoje || 0)
  const porEtapa = k => String(prontos.filter(x => x.etapa === k).reduce((a, x) => a + x.n, 0))
  const etapasCard = (et?.etapas || []).filter(e => !['consentimento', 'tarefa'].includes(e.chave)).slice(0, 4)

  const filtro = (setter, v) => { setter(v); setPage(1); setSel({}) }
  const irSit = k => filtro(setSit, sit === k ? 'pendente' : k)

  const rodar = async (fn, ok) => {
    setOcupado(true)
    try { const r = await fn(); toast.success(ok(r.data)); setSel({}); setConf(null); onChange() }
    catch (e) { toast.error(e.response?.data?.detail || 'Não foi possível concluir') }
    finally { setOcupado(false) }
  }
  const textoEnvio = () => resumo?.modo_teste ? `Modo teste ligado: as mensagens vão para ${resumo.email_teste}, não para os clientes.` : 'As mensagens serão enviadas para os e-mails dos clientes.'
  const avisoEnvio = () => !resumo?.envio_ativo ? 'O envio está desligado (chave geral): os itens ficam aprovados, mas nada é enviado até alguém ligar.' : (!resumo?.smtp_configurado ? 'O e-mail não está configurado: nada será enviado.' : null)
  const aprovar = (body, qtd) => setConf({
    titulo: `Aprovar ${qtd} envio(s)`, texto: `${textoEnvio()}\n\nConfira a prévia antes. Depois de aprovado, o sistema reconfere se o boleto continua em aberto e descarta quem já pagou.`,
    aviso: avisoEnvio(), rotulo: 'Aprovar envio',
    ok: () => rodar(() => cobrancaApi.aprovar(body), d => `${d.aprovados} aprovado(s)`),
  })
  // "Aprovar os N prontos": aprova etapa por etapa (o servidor exige ids ou etapa)
  const aprovarTodos = () => setConf({
    titulo: `Aprovar os ${nProntos} prontos`, texto: `${textoEnvio()}\n\nVale para todas as etapas: ${prontos.map(p => `${nomes[p.etapa] || p.etapa}${p.canal === 'whatsapp' ? ' (WhatsApp)' : ''}: ${p.n}`).join(' · ')}.`,
    aviso: avisoEnvio(), rotulo: 'Aprovar todos',
    ok: () => rodar(async () => {
      let n = 0
      for (const p of prontos) n += (await cobrancaApi.aprovar({ etapa: p.etapa, canal: p.canal })).data.aprovados || 0
      return { data: { aprovados: n } }
    }, d => `${d.aprovados} aprovado(s)`),
  })
  const reenviar = lista => setConf({ titulo: 'Reenviar', texto: 'Antes de reenviar, confirme que a mensagem NÃO saiu: para e-mail, olhe a caixa de enviados; para WhatsApp, a conversa na Umbler. Reenviar sem conferir pode duplicar a cobrança.', rotulo: 'Reenviar', ok: () => rodar(() => cobrancaApi.reenviar({ ids: lista }), d => `${d.reenfileirados} reenfileirado(s)`) })
  const resolver = (i, acao) => {
    if (acao === 'validar') { setValidar([i.id]); setMotivoVal('') }
    else if (acao === 'reenviar') reenviar([i.id])
    else if (acao === 'clientes') window.location.href = '/clientes'
    else irAba?.(acao)
  }
  const abrirPrevia = async id => { try { setPrevia((await cobrancaApi.previaEnvio(id)).data) } catch { toast.error('Não foi possível abrir a prévia') } }

  const selecionaveis = itens.filter(i => SELECIONAVEIS.includes(i.status))
  const todosSel = selecionaveis.length > 0 && selecionaveis.every(i => sel[i.id])
  const selItens = itens.filter(i => sel[i.id])
  const ordenar = k => { setOrd(o => ({ k, desc: o.k === k ? !o.desc : false })); setPage(1) }
  const th = (k, l, r) => <th key={k} className={`sortable ${ord.k === k ? 'sorted' : ''} ${r ? 'r' : ''} ${l === 'Cliente' ? 'l' : ''}`} onClick={() => ordenar(k)} title="Ordenar">{l}<span className="si">{ord.k === k ? (ord.desc ? '↓' : '↑') : '↑↓'}</span></th>

  const nPag = data?.pages || 1
  const pagina = Math.min(page, nPag)
  const nums = []
  for (let n = 1; n <= nPag; n++) if (n === 1 || n === nPag || Math.abs(n - pagina) <= 1) nums.push(n); else if (nums[nums.length - 1] !== '…') nums.push('…')
  const irPag = () => { const n = Math.min(nPag, Math.max(1, +irPara || 1)); setPage(n); setSel({}); setIrPara('') }

  const tags = []
  if (sit !== 'pendente') tags.push(['Situação: ' + SITUACOES.find(s => s[0] === sit)?.[1], () => filtro(setSit, 'pendente')])
  if (etapa) tags.push(['Etapa: ' + (nomes[etapa] || etapa), () => filtro(setEtapa, '')])
  if (canal) tags.push(['Canal: ' + (canal === 'email' ? 'E-mail' : 'WhatsApp'), () => filtro(setCanal, '')])
  if (banco) tags.push(['Banco: ' + { asaas: 'Asaas', itau: 'Itaú', lancamento: 'Aviso de lançamento' }[banco], () => filtro(setBanco, '')])
  if (busca) tags.push(['Busca: ' + busca, () => filtro(setBusca, '')])

  return (
    <div>
      <div className="kc">
        <Card k="av" icon={<CheckCircle2 />} titulo="Prontos" valor={String(nProntos)} sub="para aprovar agora" alvo="pendente" ativo={sit} onTop={() => irSit('pendente')}
          itens={etapasCard.map(e => [e.nome, porEtapa(e.chave), () => { filtro(setSit, 'pendente'); filtro(setEtapa, e.chave) }])}
          dica={<><b>O que é</b>E-mails com tudo certo, esperando você aprovar. Depois de aprovados, saem na próxima janela (dias úteis, {resumo?.horario?.inicio}–{resumo?.horario?.fim}).</>} />
        <Card k="ve" icon={<Lock />} titulo="Travados" valor={String(nTrav)} sub="cada um diz o que falta" alvo="travados" ativo={sit} onTop={() => irSit('travados')}
          itens={[['Sem e-mail', String(ct.sem_contato || 0)], ['Falta boleto/PDF', String(ct.sem_boleto || 0)], ['Conferir com o ciclo', String(ct.conferir || 0)], ['E-mail devolvido', String(ct.devolvido || 0)]]}
          dica={<><b>O que é</b>E-mails que não podem sair até resolver o motivo. A coluna “O que falta” traz o botão para resolver.</>} />
        <Card k="tot" icon={<Clock />} titulo="Aprovados" valor={String(nAprov)} sub="esperando a janela de envio" alvo="aprovado,enviando" ativo={sit} onTop={() => irSit('aprovado,enviando')}
          itens={[['Próxima janela', resumo?.horario?.agora_dentro ? 'agora' : (resumo?.horario?.proximo_envio || '—')], ['Horário', `${resumo?.horario?.inicio || ''}–${resumo?.horario?.fim || ''}`], ['Dias', 'úteis'], ['Envio', resumo?.envio_ativo ? 'ligado' : 'desligado']]}
          dica={<><b>O que é</b>Já aprovados. Saem sozinhos na próxima janela, se o envio estiver ligado.</>} />
        <Card k="hj" icon={<Send />} titulo="Enviados hoje" valor={String(nHoje)} sub={resumo?.modo_teste ? `modo teste → ${resumo?.email_teste || ''}` : 'para os clientes'} alvo="hoje" ativo={sit} onTop={() => irSit('hoje')}
          itens={[['E-mail', String(resumo?.enviados_hoje || 0)], ['WhatsApp', String(wa?.enviados_hoje || 0)], ['Devolvidos (total)', String(ct.devolvido || 0)], ['Falhas (total)', String(ct.falhou || 0), () => filtro(setSit, 'falhou')]]}
          dica={<><b>O que é</b>O que já saiu hoje. Em modo teste, tudo vai para o e-mail de teste. Devolvidos e falhas mostram o total que está na fila.</>} />
      </div>

      <div className="fbar">
        <div className="frow" style={{ flexWrap: 'nowrap' }}>
          <div className="fld" style={{ flex: '1 1 0', minWidth: 0 }}><label><Ico><rect x="4" y="5" width="16" height="15" rx="2" /><path d="M4 10h16M9 3v4M15 3v4" /></Ico>Etapa</label>
            <select value={etapa} onChange={e => filtro(setEtapa, e.target.value)} style={{ width: '100%', minWidth: 0 }}><option value="">Todas</option>
              {(et?.etapas || []).map(e => <option key={e.chave} value={e.chave}>{e.nome}</option>)}</select></div>
          <div className="fld" style={{ flex: '1 1 0', minWidth: 0 }}><label><Ico><circle cx="12" cy="12" r="9" /><path d="M8 12l3 3 5-6" /></Ico>Situação</label>
            <select value={sit} onChange={e => filtro(setSit, e.target.value)} style={{ width: '100%', minWidth: 0 }}>{SITUACOES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
          <div className="fld" style={{ flex: '1 1 0', minWidth: 0 }}><label><Ico><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M3 7l9 6 9-6" /></Ico>Canal</label>
            <select value={canal} onChange={e => filtro(setCanal, e.target.value)} style={{ width: '100%', minWidth: 0 }}><option value="">E-mail e WhatsApp</option><option value="email">E-mail</option><option value="whatsapp">WhatsApp</option></select></div>
          <div className="fld" style={{ flex: '1 1 0', minWidth: 0 }}><label><Ico><path d="M3 10l9-6 9 6M5 10v8M9 10v8M15 10v8M19 10v8M3 20h18" /></Ico>Banco</label>
            <select value={banco} onChange={e => filtro(setBanco, e.target.value)} style={{ width: '100%', minWidth: 0 }}><option value="">Asaas e Itaú</option><option value="asaas">Asaas</option><option value="itau">Itaú</option><option value="lancamento">Aviso de lançamento</option></select></div>
          <div className="fld" style={{ flex: '1 1 0', minWidth: 0 }}><label><Ico><circle cx="11" cy="11" r="7" /><path d="M21 21l-4.3-4.3" /></Ico>Buscar</label>
            <input type="text" value={busca} placeholder="Cliente ou e-mail" onChange={e => filtro(setBusca, e.target.value)} style={{ width: '100%', minWidth: 0 }} /></div>
        </div>
        <div className="tags">
          {tags.length ? <>{tags.map(([l, fn]) => <span key={l} className="tag">{l}<button onClick={fn}>×</button></span>)}
            <button className="btn link" onClick={() => { setSit('pendente'); setEtapa(''); setCanal(''); setBanco(''); setBusca(''); setPage(1); setSel({}) }}>limpar filtros</button></>
            : <span className="muted">Mostrando os prontos para aprovar.</span>}
        </div>
      </div>

      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, margin: '-2px 0 10px', flexWrap: 'wrap' }}>
        {wa?.configurado && <button className="btn" disabled={atualizando} onClick={async () => { setAtualizando(true); try { const { data: d } = await cobrancaApi.atualizarEstados(); toast.success(`${d.entregas.atualizados} estado(s) atualizado(s), ${d.respostas.aceitaram + d.respostas.recusaram + d.respostas.outras} resposta(s) lida(s)`); onChange() } catch { toast.error('Erro ao consultar a Umbler') } finally { setAtualizando(false) } }}>
          <RefreshCw size={13} className={atualizando ? 'animate-spin' : ''} />Atualizar estados do WhatsApp</button>}
        {nProntos > 0 && <button className="btn g" onClick={aprovarTodos}><CheckCheck size={14} />Aprovar os {nProntos} prontos</button>}
      </div>

      <div className="tbl"><table>
        <thead><tr>
          <th className="c"><input type="checkbox" checked={todosSel} disabled={!selecionaveis.length} onChange={e => setSel(e.target.checked ? Object.fromEntries(selecionaveis.map(i => [i.id, true])) : {})} /></th>
          {th('nome', 'Cliente')}{th('destino', 'Enviar para')}{th('etapa', 'Mensagem')}{th('vencimento', 'Vencimento')}{th('valor', 'Valor (R$)', true)}
          {th('status', 'Situação')}<th>O que falta</th><th className="r">Ações</th>
        </tr></thead>
        <tbody>
          {itens.map(i => {
            const falta = oQueFalta(i)
            const nBol = i.origem === 'lancamento' ? (i.descricao || '').match(/(\d+) boleto/)?.[1] : null
            return <tr key={i.id}>
              <td className="c"><input type="checkbox" checked={!!sel[i.id]} disabled={!SELECIONAVEIS.includes(i.status)} onChange={e => setSel(s => ({ ...s, [i.id]: e.target.checked }))} /></td>
              <td><div className="gs-nome" title={i.nome}>{i.nome}</div><div className="gs-id">{i.id_smart} · {i.origem === 'lancamento' ? 'Aviso de lançamento' : i.origem === 'itau' ? 'Itaú' : 'Asaas'}{i.manual && <span className="badge b-b" style={{ marginLeft: 6 }} title="Gerado pela Carteira">Carteira</span>}</div></td>
              <td style={{ maxWidth: 210 }}><div style={{ overflowWrap: 'anywhere' }}>{i.canal === 'whatsapp' ? (i.telefone || <span className="badge b-r">Sem telefone</span>) : (i.destino ? i.destino.replace(/@/g, '\u200B@').replace(/,\s*/g, ', ') : null) || (<span className="badge b-r">Sem e-mail</span>)}</div>
                {i.destino_efetivo && i.destino_efetivo !== i.destino && <div style={{ fontSize: 12, color: '#B45309' }}>modo teste: enviado para {i.destino_efetivo}</div>}</td>
              <td style={{ whiteSpace: 'nowrap' }}><span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>{i.canal === 'whatsapp' ? <MessageCircle size={14} color="#16A34A" /> : <Mail size={14} color="#9CA3AF" />}{nomes[i.etapa] || i.etapa}</span>
                {i.origem === 'lancamento' && <span className="muted"> · {nBol ? `${nBol} boletos` : i.descricao}</span>}</td>
              <td style={{ whiteSpace: 'nowrap' }}>{dataBR(i.vencimento)}</td>
              <td className="r"><b>{brl(i.valor)}</b></td>
              <td><Chip status={i.status} />{i.canal === 'whatsapp' && i.status === 'enviado' && <span style={{ marginLeft: 4 }}><EntregaChip entrega={i.entrega} erro={i.entrega_erro} /></span>}
                {i.enviado_em && <div className="muted" style={{ fontSize: 12 }}>{horaBR(i.enviado_em)}</div>}
                {i.entrega_erro && <div style={{ fontSize: 12, color: '#B91C1C', maxWidth: 200 }} title={i.entrega_erro}>{i.entrega_erro}</div>}
                {!falta && i.erro && <div className="muted" style={{ fontSize: 12, maxWidth: 220 }} title={i.erro}>{i.erro}</div>}</td>
              <td style={{ maxWidth: 320, whiteSpace: 'normal' }}>{falta ? <span style={{ color: '#991B1B', fontSize: 13 }}>{falta[0]}</span> : <span className="muted">—</span>}</td>
              <td className="r acoes">
                {falta?.[1] && <button className="btn sm" onClick={() => resolver(i, falta[2])}>{falta[1]}</button>}
                {i.status === 'pendente' && i.canal !== 'tarefa' && <button className="btn sm g" onClick={() => aprovar({ ids: [i.id] }, 1)}>Aprovar</button>}
                {i.canal === 'tarefa' && i.status === 'pendente' && <button className="btn sm g" onClick={() => rodar(() => cobrancaApi.concluir({ ids: [i.id] }), () => 'Tarefa concluída')}>Marcar feito</button>}
                {i.canal !== 'tarefa' && <button className="btn link sm" style={{ marginLeft: 6 }} onClick={() => abrirPrevia(i.id)}>ver {i.canal === 'whatsapp' ? 'mensagem' : 'e-mail'}</button>}
                {['pendente', 'sem_contato'].includes(i.status) && <button className="btn link sm" style={{ marginLeft: 6 }} title="Pausar cliente na régua" onClick={() => { setPausar(i); setMotivo('') }}><PauseCircle size={14} /></button>}
              </td>
            </tr>
          })}
          {!itens.length && <tr><td colSpan={9} className="c muted" style={{ padding: 30 }}>{!data ? 'Carregando…' : 'Nada com esses filtros.'}</td></tr>}
        </tbody>
      </table></div>

      <div className="pager">
        <div className="pp"><select value={por} onChange={e => { setPor(+e.target.value); setPage(1); setSel({}) }}>{[10, 25, 50, 100].map(n => <option key={n}>{n}</option>)}</select> Registros por página</div>
        <div><div className="pgs">
          <button disabled={pagina === 1} onClick={() => { setPage(pagina - 1); setSel({}) }}>‹ Anterior</button>
          {nums.map((n, k) => n === '…' ? <span key={'s' + k}>…</span> : <button key={n} className={n === pagina ? 'on' : ''} onClick={() => { setPage(n); setSel({}) }}>{n}</button>)}
          <button disabled={pagina === nPag} onClick={() => { setPage(pagina + 1); setSel({}) }}>Próximo ›</button>
        </div><div className="info">{data?.total ? `Mostrando ${(pagina - 1) * por + 1} – ${(pagina - 1) * por + itens.length} de ${data.total} registros · ${brl(data.valor)}` : 'Nenhum registro'}</div></div>
        <div className="go">Ir para página <span className="go-box"><input type="number" min="1" max={nPag} value={irPara} onChange={e => setIrPara(e.target.value)} onKeyDown={e => e.key === 'Enter' && irPag()} /><button onClick={irPag}>Ok</button></span></div>
      </div>

      {ids.length > 0 && <div className="actionbar">
        <span><b>{ids.length}</b> item(ns) selecionado(s) · {brl(selItens.reduce((a, i) => a + (i.valor || 0), 0))}</span>
        <button className="btn" style={{ marginLeft: 'auto' }} onClick={() => setSel({})}>Limpar seleção</button>
        {selItens.some(i => i.status === 'falhou') && <button className="btn" onClick={() => reenviar(selItens.filter(i => i.status === 'falhou').map(i => i.id))}><RotateCcw size={13} />Reenviar falhas</button>}
        {selItens.some(i => i.status === 'conferir') && <button className="btn" onClick={() => { setValidar(selItens.filter(i => i.status === 'conferir').map(i => i.id)); setMotivoVal('') }}>Validar com o ciclo</button>}
        <button className="btn" onClick={() => setConf({ titulo: 'Remover da fila', texto: `Remover ${ids.length} item(ns)? Eles não serão enviados.`, rotulo: 'Remover', perigo: true, ok: () => rodar(() => cobrancaApi.cancelar({ ids, motivo: 'removido pelo analista' }), d => `${d.cancelados} removido(s)`) })}><Trash2 size={13} />Remover</button>
        {selItens.some(i => i.status === 'pendente') && <button className="btn g" onClick={() => { const p = selItens.filter(i => i.status === 'pendente').map(i => i.id); aprovar({ ids: p }, p.length) }}><CheckCheck size={14} />Aprovar selecionados</button>}
      </div>}

      {previa && (
        <Modal titulo={previa.enviado ? 'Mensagem enviada' : 'Prévia da mensagem'} onClose={() => setPrevia(null)} largo>
          <p className="text-xs text-gray-500">Para: {previa.para}</p>
          {previa.anexo && <p className="text-xs text-green-700 mt-1">Anexo: {previa.anexo}</p>}
          {previa.sem_boleto && <p className="text-xs bg-amber-50 text-amber-800 rounded px-2 py-1 mt-1">Este e-mail está sem o boleto/link e não será enviado até o boleto ser anexado (aba Boletos Itaú) ou o link existir no Asaas.</p>}
          <p className="text-sm font-medium text-gray-800 mt-1">{previa.assunto}</p>
          {previa.html
            ? <iframe title="Prévia do e-mail" sandbox="" srcDoc={previa.html} style={{ width: '100%', height: '60vh', border: '1px solid #E5E7EB', borderRadius: 10, marginTop: 12, background: '#fff' }} />
            : <pre className="mt-3 text-sm text-gray-700 whitespace-pre-wrap font-sans bg-gray-50 rounded-lg p-3">{previa.corpo}</pre>}
        </Modal>
      )}
      {conf && <Confirmar {...conf} ocupado={ocupado} onClose={() => setConf(null)} onOk={conf.ok} />}
      {validar && (
        <Modal titulo={`Validar ${validar.length} item(ns) com divergência do ciclo`} onClose={() => setValidar(null)}>
          <p className="text-sm text-gray-600">Você confirma que conferiu e que estes boletos podem ser cobrados mesmo sem bater com o ciclo. A validação fica registrada com o seu nome e vale só para o valor atual de cada boleto: se o valor mudar, volta para conferência.</p>
          <textarea rows={3} value={motivoVal} onChange={e => setMotivoVal(e.target.value)} placeholder="Motivo (ex.: renegociação de outubro, parcela 2/3 com arredondamento)" className="w-full border border-gray-200 rounded-lg p-2 text-sm mt-3" />
          <div className="flex justify-end gap-2 mt-4">
            <button onClick={() => setValidar(null)} className="text-sm px-3 py-1.5 rounded-lg border border-gray-200">Cancelar</button>
            <button disabled={ocupado || motivoVal.trim().length < 5} onClick={() => rodar(() => cobrancaApi.validarCiclo({ ids: validar, motivo: motivoVal.trim() }), d => `${d.validados} validado(s) — agora em “Prontos”`).then(() => setValidar(null))}
              className="text-sm px-3 py-1.5 rounded-lg bg-orange-600 text-white disabled:opacity-50">Validar</button>
          </div>
        </Modal>
      )}
      {pausar && (
        <Modal titulo={`Pausar ${pausar.nome}`} onClose={() => setPausar(null)}>
          <p className="text-sm text-gray-600">O cliente sai da régua e os itens pendentes dele são removidos. Você pode retomar na aba Pausas.</p>
          <input value={motivo} onChange={e => setMotivo(e.target.value)} placeholder="Motivo (ex.: promessa de pagamento até 30/10)" className="w-full border border-gray-200 rounded-lg p-2 text-sm mt-3" />
          <div className="flex justify-end gap-2 mt-4">
            <button onClick={() => setPausar(null)} className="text-sm px-3 py-1.5 rounded-lg border border-gray-200">Cancelar</button>
            <button onClick={() => rodar(() => cobrancaApi.criarPausa({ id_smart: pausar.id_smart, motivo }), d => `Cliente pausado (${d.itens_cancelados} item(ns) removido(s))`).then(() => setPausar(null))} className="text-sm px-3 py-1.5 rounded-lg bg-green-600 text-white">Pausar cliente</button>
          </div>
        </Modal>
      )}
    </div>
  )
}
