import { useEffect, useMemo, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import { cobrancaApi } from '../../services/api'
import { carteiraQuery } from '../../prefetch'

// Carteira (Cobrança v2 — protótipo aprovado pelo Diego em 04/12/2026, docs/COBRANCA_V2.md).
// Tudo o que está para receber: Asaas (API) + Itaú (planilha do Painel), boletos de ciclo e avulsas.
// "Gerar e-mails" só coloca na Fila de envios, aguardando aprovação — nada sai daqui.

const MESES = ['', 'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro']
const brl = v => (v ?? 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
const dt = iso => new Date(iso + 'T12:00:00')
const fmtD = iso => (iso ? dt(iso).toLocaleDateString('pt-BR') : '—')
const nomeCiclo = rot => { const [m, a] = (rot || '').split('/'); return m ? `${MESES[+m]}/${a}` : '—' }
const fmtDoc = d => (d || '').length === 14 ? d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5')
  : (d || '').length === 11 ? d.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4') : d
const quando = iso => {
  if (!iso) return 'nunca'
  const h = (Date.now() - new Date(iso).getTime()) / 36e5
  if (h < 1) return `há ${Math.max(1, Math.round(h * 60))} min`
  if (h < 48) return `há ${Math.round(h)} h`
  return new Date(iso).toLocaleDateString('pt-BR')
}
const aberto = r => ['avencer', 'hoje', 'vencido'].includes(r.sit)
const agingDe = r => { if (r.sit !== 'vencido') return ''; const d = -r.dias; return d <= 7 ? '1-7' : d <= 15 ? '8-15' : d <= 30 ? '16-30' : '30+' }
const soma = a => a.reduce((s, r) => s + r.val, 0)
const nCli = a => new Set(a.map(r => r.doc)).size

const ICO = {
  tot: <><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M3 10h18M8 15h5" /></>,
  av: <><rect x="4" y="5" width="16" height="15" rx="2" /><path d="M4 10h16M9 3v4M15 3v4" /></>,
  hj: <><rect x="4" y="5" width="16" height="15" rx="2" /><path d="M4 10h16M9 3v4M15 3v4" /><circle cx="12" cy="15" r="1.6" fill="currentColor" /></>,
  ve: <><path d="M12 3l9 16H3z" /><path d="M12 10v4M12 17h.01" /></>,
  pg: <><circle cx="12" cy="12" r="9" /><path d="M8 12l3 3 5-6" /></>,
}
const Svg = ({ children, className }) => <svg className={className} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24">{children}</svg>
const LBL = {
  ciclo: <><path d="M4 12a8 8 0 0 1 14-5.3L20 9M20 4v5h-5M20 12a8 8 0 0 1-14 5.3L4 15M4 20v-5h5" /></>,
  sit: <><circle cx="12" cy="12" r="9" /><path d="M8 12l3 3 5-6" /></>,
  banco: <><path d="M3 10l9-6 9 6M5 10v8M9 10v8M15 10v8M19 10v8M3 20h18" /></>,
  venc: <><rect x="4" y="5" width="16" height="15" rx="2" /><path d="M4 10h16M9 3v4M15 3v4" /></>,
  busca: <><circle cx="11" cy="11" r="7" /><path d="M21 21l-4.3-4.3" /></>,
}

const MSGS = [
  ['auto', 'Automático pela situação', 'Cada boleto recebe a mensagem que combina com ele: a vencer → Lembrete, vence hoje → Vencimento, vencido → Em atraso.'],
  ['lancamento', 'Lançamento do ciclo', '1 e-mail por cliente com todos os boletos escolhidos dele (só boletos a vencer).'],
  ['lembrete', 'Lembrete', '“Seu boleto vence em …” — só boletos a vencer.'],
  ['vence_hoje', 'Vencimento', '“Seu boleto vence hoje” — só boletos que vencem hoje.'],
  ['atraso', 'Em atraso', '“Pendência de pagamento — vencido em …” — só boletos vencidos.'],
]

function proximo(r, cli, etapas) {
  if (r.sit === 'pago') return { t: 'Nada — pago', c: 'b-x' }
  if (r.sit === 'semboleto') return { t: 'Emitir boleto', c: 'b-o' }
  if (r.neg) return { t: 'Em negativação — fora da régua', c: 'b-o' }
  if (cli?.pausado) return { t: 'Pausado na régua', c: 'b-x' }
  if (!cli?.email) return { t: cli?.devolvido ? 'Travado: e-mail devolvido' : 'Travado: sem e-mail', c: 'b-r' }
  if (r.conf) return { t: 'Conferir com o ciclo', c: 'b-o', title: r.conf }
  if (r.b === 'Itaú' && !r.pdf) return { t: 'Travado: falta PDF', c: 'b-r' }
  const o = -r.dias                                     // hoje − vencimento
  const cand = etapas.filter(e => e.ativa && e.email && !['lancamento', 'consentimento', 'tarefa'].includes(e.chave) && e.dias >= o)
    .sort((a, b) => a.dias - b.dias)[0]
  if (!cand) return { t: 'Fora da régua — cobrar manual', c: 'b-o' }
  if (cand.dias === o) return { t: `${cand.nome} hoje`, c: 'b-a' }
  const d = dt(r.v); d.setDate(d.getDate() + cand.dias)
  return { t: `${cand.nome} em ${d.toLocaleDateString('pt-BR')}`, c: 'b-b' }
}

function sitBadge(r, fonte) {
  if (r.sit === 'pago') return <span className="badge b-g" title={fonte}>Pago{r.pg ? ` · ${fmtD(r.pg)}` : ''}</span>
  if (r.sit === 'semboleto') return <span className="badge b-o">Sem boleto emitido</span>
  if (r.sit === 'avencer') return <span className="badge b-b" title={fonte}>Vence em {r.dias} dia{r.dias > 1 ? 's' : ''}</span>
  if (r.sit === 'hoje') return <span className="badge b-a" title={fonte}>Vence hoje</span>
  return <span className="badge b-r" title={fonte}>Vencido há {-r.dias} dia{r.dias < -1 ? 's' : ''}</span>
}

const SITORD = { vencido: 0, hoje: 1, avencer: 2, semboleto: 3, pago: 4 }
const COLS = [
  { k: 'cli', l: 'Cliente', fix: true, v: r => r.n.toLowerCase(), cel: r => <><div className="gs-nome" title={r.n}>{r.n}</div><div className="gs-id">{r.id}</div></> },
  { k: 'tipo', l: 'Tipo', v: r => r.t + (r.c || ''), cel: r => r.t === 'ciclo' ? <span className="badge b-g">{nomeCiclo(r.c).replace(/\/\d{4}$/, '')}</span> : <><span className="badge b-o">Avulsa</span><div className="muted" style={{ maxWidth: 260, whiteSpace: 'normal' }}>{r.d}</div></> },
  { k: 'banco', l: 'Banco', v: r => r.b, cel: r => r.b || <span className="muted">—</span> },
  { k: 'venc', l: 'Vencimento', v: r => r.v || '9999', cel: r => fmtD(r.v) },
  { k: 'valor', l: 'Valor (R$)', r: true, v: r => r.val, cel: r => <b>{brl(r.val)}</b> },
  { k: 'sit', l: 'Situação', v: r => SITORD[r.sit] * 1e5 + (r.dias || 0), cel: (r, x) => sitBadge(r, x.fonte(r)) },
  { k: 'ult', l: 'Última comunicação', v: r => r.u?.em || '', cel: r => r.u ? <span className={`badge ${r.u.etapa.startsWith('Lan') ? 'b-g' : 'b-x'}`} title={r.u.canal === 'whatsapp' ? 'WhatsApp' : 'E-mail'}>{r.u.etapa} · {new Date(r.u.em).toLocaleDateString('pt-BR').slice(0, 5)}</span> : <span className="muted">—</span> },
  { k: 'prox', l: 'Próximo passo', v: (r, x) => x.prox(r).t, cel: (r, x) => { const p = x.prox(r); return <span className={`badge prox ${p.c}`} title={p.title || p.t}>{p.t}</span> } },
  { k: 'contato', l: 'Contato', v: (r, x) => (x.cli(r)?.email ? 1 : 0) + (x.cli(r)?.wa ? 2 : 0), cel: (r, x) => { const c = x.cli(r) || {}; return <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>{c.email ? <span className="badge b-g" title={c.email}>✓ E-mail</span> : <span className="badge b-r" title={c.devolvido ? 'O e-mail do cadastro devolveu: corrija e libere em E-mails devolvidos' : 'Sem e-mail no cadastro: não recebe cobrança'}>{c.devolvido ? 'E-mail devolvido' : 'Sem e-mail'}</span>}{c.wa && <span className="badge b-g" title="Autorizou receber cobrança pelo WhatsApp">✓ WhatsApp</span>}</div> } },
  { k: 'cnpj', l: 'CNPJ/CPF', off: true, v: r => r.doc, cel: r => <span className="mono" style={{ color: 'var(--t2)' }}>{fmtDoc(r.doc)}</span> },
  { k: 'email', l: 'E-mail', off: true, v: (r, x) => x.cli(r)?.email || '', cel: (r, x) => x.cli(r)?.email || <span className="muted">—</span> },
  { k: 'atraso', l: 'Dias de atraso', off: true, r: true, v: r => r.sit === 'vencido' ? -r.dias : -1, cel: r => r.sit === 'vencido' ? -r.dias : <span className="muted">—</span> },
  { k: 'nbol', l: 'Nº do boleto', off: true, v: r => r.nb || '', cel: r => r.nb ? <span className="mono">{r.nb}</span> : '—' },
  { k: 'ciclo', l: 'Ciclo', off: true, v: r => r.c || '', cel: r => r.c ? nomeCiclo(r.c) : '—' },
]
const PADRAO = COLS.map(c => ({ k: c.k, on: !c.off }))
const LS = 'cob_carteira_cols_v1'
const lerCfg = () => { try { const c = JSON.parse(localStorage.getItem(LS)); if (Array.isArray(c) && c.length === COLS.length && c.every(x => COLS.some(y => y.k === x.k))) return c } catch { /* padrão */ } return PADRAO.map(x => ({ ...x })) }

export function Card({ k, icon, titulo, valor, sub, itens, alvo, ativo, onTop, dica }) {
  const [aberta, setAberta] = useState(false)
  return (
    <div className={`kc2 ${k} ${alvo && ativo === alvo ? 'on' : ''}`}>
      <div className="top" onClick={alvo ? onTop : undefined} style={alvo ? undefined : { cursor: 'default' }}>
        <div className="hd"><div className="ic">{icon || <Svg>{ICO[k]}</Svg>}</div><div className="ttl">{titulo}</div>
          <span className={`info ${aberta ? 'open' : ''}`} onClick={e => { e.stopPropagation(); setAberta(!aberta) }} onMouseLeave={() => setAberta(false)}>i
            <span className="tip" onClick={e => e.stopPropagation()}>{dica}</span></span></div>
        <div className="val">{valor}</div><div className="sb">{sub}</div>
      </div>
      {itens && <div className="ls">{itens.map(([l, a, fn, on]) => (
        <div key={l} className={on ? 'on' : ''} onClick={fn || undefined} style={fn ? undefined : { cursor: 'default' }}><span>{l}</span><b>{typeof a === 'string' ? a : brl(soma(a))}</b></div>))}</div>}
    </div>
  )
}

// Filtros extras usados pelos botões da aba Pendências (Parte 2)
export const PEND_TXT = { semEmail: 'Sem e-mail', semPdf: 'Itaú sem PDF', conferir: 'Conferir com o ciclo', v7: 'Vencidos há mais de 7 dias' }
const FILTRO0 = { ciclo: '', sit: 'aberto', banco: '', venc: '', de: '', ate: '', busca: '', aging: '', avb: null, pend: '' }

export default function CarteiraTab({ onChange, preset }) {
  const qc = useQueryClient()
  const { data, isLoading, error } = useQuery(carteiraQuery)   // guarda 30 min; confere de novo a cada visita (staleTime 60s)
  const [f, setF] = useState(() => ({ ...FILTRO0, ...(preset || {}) }))
  const [pag, setPag] = useState(1)
  const [por, setPor] = useState(10)
  const [ord, setOrd] = useState({ k: 'venc', dir: 1 })
  const [cfg, setCfg] = useState(lerCfg)
  const [pop, setPop] = useState(null)
  const [sel, setSel] = useState(() => new Set())
  const [gerar, setGerar] = useState(false)
  const [irPara, setIrPara] = useState('')
  const plusRef = useRef(null)

  useEffect(() => { try { localStorage.setItem(LS, JSON.stringify(cfg)) } catch { /* sem armazenamento */ } }, [cfg])
  useEffect(() => {
    if (!pop) return
    const fechar = () => setPop(null)
    document.addEventListener('click', fechar); window.addEventListener('scroll', fechar, true)
    return () => { document.removeEventListener('click', fechar); window.removeEventListener('scroll', fechar, true) }
  }, [pop])

  const hojeIso = data?.hoje
  const rows = useMemo(() => {
    if (!data) return []
    const h = dt(data.hoje)
    return data.linhas.map(r => {
      const dias = r.v ? Math.round((dt(r.v) - h) / 864e5) : null
      const sit = r.s === 'pago' ? 'pago' : r.s === 'semboleto' ? 'semboleto' : dias > 0 ? 'avencer' : dias === 0 ? 'hoje' : 'vencido'
      return { ...r, dias, sit }
    })
  }, [data])
  const ciclos = data?.ciclos || []
  const cicloSel = ciclos.some(c => c.rot === f.ciclo)
  // Filtro Ciclo já abre no ciclo atual (o mais recente aprovado/fechado — vem primeiro da API). Pedido do Diego 05/12.
  // Só na primeira carga e quando ninguém escolheu ciclo (ex.: atalho das Pendências mantém o filtro dele).
  const cicloAuto = useRef(!!preset?.ciclo)
  const cicloAtual = ciclos[0]?.rot || ''
  useEffect(() => {
    if (cicloAuto.current || !cicloAtual) return
    cicloAuto.current = true
    setF(x => (x.ciclo ? x : { ...x, ciclo: cicloAtual }))
  }, [cicloAtual])
  const cli = r => data?.clientes?.[r.id || r.doc]
  const etapas = data?.etapas || []
  const fr = data?.frescor || {}
  const fonteTxt = `Asaas: atualizado pela API ${quando(fr.asaas_em)}. Itaú: planilha do Painel ${fr.itau_em ? 'de ' + new Date(fr.itau_em).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '—'}.`
  const ctx = { cli, prox: r => proximo(r, cli(r), etapas), fonte: r => r.b === 'Itaú' ? 'Conforme a planilha do Itaú subida no Painel' : 'Conforme o Asaas (API)' }

  const set = (patch) => { setF(x => ({ ...x, ...patch })); setPag(1) }
  const filtrados = useMemo(() => {
    const q = f.busca.trim().toLowerCase(), qd = q.replace(/\D/g, '')
    const de = f.de ? f.de : null, ate = f.ate ? f.ate : null
    const mesAtual = hojeIso?.slice(0, 7)
    return rows.filter(r => {
      if (f.ciclo === 'Avulsa' && r.t !== 'avulsa') return false
      if (f.ciclo === 'CICLOS' && r.t !== 'ciclo') return false
      if (f.ciclo && f.ciclo !== 'Avulsa' && f.ciclo !== 'CICLOS' && (r.t !== 'ciclo' || r.c !== f.ciclo)) return false
      if (!cicloSel && r.sit === 'semboleto' && f.sit !== 'semboleto') return false
      if (f.avb && !(r.sit === 'avencer' && r.dias >= f.avb[0] && r.dias <= f.avb[1])) return false
      if (f.sit === 'aberto' && !aberto(r)) return false
      if (f.sit && f.sit !== 'aberto' && r.sit !== f.sit) return false
      if (f.banco && r.b !== f.banco) return false
      if (f.pend === 'semEmail' && cli(r)?.email) return false
      if (f.pend === 'semPdf' && !(r.b === 'Itaú' && !r.pdf)) return false
      if (f.pend === 'conferir' && !r.conf) return false
      if (f.pend === 'v7' && !(r.sit === 'vencido' && r.dias < -7)) return false
      if (f.aging && agingDe(r) !== f.aging) return false
      if (q && !(r.n.toLowerCase().includes(q) || (qd && r.doc.includes(qd)) || (r.nb || '').toLowerCase().includes(q))) return false
      if (f.venc) {
        if (!r.v) return false
        if (f.venc === 'hoje' && r.dias !== 0) return false
        if ((f.venc === '7' || f.venc === '30') && !(r.dias >= 0 && r.dias <= +f.venc)) return false
        if (f.venc === 'mes' && r.v.slice(0, 7) !== mesAtual) return false
        if (f.venc === 'per' && ((de && r.v < de) || (ate && r.v > ate))) return false
      }
      return true
    })
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, f, cicloSel, hojeIso, data])

  const vis = cfg.filter(x => x.on).map(x => COLS.find(c => c.k === x.k))
  const ordenados = useMemo(() => {
    const c = COLS.find(x => x.k === ord.k) || COLS[3]
    return [...filtrados].sort((a, b) => { const p = c.v(a, ctx), q = c.v(b, ctx); return (p < q ? -1 : p > q ? 1 : 0) * ord.dir })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filtrados, ord, data])
  const nPag = Math.max(1, Math.ceil(ordenados.length / por))
  const pagina = Math.min(pag, nPag)
  const ini = (pagina - 1) * por
  const linhas = ordenados.slice(ini, ini + por)
  const selecionaveis = ordenados.filter(r => aberto(r) && !r.neg)

  if (isLoading) return <div className="card" style={{ padding: 40, textAlign: 'center' }}><span className="muted">Carregando a carteira…</span></div>
  if (error) return <div className="card" style={{ padding: 40, textAlign: 'center', color: 'var(--red)' }}>Não foi possível carregar a carteira: {error.response?.data?.detail || error.message}</div>

  // ── cartões ──
  const ativo = f.aging ? 'ag:' + f.aging : (f.sit && f.sit !== 'aberto' ? 'sit:' + f.sit : '')
  const seg = alvo => {
    const [t, v] = alvo.split(':')
    if (ativo === alvo && !f.avb) return set({ aging: '', sit: 'aberto', avb: null })
    if (t === 'ag') set({ aging: v, sit: 'vencido', avb: null }); else set({ aging: '', sit: v, avb: null })
  }
  const sub = (sit, extra = {}) => {
    const base = { aging: '', avb: null, banco: '', venc: '', sit, ciclo: cicloSel ? f.ciclo : '' }
    if (extra.aging) { base.aging = extra.aging; base.sit = 'vencido' }
    set({ ...base, ...extra, ...(extra.aging ? { sit: 'vencido' } : {}) })
  }
  const dividir = (a, sit) => [['Asaas', a.filter(r => r.b === 'Asaas'), () => sub(sit, { banco: 'Asaas' }), f.banco === 'Asaas' && f.sit === sit],
    ['Itaú', a.filter(r => r.b === 'Itaú'), () => sub(sit, { banco: 'Itaú' }), f.banco === 'Itaú' && f.sit === sit],
    ['Do ciclo', a.filter(r => r.t === 'ciclo'), () => sub(sit, { ciclo: 'CICLOS' }), f.ciclo === 'CICLOS' && f.sit === sit],
    ['Avulsas', a.filter(r => r.t === 'avulsa'), () => sub(sit, { ciclo: 'Avulsa' }), f.ciclo === 'Avulsa' && f.sit === sit]]
  const FONTE = <><b>De onde vem</b>{fonteTxt}</>
  const DICA = {
    tot: <><b>O que é</b>Tudo o que ainda não foi pago: boletos do ciclo e faturas avulsas (SMS, equipamentos, placas), do Asaas e do Itaú.{FONTE}<b>Dica</b>Clique em Asaas, Itaú, Do ciclo ou Avulsas para ver só essa parte.</>,
    av: <><b>O que é</b>Boletos em aberto que vencem depois de hoje.{FONTE}<b>Dica</b>“Até 7 dias” é o que vai receber Lembrete e Vencimento nesta semana.</>,
    hj: <><b>O que é</b>Boletos que vencem hoje e ainda não foram pagos.{FONTE}<b>Dica</b>São os que recebem o e-mail de Vencimento hoje.</>,
    ve: <><b>O que é</b>Boletos que passaram do vencimento e ainda não foram pagos, separados por dias de atraso.{FONTE}<b>Dica</b>Acima de 7 dias já passou de todas as etapas da régua: cobrança manual ou e-mail pela Carteira.</>,
    pg: <><b>O que é</b>Boletos do ciclo já pagos.{FONTE}</>,
    fat: <><b>O que é</b>Tudo o que foi faturado no ciclo escolhido: clientes com boleto (Asaas ou Itaú) e os que ainda estão sem boleto emitido.{FONTE}</>,
  }
  let cards
  if (!cicloSel) {
    const base = rows.filter(aberto).filter(r => f.ciclo !== 'Avulsa' || r.t === 'avulsa').filter(r => f.ciclo !== 'CICLOS' || r.t === 'ciclo')
    const av = base.filter(r => r.sit === 'avencer'), hj = base.filter(r => r.sit === 'hoje'), ve = base.filter(r => r.sit === 'vencido')
    const faixa = (a, b) => av.filter(r => r.dias >= a && r.dias <= b)
    const avOn = x => !!f.avb && f.avb[0] === x
    cards = <>
      <Card k="tot" titulo="Em Aberto" valor={brl(soma(base))} sub={`${base.length} boletos · ${nCli(base)} clientes`} itens={dividir(base, 'aberto')} dica={DICA.tot} ativo={ativo} />
      <Card k="av" titulo="A Vencer" valor={brl(soma(av))} sub={`${av.length} boletos`} alvo="sit:avencer" ativo={ativo} onTop={() => seg('sit:avencer')} dica={DICA.av}
        itens={[['Até 7 dias', faixa(1, 7), () => sub('avencer', { avb: [1, 7] }), avOn(1)], ['8–15 dias', faixa(8, 15), () => sub('avencer', { avb: [8, 15] }), avOn(8)],
          ['16–30 dias', faixa(16, 30), () => sub('avencer', { avb: [16, 30] }), avOn(16)], ['+30 dias', faixa(31, 99999), () => sub('avencer', { avb: [31, 99999] }), avOn(31)]]} />
      <Card k="hj" titulo="Vence Hoje" valor={brl(soma(hj))} sub={`${hj.length} boletos`} alvo="sit:hoje" ativo={ativo} onTop={() => seg('sit:hoje')} dica={DICA.hj} itens={dividir(hj, 'hoje')} />
      <Card k="ve" titulo="Vencidos" valor={brl(soma(ve))} sub={`${ve.length} boletos · ${nCli(ve)} clientes`} alvo="sit:vencido" ativo={ativo} onTop={() => seg('sit:vencido')} dica={DICA.ve}
        itens={[['1 – 7 dias', '1-7'], ['8 – 15 dias', '8-15'], ['16 – 30 dias', '16-30'], ['+ 30 dias', '30+']].map(([l, k]) => [l, ve.filter(r => agingDe(r) === k), () => sub('vencido', { aging: k }), f.aging === k])} />
    </>
  } else {
    const ci = rows.filter(r => r.t === 'ciclo' && r.c === f.ciclo)
    const pg = ci.filter(r => r.sit === 'pago'), av = ci.filter(r => r.sit === 'avencer' || r.sit === 'hoje'), ve = ci.filter(r => r.sit === 'vencido'), sb = ci.filter(r => r.sit === 'semboleto')
    const porBanco = (a, sit) => [['Asaas', a.filter(r => r.b === 'Asaas'), () => sub(sit, { banco: 'Asaas' }), f.banco === 'Asaas' && f.sit === sit],
      ['Itaú', a.filter(r => r.b === 'Itaú'), () => sub(sit, { banco: 'Itaú' }), f.banco === 'Itaú' && f.sit === sit]]
    cards = <>
      <Card k="tot" titulo={'Faturado · ' + nomeCiclo(f.ciclo).replace(/\/(\d{2})(\d{2})$/, '/$2')} valor={brl(soma(ci))} sub={`${nCli(ci)} clientes`} dica={DICA.fat} ativo={ativo}
        itens={[['Com boleto', ci.filter(r => r.sit !== 'semboleto'), () => sub(''), false], ['Sem boleto', sb, () => sub('semboleto'), f.sit === 'semboleto'], ...porBanco(ci, '')]} />
      <Card k="pg" titulo="Pago" valor={brl(soma(pg))} sub={`${pg.length} boletos`} alvo="sit:pago" ativo={ativo} onTop={() => seg('sit:pago')} dica={DICA.pg}
        itens={[...porBanco(pg, 'pago'), ['Clientes que pagaram', String(nCli(pg)), null, false], ['% do faturado', Math.round(100 * soma(pg) / (soma(ci) || 1)) + '%', null, false]]} />
      <Card k="av" titulo="A Vencer" valor={brl(soma(av))} sub={`${av.length} boletos`} alvo="sit:avencer" ativo={ativo} onTop={() => seg('sit:avencer')} dica={DICA.av}
        itens={[['Vence hoje', av.filter(r => r.dias === 0), () => sub('hoje'), f.sit === 'hoje'], ['Até 7 dias', av.filter(r => r.dias >= 1 && r.dias <= 7), () => sub('avencer', { avb: [1, 7] }), !!f.avb && f.avb[0] === 1],
          ['8–15 dias', av.filter(r => r.dias >= 8 && r.dias <= 15), () => sub('avencer', { avb: [8, 15] }), !!f.avb && f.avb[0] === 8], ['+15 dias', av.filter(r => r.dias > 15), () => sub('avencer', { avb: [16, 99999] }), !!f.avb && f.avb[0] === 16]]} />
      <Card k="ve" titulo="Vencido" valor={brl(soma(ve))} sub={`${ve.length} boletos`} alvo="sit:vencido" ativo={ativo} onTop={() => seg('sit:vencido')} dica={DICA.ve}
        itens={[['1–7 dias', '1-7'], ['8–15 dias', '8-15'], ['16–30 dias', '16-30'], ['+30 dias', '30+']].map(([l, k]) => [l, ve.filter(r => agingDe(r) === k), () => sub('vencido', { aging: k }), f.aging === k])} />
    </>
  }

  // ── tags ──
  const optTxt = { sit: { aberto: 'Em aberto', avencer: 'A vencer', hoje: 'Vence hoje', vencido: 'Vencidos', pago: 'Pagos', semboleto: 'Sem boleto emitido', '': 'Todas' },
    venc: { hoje: 'Hoje', 7: 'Próximos 7 dias', 30: 'Próximos 30 dias', mes: 'Este mês', per: 'Período' } }
  const cicloTxt = f.ciclo === 'CICLOS' ? 'Só boletos de ciclo' : f.ciclo === 'Avulsa' ? 'Avulsas' : nomeCiclo(f.ciclo)
  const tags = []
  // o ciclo atual é o padrão: só vira etiqueta quando a pessoa escolhe outro (o × volta para o ciclo atual)
  if (cicloAtual && f.ciclo !== cicloAtual) tags.push(['Ciclo: ' + (f.ciclo ? cicloTxt : 'Todos (ciclos e avulsas)'), () => set({ ciclo: cicloAtual })])
  else if (!cicloAtual && f.ciclo) tags.push(['Ciclo: ' + cicloTxt, () => set({ ciclo: '' })])
  if (f.sit !== 'aberto') tags.push(['Situação: ' + optTxt.sit[f.sit], () => set({ sit: 'aberto', aging: '' })])
  if (f.avb) tags.push(['A vencer: ' + (f.avb[1] > 900 ? `mais de ${f.avb[0] - 1} dias` : `${f.avb[0]}–${f.avb[1]} dias`), () => set({ avb: null })])
  if (f.aging) tags.push(['Atraso: ' + f.aging.replace('30+', 'mais de 30') + ' dias', () => set({ aging: '' })])
  if (f.banco) tags.push(['Banco: ' + f.banco, () => set({ banco: '' })])
  if (f.venc) tags.push(['Vencimento: ' + optTxt.venc[f.venc] + (f.venc === 'per' && (f.de || f.ate) ? ` ${f.de ? fmtD(f.de) : '…'} a ${f.ate ? fmtD(f.ate) : '…'}` : ''), () => set({ venc: '', de: '', ate: '' })])
  if (f.pend) tags.push(['Pendência: ' + PEND_TXT[f.pend], () => set({ pend: '' })])
  if (f.busca) tags.push(['Busca: ' + f.busca, () => set({ busca: '' })])

  // ── seleção ──
  const tg = (ref, on) => setSel(s => { const n = new Set(s); on ? n.add(ref) : n.delete(ref); return n })
  const todosSel = selecionaveis.length > 0 && selecionaveis.every(r => sel.has(r.ref))
  const selRows = rows.filter(r => sel.has(r.ref))
  const ordenarPor = k => { setOrd(o => o.k === k ? { k, dir: -o.dir } : { k, dir: 1 }); setPag(1) }
  const nums = []
  for (let i = 1; i <= nPag; i++) if (i === 1 || i === nPag || Math.abs(i - pagina) <= 1) nums.push(i); else if (nums[nums.length - 1] !== '…') nums.push('…')
  const irPag = () => { const n = parseInt(irPara, 10); if (n >= 1) setPag(Math.min(n, nPag)); setIrPara('') }

  return (
    <div className="carteira">
      <div className="kc">{cards}</div>

      <div className="fbar">
        <div className="frow">
          <div className="fld ciclo"><label><Svg className="i">{LBL.ciclo}</Svg>Ciclo</label>
            <select value={f.ciclo} onChange={e => set({ ciclo: e.target.value, sit: f.sit === 'semboleto' && !ciclos.some(c => c.rot === e.target.value) ? 'aberto' : f.sit })}>
              <option value="">Todos (ciclos e avulsas)</option><option value="CICLOS">Só boletos de ciclo</option>
              {ciclos.map(c => <option key={c.rot} value={c.rot}>{c.nome}</option>)}
              <option value="Avulsa">Avulsas (SMS, equipamentos, placas…)</option>
            </select></div>
          <div className="fld"><label><Svg className="i">{LBL.sit}</Svg>Situação</label>
            <select value={f.sit} onChange={e => set({ sit: e.target.value, aging: '', avb: null })}>
              <option value="aberto">Em aberto</option><option value="avencer">A vencer</option><option value="hoje">Vence hoje</option><option value="vencido">Vencidos</option>
              <option value="pago">Pagos</option>{cicloSel && <option value="semboleto">Sem boleto emitido</option>}<option value="">Todas</option>
            </select></div>
          <div className="fld"><label><Svg className="i">{LBL.banco}</Svg>Banco</label>
            <select value={f.banco} onChange={e => set({ banco: e.target.value })}><option value="">Asaas e Itaú</option><option>Asaas</option><option>Itaú</option></select></div>
          <div className="fld"><label><Svg className="i">{LBL.venc}</Svg>Vencimento</label>
            <select value={f.venc} onChange={e => set({ venc: e.target.value })}><option value="">Qualquer data</option><option value="hoje">Hoje</option><option value="7">Próximos 7 dias</option>
              <option value="30">Próximos 30 dias</option><option value="mes">Este mês</option><option value="per">Escolher período…</option></select></div>
          <div className="fld"><label><Svg className="i">{LBL.busca}</Svg>Buscar</label>
            <input type="text" value={f.busca} placeholder="Cliente, CNPJ ou nº do boleto" onChange={e => set({ busca: e.target.value })} /></div>
          {f.venc === 'per' && <div className="fld perbox"><label>De — até</label><div style={{ display: 'flex', gap: 6 }}>
            <input type="date" value={f.de} onChange={e => set({ de: e.target.value })} /><input type="date" value={f.ate} onChange={e => set({ ate: e.target.value })} /></div></div>}
        </div>
        <div className="tags">
          {tags.length ? <>{tags.map(([l, fn]) => <span key={l} className="tag">{l}<button onClick={fn}>×</button></span>)}
            <button className="btn link" onClick={() => { setF({ ...FILTRO0, ciclo: cicloAtual }); setPag(1) }}>limpar filtros</button></> : <span className="muted">{f.ciclo && f.ciclo === cicloAtual ? `Mostrando o ciclo atual (${nomeCiclo(f.ciclo)}) · em aberto.` : 'Mostrando tudo o que está em aberto.'}</span>}
        </div>
      </div>

      <div className="tbl"><table>
        <thead><tr>
          <th className="c"><input type="checkbox" checked={todosSel} disabled={!selecionaveis.length} title="Selecionar todos os boletos em aberto do filtro"
            onChange={e => setSel(s => { const n = new Set(s); selecionaveis.forEach(r => e.target.checked ? n.add(r.ref) : n.delete(r.ref)); return n })} /></th>
          {vis.map(c => { const on = ord.k === c.k; return <th key={c.k} className={`sortable ${on ? 'sorted' : ''} ${c.r ? 'r' : ''} ${c.l === 'Cliente' ? 'l' : ''}`} onClick={() => ordenarPor(c.k)} title="Ordenar">{c.l}<span className="si">{on ? (ord.dir > 0 ? '↑' : '↓') : '↑↓'}</span></th> })}
          <th className="plus"><button ref={plusRef} className="plusbtn" title="Personalizar colunas" onClick={e => {
            e.stopPropagation(); if (pop) return setPop(null)
            const b = plusRef.current.getBoundingClientRect(); setPop({ top: b.bottom + 8, left: Math.max(8, b.right - 290) })
          }}>+</button></th>
        </tr></thead>
        <tbody className="cart-rows">
          {linhas.map(r => {
            const pode = aberto(r) && !r.neg
            return <tr key={r.ref}><td className="c"><input type="checkbox" disabled={!pode} checked={sel.has(r.ref)} onChange={e => tg(r.ref, e.target.checked)}
              title={pode ? '' : r.neg ? 'Em negativação: fora da régua' : 'Só boletos em aberto podem receber e-mail'} /></td>
              {vis.map(c => <td key={c.k} className={c.r ? 'r' : ''}>{c.cel(r, ctx)}</td>)}<td className="plus" /></tr>
          })}
          {!linhas.length && <tr><td colSpan={vis.length + 2} className="c muted" style={{ padding: 30 }}>Nada com esses filtros.</td></tr>}
        </tbody>
      </table></div>
      {pop && <ColPop pos={pop} cfg={cfg} setCfg={setCfg} />}

      <div className="pager">
        <div className="pp"><select value={por} onChange={e => { setPor(+e.target.value); setPag(1) }}>{[10, 25, 50, 100].map(n => <option key={n}>{n}</option>)}</select> Registros por página</div>
        <div><div className="pgs">
          <button disabled={pagina === 1} onClick={() => setPag(pagina - 1)}>‹ Anterior</button>
          {nums.map((n, i) => n === '…' ? <span key={'s' + i}>…</span> : <button key={n} className={n === pagina ? 'on' : ''} onClick={() => setPag(n)}>{n}</button>)}
          <button disabled={pagina === nPag} onClick={() => setPag(pagina + 1)}>Próximo ›</button>
        </div><div className="info">{ordenados.length ? `Mostrando ${ini + 1} – ${ini + linhas.length} de ${ordenados.length} registros · ${brl(soma(ordenados))}` : 'Nenhum registro'}</div></div>
        <div className="go">Ir para página <span className="go-box"><input type="number" min="1" max={nPag} value={irPara} onChange={e => setIrPara(e.target.value)} onKeyDown={e => e.key === 'Enter' && irPag()} /><button onClick={irPag}>Ok</button></span></div>
      </div>

      {sel.size > 0 && <div className="actionbar">
        <span><b>{sel.size}</b> boleto(s) selecionado(s) · {brl(soma(selRows))} · {nCli(selRows)} cliente(s)</span>
        <button className="btn" style={{ marginLeft: 'auto' }} onClick={() => setSel(new Set())}>Limpar seleção</button>
        <button className="btn g" onClick={() => setGerar(true)}>✉️ Gerar e-mails para a fila</button>
      </div>}

      {gerar && <GerarModal sel={selRows} cli={cli} onClose={() => setGerar(false)} onOk={() => {
        setGerar(false); setSel(new Set())
        qc.invalidateQueries({ queryKey: ['cobranca-envios'] }); onChange?.()
      }} />}
    </div>
  )
}

function ColPop({ pos, cfg, setCfg }) {
  const [de, setDe] = useState(null)
  const n = cfg.filter(x => x.on).length
  return (
    <div className="colpop" style={{ top: pos.top, left: pos.left }} onClick={e => e.stopPropagation()}>
      <h4>Personalizar colunas</h4>
      <div className="cnt"><b>{n}/{COLS.length}</b> colunas selecionadas<div className="muted" style={{ marginTop: 2 }}>arraste ⋮⋮ para mudar a ordem</div></div>
      <ul>{cfg.map((x, i) => {
        const c = COLS.find(y => y.k === x.k)
        return <li key={x.k} draggable={!c.fix} className={`${c.fix ? 'fix' : ''} ${de === i ? 'drag' : ''}`}
          onDragStart={() => setDe(i)} onDragEnd={() => setDe(null)} onDragOver={e => e.preventDefault()}
          onDrop={e => { e.preventDefault(); if (de === null || de === i || i === 0) return; const nv = [...cfg]; const [m] = nv.splice(de, 1); nv.splice(i, 0, m); setCfg(nv); setDe(null) }}>
          <span className="hnd">⋮⋮</span><input type="checkbox" checked={x.on} disabled={c.fix} onChange={e => setCfg(cfg.map((y, j) => j === i ? { ...y, on: e.target.checked } : y))} />{c.l}</li>
      })}</ul>
      <div className="rst"><button onClick={() => setCfg(PADRAO.map(x => ({ ...x })))}>↺ Restaurar padrão</button></div>
    </div>
  )
}

function GerarModal({ sel, cli, onClose, onOk }) {
  const [msg, setMsg] = useState('auto')
  const clis = useMemo(() => [...new Map(sel.map(r => [r.id, r.n])).entries()], [sel])
  const [quem, setQuem] = useState(clis[0]?.[0])
  const [enviando, setEnviando] = useState(false)
  const refs = sel.map(r => r.ref)
  const { data: pv, isFetching } = useQuery({
    queryKey: ['cobranca-carteira-previa', msg, quem, refs.join(',')],
    queryFn: () => cobrancaApi.carteiraPrevia({ refs: sel.filter(r => r.id === quem).map(r => r.ref), mensagem: msg, id_smart: quem }).then(x => x.data),
    enabled: !!quem, staleTime: 60000,
  })
  const semE = sel.filter(r => !cli(r)?.email).length, semP = sel.filter(r => r.b === 'Itaú' && !r.pdf).length, conf = sel.filter(r => r.conf).length
  const fora = msg === 'auto' ? 0 : sel.filter(r => (msg === 'lembrete' && r.dias <= 0) || (msg === 'vence_hoje' && r.dias !== 0) || (msg === 'atraso' && r.dias >= 0) || (msg === 'lancamento' && r.dias < 0)).length
  const colocar = async () => {
    setEnviando(true)
    try {
      const { data } = await cobrancaApi.carteiraGerar({ refs, mensagem: msg })
      const partes = [`${data.criados} item(ns) na Fila de envios`]
      if (data.travados) partes.push(`${data.travados} travado(s) com o motivo`)
      if (data.repetidos) partes.push(`${data.repetidos} já estava(m) na fila hoje`)
      toast.success(partes.join(' · '), { duration: 6000 })
      if (data.recusados?.length) toast.error(`${data.recusados.length} não entrou(aram): ${[...new Set(data.recusados.map(x => x.motivo))].join('; ')}`, { duration: 9000 })
      onOk()
    } catch (e) { toast.error(e.response?.data?.detail || 'Erro ao gerar os e-mails') }
    finally { setEnviando(false) }
  }
  return (
    <div className="modal-bg" style={{ display: 'flex' }} onClick={onClose}>
      <div className="modal" onClick={e => e.stopPropagation()}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}><h2 style={{ margin: 0, fontSize: 18 }}>Gerar e-mails</h2><button className="btn link" onClick={onClose}>fechar</button></div>
        <p className="sub">{sel.length} boleto(s) de {clis.length} cliente(s) · {brl(soma(sel))}</p>
        <div className="mgrid">
          <div>
            <div className="k-l">Qual mensagem?</div>
            {MSGS.map(([k, n, d]) => <label key={k} className={`opt ${msg === k ? 'on' : ''}`} onClick={() => setMsg(k)}><input type="radio" readOnly checked={msg === k} /><div><b>{n}</b><div className="muted">{d}</div></div></label>)}
            <div className="note">Vai para a <b>Fila de envios</b> aguardando aprovação — nada sai sozinho.
              {(semE || semP || conf) ? <><br />⚠️ {[semE && `${semE} sem e-mail`, semP && `${semP} sem PDF do Itaú`, conf && `${conf} para conferir com o ciclo`].filter(Boolean).join(', ')}: entram como <b>travados</b>, com o motivo.</> : null}
              {fora ? <><br />⚠️ {fora} boleto(s) não combinam com esta mensagem e <b>não entram</b>.</> : null}</div>
          </div>
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <div className="k-l">Prévia do e-mail</div>
              <select value={quem} onChange={e => setQuem(e.target.value)} style={{ minWidth: 0, maxWidth: 280 }}>{clis.map(([id, n]) => <option key={id} value={id}>Ver como fica para: {n}</option>)}</select>
            </div>
            <div className="muted" style={{ margin: '8px 0', fontSize: 12.5 }}>
              {pv?.erro ? <span style={{ color: 'var(--red)' }}>{pv.erro}</span> : pv ? <><b>Para:</b> {pv.para || <span style={{ color: 'var(--red)' }}>sem e-mail — não será enviado</span>} · <b>Mensagem:</b> {pv.mensagem}<br /><b>Assunto:</b> {pv.assunto}</> : 'Montando a prévia…'}
            </div>
            {pv?.html ? <iframe title="Prévia do e-mail" className="mailframe" sandbox="" srcDoc={pv.html} style={{ opacity: isFetching ? 0.5 : 1 }} />
              : <div className="mailframe" style={{ display: 'grid', placeItems: 'center' }}><span className="muted">{isFetching ? 'Montando a prévia…' : 'Sem prévia'}</span></div>}
          </div>
        </div>
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 16 }}>
          <button className="btn" onClick={onClose}>Cancelar</button>
          <button className="btn g" disabled={enviando} onClick={colocar}>{enviando ? 'Aguarde…' : 'Colocar na fila'}</button>
        </div>
      </div>
    </div>
  )
}
