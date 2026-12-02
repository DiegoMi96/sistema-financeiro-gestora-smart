import { useState, useEffect } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { billingApi } from '../../services/api'
import { useAuth } from '../../contexts/AuthContext'
import toast from 'react-hot-toast'
import { ArrowLeft, Download, CheckCircle, Search, ChevronRight, FileText, FileDown, Table, DollarSign, Hash, Layers, BadgeCheck, Zap, TrendingUp, AlertCircle, MessageSquare, Truck, Bell, Wallet, Loader2, Trash2, Pencil, X } from 'lucide-react'

const fmt  = v  => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(v || 0)
const fmtN = v  => new Intl.NumberFormat('pt-BR').format(v || 0)
const MONTHS_PT = ['','Janeiro','Fevereiro','Março','Abril','Maio','Junho','Julho','Agosto','Setembro','Outubro','Novembro','Dezembro']

const STATUS_LABELS = { rascunho:'Rascunho', revisao:'Em Revisão', aprovado:'Aprovado', fechado:'Fechado' }
const STATUS_ORDER  = ['Ativo','Cancelamento','Frete','Suspenso','Pacote Mensageria','Pré-ativo']

export default function BillingCyclePage() {
  const { cycleId } = useParams()
  const navigate    = useNavigate()
  const qc          = useQueryClient()
  const { can, user } = useAuth()
  const [searchInput, setSearchInput] = useState('')
  const [search, setSearch] = useState('')
  const [page, setPage]     = useState(1)
  const [tab, setTab]       = useState('clients')
  const [sortCol, setSortCol] = useState(null)
  const [sortDir, setSortDir] = useState('asc')

  const { data: cycle, isError: cycleError } = useQuery({
    queryKey: ['cycle', cycleId],
    queryFn: () => billingApi.cycle(+cycleId).then(r => r.data),
    staleTime: 5 * 60 * 1000,
  })

  useEffect(() => {
    const timer = setTimeout(() => { setSearch(searchInput); setPage(1) }, 350)
    return () => clearTimeout(timer)
  }, [searchInput])

  const { data: clients } = useQuery({
    queryKey: ['cycle-clients', cycleId, page, search],
    queryFn: () => billingApi.clients(+cycleId, { page, per_page: 50, search: search || undefined }).then(r => r.data),
    staleTime: 5 * 60 * 1000,
    placeholderData: (previousData) => previousData,
  })

  const { data: breakdown = [] } = useQuery({
    queryKey: ['cycle-breakdown', cycleId],
    queryFn: () => billingApi.breakdown(+cycleId).then(r => r.data),
    staleTime: 10 * 60 * 1000,
    enabled: tab === 'breakdown',
  })

  const { data: adjustments } = useQuery({
    queryKey: ['cycle-adjustments', cycleId],
    queryFn: () => billingApi.adjustments(+cycleId).then(r => r.data),
    staleTime: 2 * 60 * 1000,
    enabled: tab === 'adjustments',
  })

  const [excelStatus, setExcelStatus] = useState(null) // null | 'starting' | 'polling' | 'downloading'
  const [excelTask, setExcelTask] = useState(() => {
    try {
      const s = sessionStorage.getItem(`excel_task_${cycleId}`)
      return s ? JSON.parse(s) : null
    } catch { return null }
  })
  const [remessaModal, setRemessaModal] = useState(false)
  const [remessaLoading, setRemessaLoading] = useState(false)
  const [remessaVencimento, setRemessaVencimento] = useState('')
  const [remessaDescricao, setRemessaDescricao] = useState('')
  const [remessaPlanilha, setRemessaPlanilha] = useState(null)
  const [remessaFormaPgto, setRemessaFormaPgto] = useState('Boleto')
  const [remessaJuros, setRemessaJuros] = useState('1')
  const [remessaMultaValor, setRemessaMultaValor] = useState('2')
  const [remessaMultaTipo, setRemessaMultaTipo] = useState('PORCENTAGEM')

  const approveMutation = useMutation({
    mutationFn: () => billingApi.approveCycle(+cycleId),
    onSuccess: () => {
      toast.success('Ciclo aprovado! Pronto para emissão de cobranças.')
      qc.invalidateQueries({ queryKey: ['cycle', cycleId] })
      qc.invalidateQueries({ queryKey: ['billing-cycles'] })
    },
    onError: e => toast.error(e.response?.data?.detail || 'Erro ao aprovar'),
  })

  // Resume polling if page was refreshed mid-generation
  useEffect(() => {
    if (excelTask && excelStatus === null) setExcelStatus('polling')
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (excelStatus !== 'polling' || !excelTask) return
    let attempts = 0
    const poll = setInterval(async () => {
      attempts++
      if (attempts > 120) {
        clearInterval(poll)
        setExcelStatus(null)
        sessionStorage.removeItem(`excel_task_${cycleId}`)
        setExcelTask(null)
        toast.error('Tempo limite de exportação excedido. Tente novamente.')
        return
      }
      try {
        const r = await billingApi.excelExportStatus(+cycleId, excelTask.task_id)
        if (r.data.status === 'ready') {
          clearInterval(poll)
          setExcelStatus('downloading')
          try {
            const r2 = await billingApi.excelDownloadFile(+cycleId, excelTask.task_id)
            _download(r2.data, excelTask.filename)
            toast.success('Planilha baixada com sucesso!')
          } catch { toast.error('Erro ao baixar planilha') }
          sessionStorage.removeItem(`excel_task_${cycleId}`)
          setExcelTask(null)
          setExcelStatus(null)
        } else if (r.data.status === 'error') {
          clearInterval(poll)
          toast.error('Erro ao gerar planilha no servidor')
          sessionStorage.removeItem(`excel_task_${cycleId}`)
          setExcelTask(null)
          setExcelStatus(null)
        }
      } catch (err) {
        // 403 = task concluída mas user_id não batem (bug de estado legado) — abortar
        if (err?.response?.status === 403 || err?.response?.status === 404) {
          clearInterval(poll)
          sessionStorage.removeItem(`excel_task_${cycleId}`)
          setExcelTask(null)
          setExcelStatus(null)
          toast.error('Exportação expirada ou inválida. Clique em "Excel" para gerar novamente.')
        }
        // outros erros de rede: continua tentando
      }
    }, 5000)
    return () => clearInterval(poll)
  }, [excelStatus, excelTask, cycleId]) // eslint-disable-line react-hooks/exhaustive-deps

  const handleExcel = async () => {
    setExcelStatus('starting')
    try {
      const r = await billingApi.startExcelExport(+cycleId)
      const task = {
        task_id: r.data.task_id,
        filename: `Faturamento_${cycle?.month?.toString().padStart(2,'0')}_${cycle?.year}.xlsx`,
      }
      setExcelTask(task)
      setExcelStatus('polling')
      sessionStorage.setItem(`excel_task_${cycleId}`, JSON.stringify(task))
      toast('Gerando planilha em segundo plano... Será baixada automaticamente quando pronta.', { duration: 6000 })
    } catch {
      toast.error('Erro ao iniciar exportação')
      setExcelStatus(null)
    }
  }

  const openRemessaModal = () => {
    // Pré-preenche descrição padrão
    if (!remessaDescricao && cycle) {
      const MONTHS = ['','Janeiro','Fevereiro','Março','Abril','Maio','Junho','Julho','Agosto','Setembro','Outubro','Novembro','Dezembro']
      setRemessaDescricao(
        `[ Competência ${MONTHS[cycle.month]?.toUpperCase()} ] - Serviço de Valor Adicionado para gestão de Conectividade M2M & IoT — Pode haver valores relacionados a Mensalidades, Taxas de ativação, Cancelamentos, Fretes e Dados adicionais.`
      )
    }
    setRemessaModal(true)
  }

  const handleRemessa = async () => {
    setRemessaLoading(true)
    try {
      const fd = new FormData()
      if (remessaVencimento) fd.append('vencimento_padrao', remessaVencimento)
      fd.append('descricao', remessaDescricao)
      fd.append('forma_pagamento', remessaFormaPgto)
      fd.append('juros', remessaJuros)
      fd.append('multa_valor', remessaMultaValor)
      fd.append('multa_tipo', remessaMultaTipo)
      if (remessaPlanilha) fd.append('planilha', remessaPlanilha)
      const r = await billingApi.exportRemessa(+cycleId, fd)
      _download(r.data, `Remessa_${cycle?.month?.toString().padStart(2,'0')}_${cycle?.year}.xlsx`)
      toast.success('Remessa gerada!')
      setRemessaModal(false)
    } catch { toast.error('Erro ao gerar remessa') }
    finally { setRemessaLoading(false) }
  }

  const handleVencimentos = async () => {
    try {
      const r = await billingApi.exportVencimentos(+cycleId)
      _download(r.data, `Vencimentos_${cycle?.month?.toString().padStart(2,'0')}_${cycle?.year}.xlsx`, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
      toast.success('Planilha de vencimentos gerada!')
    } catch { toast.error('Erro ao gerar vencimentos') }
  }

  if (!cycle) {
    if (cycleError) return (
      <div className="text-gray-500 text-sm p-8">Erro ao carregar ciclo. <button onClick={() => navigate('/faturamento')} className="underline">Voltar</button></div>
    )
    return <div className="text-gray-500 text-sm p-8">Carregando...</div>
  }

  const isAprovado = cycle.status === 'aprovado' || cycle.status === 'fechado'

  return (
    <>
    <div className="space-y-6">
      {/* ── Header ── */}
      <div className="flex flex-col sm:flex-row sm:items-center gap-4">
        <button onClick={() => navigate('/faturamento')} className="p-2 hover:bg-gray-100 rounded-lg">
          <ArrowLeft size={18} className="text-gray-600" />
        </button>
        <div className="flex-1">
          <h1 className="gs-page-title">
            {MONTHS_PT[cycle.month]} {cycle.year}
          </h1>
          <p className="gs-page-sub">
            {fmtN(cycle.total_lines)} linhas · {cycle.total_boletos} boletos
            {cycle.data_inicio && cycle.data_fim && ` · Período: ${cycle.data_inicio.split('-').reverse().join('/')} a ${cycle.data_fim.split('-').reverse().join('/')}`}
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap sm:justify-end">
{can('can_approve_billing') && (
            <button onClick={handleExcel} disabled={excelStatus !== null} className="gs-btn gs-btn-outline gs-btn-sm flex items-center gap-1.5">
              {excelStatus === 'starting'    && <><Loader2 size={14} className="animate-spin" /> Iniciando...</>}
              {excelStatus === 'polling'     && <><Loader2 size={14} className="animate-spin" /> Gerando planilha...</>}
              {excelStatus === 'downloading' && <><Loader2 size={14} className="animate-spin" /> Baixando...</>}
              {!excelStatus                  && <><Download size={14} /> Faturamento Completo</>}
            </button>
          )}
          {can('can_approve_billing') && cycle.status === 'revisao' && (
            <button onClick={() => approveMutation.mutate()} disabled={approveMutation.isPending}
              className="gs-btn gs-btn-green">
              <CheckCircle size={14} />
              {approveMutation.isPending ? 'Aprovando...' : 'Aprovar Ciclo'}
            </button>
          )}
        </div>
      </div>

      {/* ── Banner aprovado ── */}
      {isAprovado && (
        <div className="bg-green-50 border border-green-200 rounded-xl p-4 flex items-center gap-3">
          <CheckCircle size={20} className="text-green-600 flex-shrink-0" />
          <div>
            <p className="text-sm font-semibold text-green-800">
              Ciclo {STATUS_LABELS[cycle.status]} — {MONTHS_PT[cycle.month]} {cycle.year}
            </p>
            <p className="text-xs text-green-600 mt-0.5">
              {cycle.approved_at
                ? `Aprovado em ${new Date(cycle.approved_at).toLocaleDateString('pt-BR')}.`
                : 'Ciclo finalizado.'}{' '}
              Faça a <button onClick={() => setTab('import')} className="underline font-medium hover:text-green-800">Importação e a Remessa Asaas</button> para enviar ao time de cobranças,
              ou o <button onClick={handleExcel} disabled={excelStatus !== null} className="underline font-medium hover:text-green-800 disabled:opacity-50 disabled:cursor-not-allowed">Excel completo</button>.
            </p>
          </div>
        </div>
      )}

      {/* ── Cards de breakdown ── */}
      {(() => {
        const ICON_BG = {
          green: { background: '#F0FDF4', color: '#16A34A' },
          amber: { background: '#FFFBEB', color: '#D97706' },
          red:   { background: '#FEF2F2', color: '#DC2626' },
        }
        const row1 = [
          { label: 'Mensalidade',  val: fmt(cycle.total_mensalidade  ?? 0), Icon: DollarSign,    ic: 'green' },
          { label: 'Ativação',     val: fmt(cycle.total_ativacao     ?? 0), Icon: Zap,           ic: 'amber' },
          { label: 'Excedente',    val: fmt(cycle.total_excedente    ?? 0), Icon: TrendingUp,    ic: 'red'   },
          { label: 'Cancelamento', val: fmt(cycle.total_cancelamento ?? 0), Icon: AlertCircle,   ic: 'red'   },
          { label: 'Multa',        val: fmt(cycle.total_multa        ?? 0), Icon: AlertCircle,   ic: 'red'   },
        ]
        const row2 = [
          { label: 'SMS',         val: fmt(cycle.total_sms        ?? 0), Icon: MessageSquare, ic: 'green' },
          { label: 'Frete',       val: fmt(cycle.total_frete      ?? 0), Icon: Truck,         ic: 'amber' },
          { label: 'Mensageria',  val: fmt(cycle.total_mensageria ?? 0), Icon: Bell,          ic: 'green' },
          { label: 'Total Final', val: fmt(cycle.total_final ?? cycle.total_value ?? 0), Icon: Wallet, ic: 'green', isTotal: true },
        ]
        const Card = ({ label, val, Icon, ic, isTotal }) => (
          <div key={label} className="gs-card p-4 flex items-center gap-3 min-w-0"
            style={isTotal ? { borderColor: '#3CB54A', borderWidth: 1.5 } : {}}>
            <div className="w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0" style={ICON_BG[ic]}>
              <Icon size={16} />
            </div>
            <div className="min-w-0 flex-1">
              <p className="gs-label">{label}</p>
              <p className={`gs-value ${isTotal ? 'gs-value-green' : 'text-gray-800'}`}
                style={{ fontSize: 15, letterSpacing: '-0.3px', whiteSpace: 'nowrap' }}>{val}</p>
            </div>
          </div>
        )
        return (
          <div className="space-y-2">
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
              {row1.map(c => <Card key={c.label} {...c} />)}
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {row2.map(c => <Card key={c.label} {...c} />)}
            </div>
          </div>
        )
      })()}

      {/* ── Tabs ── */}
      <div className="gs-card overflow-hidden">
        <div className="flex border-b border-gray-100">
          {[
            ['clients',    'Clientes',        null,                                      true],
            ['breakdown',  'Resumo por Status', null,                                   can('can_approve_billing') || (can('can_edit_billing') && user?.role !== 'contas_receber')],
            ['adjustments','Ajustes',          adjustments?.length > 0 ? adjustments.length : null, true],
            ['import',     'Importação',       null,                                      can('can_approve_billing')],
          ].filter(([,,, visible]) => visible).map(([k, l, badge]) => (
            <button key={k} onClick={() => setTab(k)}
              className={`flex items-center gap-1.5 px-5 py-3.5 text-sm font-medium transition-colors border-b-2 ${
                tab === k ? 'border-green-500 text-green-600' : 'border-transparent text-gray-500 hover:text-gray-800'
              }`}>
              {l}
              {badge !== null && (
                typeof badge === 'number'
                  ? <span className="ml-1 px-1.5 py-0.5 bg-yellow-100 text-yellow-700 rounded-full text-xs">{badge}</span>
                  : badge
              )}
            </button>
          ))}
        </div>

        {/* ── Tab: Clientes ── */}
        {tab === 'clients' && (
          <div>
            <div className="p-4 border-b border-gray-100">
              <div className="relative max-w-sm">
                <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                <input
                  value={searchInput}
                  onChange={e => setSearchInput(e.target.value)}
                  placeholder="Buscar por nome ou ID..."
                  className="w-full pl-9 pr-4 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-green-500 focus:outline-none"
                />
              </div>
            </div>

            <div className="overflow-x-auto">
            {(() => {
              const COLS = [
                { key: 'client_nome',        label: 'Cliente',       fixed: true },
                { key: 'total_mensalidade',  label: 'Mensalidade' },
                { key: 'total_ativacao',     label: 'Ativação' },
                { key: 'total_excedente',    label: 'Excedente' },
                { key: 'total_cancelamento', label: 'Cancelamento' },
                { key: 'total_multa',        label: 'Multa' },
                { key: 'total_sms',          label: 'SMS' },
                { key: 'total_frete',        label: 'Frete' },
                { key: 'total_mensageria',   label: 'Mensageria' },
                { key: 'total_final',        label: 'Total' },
                { key: 'boletos',            label: 'Boleto', boleto: true },
              ]
              const handleSort = (key) => {
                if (sortCol === key) setSortDir(d => d === 'asc' ? 'desc' : 'asc')
                else { setSortCol(key); setSortDir('asc') }
              }
              const items = [...(clients?.items || [])].sort((a, b) => {
                if (!sortCol) return 0
                const av = a[sortCol] ?? 0, bv = b[sortCol] ?? 0
                if (typeof av === 'string') return sortDir === 'asc' ? av.localeCompare(bv) : bv.localeCompare(av)
                return sortDir === 'asc' ? av - bv : bv - av
              })
              return (<>
            <div className="flex border-b border-gray-100 min-w-[2100px]" style={{background:'#F9FAFB'}}>
              {COLS.map(({ key, label, fixed }) => (
                <div key={key}
                  className={`${fixed ? 'w-56 shrink-0' : key === 'boletos' ? 'w-56 shrink-0' : 'flex-1 min-w-0'} gs-th cursor-pointer select-none hover:text-gray-600`}
                  onClick={() => key !== 'boletos' && handleSort(key)}>
                  <span className="inline-flex items-center justify-center gap-1 w-full truncate">
                    <span className="text-gray-400 text-xs invisible">↕</span>
                    {label}
                    <span className="text-gray-400 text-xs">{sortCol === key ? (sortDir === 'asc' ? '↑' : '↓') : '↕'}</span>
                  </span>
                </div>
              ))}
              <div className="w-8 shrink-0 gs-th" />
            </div>

            {items.map(c => (
              <div key={c.id_smart}
                onClick={() => navigate(`/faturamento/${cycleId}/cliente/${encodeURIComponent(c.id_smart)}`)}
                className="flex px-0 py-3.5 border-b border-gray-100 last:border-0 hover:bg-gray-50 cursor-pointer text-sm items-center min-w-[2100px]">
                <div className="w-56 shrink-0 px-4">
                  <p className="font-medium text-gray-800 truncate">{c.client_nome || c.id_smart}</p>
                  <p className="text-xs text-gray-400 font-mono">{c.id_smart}</p>
                </div>
                <div className="flex-1 min-w-0 text-center text-gray-700 truncate">{fmt(c.total_mensalidade)}</div>
                <div className="flex-1 min-w-0 text-center text-gray-700 truncate">{fmt(c.total_ativacao)}</div>
                <div className="flex-1 min-w-0 text-center text-gray-700 truncate">{fmt(c.total_excedente)}</div>
                <div className="flex-1 min-w-0 text-center text-gray-700 truncate">{fmt(c.total_cancelamento)}</div>
                <div className="flex-1 min-w-0 text-center text-gray-700 truncate">{fmt(c.total_multa)}</div>
                <div className="flex-1 min-w-0 text-center text-gray-700 truncate">{fmt(c.total_sms)}</div>
                <div className="flex-1 min-w-0 text-center text-gray-700 truncate">{fmt(c.total_frete)}</div>
                <div className="flex-1 min-w-0 text-center text-gray-700 truncate">{fmt(c.total_mensageria)}</div>
                <div className="flex-1 min-w-0 text-center font-semibold text-gray-900 truncate">{fmt(c.total_final)}</div>
                <div className="w-56 shrink-0 px-2 text-xs">
                  {(c.boletos || []).length === 0
                    ? <span className="text-gray-400" title="Nenhum boleto do Asaas ou do Itaú vinculado a este ciclo">Sem boleto</span>
                    : (c.boletos || []).slice(0, 2).map(b => {
                        const cor = b.situacao === 'Pago' ? 'bg-green-100 text-green-700' : b.situacao === 'Vencido' ? 'bg-red-100 text-red-700' : b.situacao === 'A vencer' ? 'bg-amber-50 text-amber-700' : 'bg-gray-100 text-gray-600'
                        return (
                          <div key={b.banco + b.numero} className="flex items-center gap-1.5 whitespace-nowrap" title={`${b.banco} nº ${b.numero} · vence ${b.vencimento ? b.vencimento.split('-').reverse().join('/') : '—'}`}>
                            <span className="font-semibold text-gray-600">{b.banco}</span>
                            <span className={`px-1.5 py-0.5 rounded-full font-bold ${cor}`}>{b.situacao}</span>
                            <span className="text-gray-500">{fmt(b.valor)}</span>
                            {b.url && <a href={b.url} target="_blank" rel="noreferrer" onClick={e => e.stopPropagation()} className="text-green-700 underline">ver</a>}
                          </div>
                        )
                      })}
                  {(c.boletos || []).length > 2 && <span className="text-gray-400">+{c.boletos.length - 2} boleto(s)</span>}
                </div>
                <div className="w-8 shrink-0 flex justify-end pr-2">
                  <ChevronRight size={16} className="text-gray-300" />
                </div>
              </div>
            ))}
            </>)})()}
            </div>{/* end overflow-x-auto */}

            {clients?.total > 50 && (
              <div className="px-5 py-3 flex flex-wrap items-center justify-between gap-2 text-sm text-gray-500 border-t border-gray-100">
                <span>Mostrando {(page-1)*50+1}–{Math.min(page*50, clients.total)} de {fmtN(clients.total)}</span>
                <div className="flex gap-2">
                  <button disabled={page===1} onClick={() => setPage(p => p-1)} className="px-3 py-1 border rounded-lg disabled:opacity-40 hover:bg-gray-50">← Anterior</button>
                  <button disabled={page*50>=clients.total} onClick={() => setPage(p => p+1)} className="px-3 py-1 border rounded-lg disabled:opacity-40 hover:bg-gray-50">Próximo →</button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* ── Tab: Resumo por Status ── */}
        {tab === 'breakdown' && (
          <div className="p-5">
            <p className="text-xs text-gray-500 mb-4">
              Valores das <strong>linhas individuais</strong> por status. O Total Geral reflete o valor dos boletos (inclui fretes, cancelamentos e mensageria).
            </p>
            <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr>
                  <th className="gs-th" style={{textAlign:'left'}}>Status</th>
                  <th className="gs-th gs-th-right">Qtd Linhas</th>
                  <th className="gs-th gs-th-right">Total (R$)</th>
                </tr>
              </thead>
              <tbody>
                {[...breakdown]
                  .sort((a,b) => {
                    if (a.status === 'Total Geral') return 1
                    if (b.status === 'Total Geral') return -1
                    return STATUS_ORDER.indexOf(a.status) - STATUS_ORDER.indexOf(b.status)
                  })
                  .map((row, i) => (
                    <tr key={row.status}
                      className={`border-b border-gray-100 ${row.status === 'Total Geral' ? 'bg-green-50 font-semibold' : i%2===0 ? 'bg-white' : 'bg-gray-50'}`}>
                      <td className="px-4 py-3">
                        <StatusBadge status={row.status} />
                      </td>
                      <td className="px-4 py-3 text-right text-gray-700">
                        {row.qtd !== null ? fmtN(row.qtd) : '—'}
                      </td>
                      <td className={`px-4 py-3 text-right font-semibold ${row.status==='Total Geral' ? 'text-green-700' : 'text-gray-900'}`}>
                        {fmt(row.total)}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
            </div>
          </div>
        )}

        {/* ── Tab: Ajustes ── */}
        {tab === 'import' && can('can_approve_billing') && (
          <ImportTab cycleId={+cycleId} cycle={cycle} onRemessaPadrao={openRemessaModal} />
        )}

        {tab === 'adjustments' && (
          <AdjustmentsTab adjustments={adjustments || []} cycleId={cycleId} qc={qc} can={can} />
        )}
      </div>
    </div>

    {/* ── Modal Remessa Asaas ── */}

    {remessaModal && (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm p-4">
        <div className="gs-card w-full max-w-lg p-6 space-y-5">
          <div className="flex items-center justify-between">
            <h2 className="gs-section-title text-base">Exportar Remessa Asaas</h2>
            <button onClick={() => setRemessaModal(false)} className="text-gray-400 hover:text-gray-600 text-xl leading-none">&times;</button>
          </div>

          {/* Vencimento padrão */}
          <div>
            <label className="gs-label block mb-1">Vencimento padrão <span className="normal-case font-normal text-gray-400">(opcional)</span></label>
            <input
              type="date"
              value={remessaVencimento}
              onChange={e => setRemessaVencimento(e.target.value)}
              className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-400"
            />
            <p className="text-xs text-gray-400 mt-1">Aplicado para clientes sem data específica na planilha.</p>
          </div>

          {/* Descrição */}
          <div>
            <label className="gs-label block mb-1">Descrição</label>
            <textarea
              value={remessaDescricao}
              onChange={e => setRemessaDescricao(e.target.value)}
              rows={3}
              className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-400 resize-none"
              placeholder="Descrição que aparecerá nos boletos..."
            />
          </div>

          {/* Cobrança */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="gs-label block mb-1">Forma de pagamento</label>
              <select value={remessaFormaPgto} onChange={e => setRemessaFormaPgto(e.target.value)}
                className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-400 bg-white">
                <option>Boleto</option>
                <option>Cartão</option>
              </select>
            </div>
            <div>
              <label className="gs-label block mb-1">% Juros ao mês</label>
              <input type="number" min="0" step="0.1" value={remessaJuros} onChange={e => setRemessaJuros(e.target.value)}
                className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-400" />
            </div>
            <div>
              <label className="gs-label block mb-1">Valor Multa</label>
              <input type="number" min="0" step="0.1" value={remessaMultaValor} onChange={e => setRemessaMultaValor(e.target.value)}
                className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-400" />
            </div>
            <div>
              <label className="gs-label block mb-1">Tipo da Multa</label>
              <select value={remessaMultaTipo} onChange={e => setRemessaMultaTipo(e.target.value)}
                className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-400 bg-white">
                <option value="PORCENTAGEM">Porcentagem</option>
                <option value="FIXO">Fixo</option>
              </select>
            </div>
          </div>

          {/* Upload planilha */}
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="gs-label">Planilha de vencimentos (opcional)</label>
              <button
                type="button"
                onClick={async () => {
                  try {
                    const r = await billingApi.exportRemessaTemplate(+cycleId)
                    _download(r.data, `Modelo_Vencimentos_${cycle?.month?.toString().padStart(2,'0')}_${cycle?.year}.xlsx`)
                  } catch { toast.error('Erro ao baixar modelo') }
                }}
                className="text-xs text-green-600 hover:underline flex items-center gap-1"
              >
                <Download size={11} /> Baixar modelo
              </button>
            </div>
            <div className="border-2 border-dashed border-gray-200 rounded-lg p-4 text-center hover:border-green-400 transition-colors">
              <input
                type="file"
                accept=".xlsx,.xls,.csv"
                onChange={e => setRemessaPlanilha(e.target.files[0] || null)}
                className="hidden"
                id="remessa-file"
              />
              <label htmlFor="remessa-file" className="cursor-pointer">
                {remessaPlanilha ? (
                  <p className="text-sm text-green-700 font-medium">{remessaPlanilha.name}</p>
                ) : (
                  <>
                    <p className="text-sm text-gray-500">Clique para selecionar .xlsx ou .csv</p>
                    <p className="text-xs text-gray-400 mt-1">Colunas: <code className="bg-gray-100 px-1 rounded">id_smart</code> · <code className="bg-gray-100 px-1 rounded">vencimento</code></p>
                  </>
                )}
              </label>
            </div>
            {remessaPlanilha && (
              <button onClick={() => setRemessaPlanilha(null)} className="text-xs text-red-500 mt-1 hover:underline">Remover arquivo</button>
            )}
          </div>

          <div className="flex gap-3 pt-1">
            <button onClick={() => setRemessaModal(false)} className="gs-btn gs-btn-outline flex-1">Cancelar</button>
            <button onClick={handleRemessa} disabled={remessaLoading} className="gs-btn gs-btn-primary flex-1">
              {remessaLoading ? <><Loader2 size={14} className="animate-spin" /> Gerando...</> : <><FileDown size={14} /> Exportar</>}
            </button>
          </div>
        </div>
      </div>
    )}
    </>
  )
}

// ── Helpers ───────────────────────────────────────────────

function _download(data, filename, mime) {
  const blob = mime ? new Blob([data], { type: mime }) : new Blob([data])
  const url  = URL.createObjectURL(blob)
  const a    = document.createElement('a')
  a.href     = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

function StatusBadge({ status }) {
  return (
    <span className={`text-sm ${status === 'Total Geral' ? 'font-semibold text-green-700' : 'text-gray-700'}`}>
      {status}
    </span>
  )
}

// ── Aba Importação: valida a planilha de lançamento do Asaas e gera a remessa final ──
const SITUACAO = {
  ok:      { label: 'OK',      cls: 'bg-green-100 text-green-700' },
  atencao: { label: 'Atenção', cls: 'bg-amber-100 text-amber-700' },
  erro:    { label: 'Erro',    cls: 'bg-red-100 text-red-700' },
}
const fmtData = iso => iso ? iso.slice(8, 10) + '/' + iso.slice(5, 7) + '/' + iso.slice(0, 4) : '—'

function ImportTab({ cycleId, cycle, onRemessaPadrao }) {
  const [file, setFile]         = useState(null)
  const [result, setResult]     = useState(null)
  const [incluir, setIncluir]   = useState({})          // linha do Excel → true/false
  const [filtro, setFiltro]     = useState('todos')
  const [busca, setBusca]       = useState('')
  const [loading, setLoading]   = useState(false)
  const [gerando, setGerando]   = useState(false)
  const [verFalt, setVerFalt]   = useState(false)

  // Modal "Remessa Asaas": planilha para importar OU criação das cobranças pela API
  const MESES = ['','Janeiro','Fevereiro','Março','Abril','Maio','Junho','Julho','Agosto','Setembro','Outubro','Novembro','Dezembro']
  const [modal, setModal]       = useState(false)
  const [etapa, setEtapa]       = useState('form')        // form | confirmar | progresso
  const [desc, setDesc]         = useState('')
  const [forma, setForma]       = useState('Boleto')
  const [jurosM, setJurosM]     = useState('1')
  const [multaV, setMultaV]     = useState('2')
  const [multaT, setMultaT]     = useState('PORCENTAGEM')
  const [confTxt, setConfTxt]   = useState('')
  const [jobId, setJobId]       = useState(null)
  const [iniciando, setIniciando] = useState(false)
  const [simulando, setSimulando] = useState(false)

  const { data: ambiente } = useQuery({
    queryKey: ['asaas-ambiente'], queryFn: () => billingApi.asaasAmbiente().then(r => r.data),
    enabled: modal, staleTime: 0,
  })
  const { data: job, refetch: refetchJob } = useQuery({
    queryKey: ['asaas-job', jobId], queryFn: () => billingApi.asaasJob(jobId).then(r => r.data),
    enabled: !!jobId, refetchInterval: q => (q.state.data?.status === 'rodando' ? 2000 : false),
  })
  const { data: ultimos, refetch: refetchUltimos } = useQuery({
    queryKey: ['asaas-jobs', cycleId], queryFn: () => billingApi.asaasJobs(cycleId).then(r => r.data), staleTime: 30 * 1000,
  })
  const ultimo = ultimos?.[0]

  const validar = async (f) => {
    if (!f) return
    setLoading(true)
    try {
      const fd = new FormData()
      fd.append('planilha', f)
      const r = await billingApi.validateImport(cycleId, fd)
      setResult(r.data)
      setIncluir(Object.fromEntries(r.data.itens.map(i => [i.linha, i.incluir])))
      setFiltro('todos'); setBusca(''); setVerFalt(false)
    } catch (e) {
      setResult(null)
      toast.error(e.response?.data?.detail || 'Erro ao validar a planilha')
    } finally { setLoading(false) }
  }

  const onEscolher = (e) => {
    const f = e.target.files?.[0]
    e.target.value = ''
    if (!f) return
    setFile(f); validar(f)
  }

  const itens = result?.itens || []
  const marcada = (i) => i.situacao !== 'erro' && !!incluir[i.linha]       // erro nunca entra na remessa
  const selecionadas = itens.filter(marcada)
  const valorSel = selecionadas.reduce((a, i) => a + (i.valor || 0), 0)

  const visiveis = itens.filter(i => {
    if (filtro === 'desmarcados' ? marcada(i) : (filtro !== 'todos' && i.situacao !== filtro)) return false
    if (busca.trim()) {
      const q = busca.trim().toLowerCase()
      return (i.nome || '').toLowerCase().includes(q) || (i.id_smart || '').toLowerCase().includes(q) || (i.cnpj || '').includes(q.replace(/\D/g, '') || '§')
    }
    return true
  })

  const montarForm = (excluir) => {
    const fd = new FormData()
    fd.append('planilha', file)
    fd.append('excluir', JSON.stringify(excluir))
    fd.append('descricao', desc)
    fd.append('forma_pagamento', forma)
    fd.append('juros', jurosM)
    fd.append('multa_valor', multaV)
    fd.append('multa_tipo', multaT)
    return fd
  }

  const abrirModal = () => {
    if (!desc && cycle) {
      setDesc(`[ Competência ${MESES[cycle.month]?.toUpperCase()} ] - Serviço de Valor Adicionado para gestão de Conectividade M2M & IoT — Pode haver valores relacionados a Mensalidades, Taxas de ativação, Cancelamentos, Fretes e Dados adicionais.`)
    }
    setEtapa('form'); setConfTxt(''); setModal(true)
  }

  const iniciarCriacao = async (simular) => {
    setIniciando(true); setSimulando(simular)
    try {
      const excluir = itens.filter(i => !marcada(i)).map(i => i.linha)
      const fd = montarForm(excluir)
      fd.append('simular', simular ? '1' : '0')
      if (!simular) fd.append('confirmar', confTxt)
      const r = await billingApi.asaasCreate(cycleId, fd)
      setJobId(r.data.job_id); setEtapa('progresso')
      toast.success(simular ? 'Simulação iniciada' : 'Criação das cobranças iniciada')
    } catch (e) {
      toast.error(e.response?.data?.detail || 'Erro ao iniciar')
    } finally { setIniciando(false) }
  }

  const refazerFalhas = async () => {
    try { await billingApi.asaasRetry(jobId); refetchJob(); toast.success('Refazendo os que falharam') }
    catch (e) { toast.error(e.response?.data?.detail || 'Erro ao refazer') }
  }
  const cancelarJob = async () => {
    try { await billingApi.asaasCancel(jobId); refetchJob(); toast('Execução cancelada') }
    catch { toast.error('Erro ao cancelar') }
  }
  const baixarErros = () => {
    const linhas = (job?.lista_erros || []).map(e => `${e.linha};"${e.id_smart}";${String(e.valor ?? '').replace('.', ',')};"${(e.erro || '').replace(/"/g, "'")}"`)
    _download('\uFEFFLinha;Cliente;Valor;Erro\n' + linhas.join('\n'), `Erros_Asaas_${cycle?.month}_${cycle?.year}.csv`, 'text/csv;charset=utf-8')
  }
  const fecharModal = () => { setModal(false); refetchUltimos() }

  const gerarRemessa = async () => {
    setGerando(true)
    try {
      const excluir = itens.filter(i => !marcada(i)).map(i => i.linha)
      const fd = montarForm(excluir)
      const r = await billingApi.remessaImport(cycleId, fd)
      _download(r.data, `Remessa_Asaas_${String(cycle?.month).padStart(2, '0')}_${cycle?.year}.xlsx`)
      toast.success(`Planilha gerada com ${selecionadas.length} cobranças`)
      setModal(false)
    } catch (e) {
      toast.error('Erro ao gerar a remessa')
    } finally { setGerando(false) }
  }

  const res = result?.resumo
  const Card = ({ label, children, tone }) => (
    <div className="rounded-xl border border-gray-100 bg-gray-50 px-4 py-3 min-w-0">
      <p className="gs-label">{label}</p>
      <p className={`text-base font-semibold truncate ${tone || 'text-gray-800'}`}>{children}</p>
    </div>
  )

  return (
    <div className="p-5 space-y-5">
      {/* Envio da planilha */}
      <div className="flex flex-wrap items-center gap-3">
        <label className="gs-btn gs-btn-outline gs-btn-sm cursor-pointer flex items-center gap-1.5">
          {loading ? <Loader2 size={14} className="animate-spin" /> : <FileDown size={14} />}
          {file ? 'Trocar planilha' : 'Escolher planilha'}
          <input type="file" accept=".xlsx" className="hidden" onChange={onEscolher} disabled={loading} />
        </label>
        <span className="text-sm text-gray-500 truncate max-w-md">
          {file ? file.name : 'Planilha de lançamento no modelo de importação do Asaas (.xlsx)'}
        </span>
        <button onClick={onRemessaPadrao} className="ml-auto text-xs text-gray-400 hover:text-gray-600 underline">
          Sem planilha? Gerar remessa padrão do sistema
        </button>
      </div>

      {!result && !loading && (
        <div className="border border-dashed border-gray-200 rounded-xl p-8 text-center text-sm text-gray-500">
          Suba a planilha para validar contra o ciclo. Você revisa linha a linha, desmarca quem não deve entrar
          (por exemplo, quem mudou para o Itaú) e clica em <b>Remessa</b>. Nada é enviado ao Asaas nesta etapa:
          a remessa é a própria planilha, já sem as linhas desmarcadas.
        </div>
      )}

      {result && (<>
        {/* Resumo */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <Card label="Linhas na planilha">{fmtN(res.linhas)}</Card>
          <Card label="Valor da planilha">{fmt(res.total_planilha)}</Card>
          <Card label="Valor do ciclo">{fmt(res.total_ciclo)}</Card>
          <Card label="Diferença" tone={Math.abs(res.diferenca) > 0.01 ? 'text-red-600' : 'text-green-700'}>{fmt(res.diferenca)}</Card>
          <Card label="OK" tone="text-green-700">{fmtN(res.ok)}</Card>
          <Card label="Atenção" tone="text-amber-600">{fmtN(res.atencao)}</Card>
          <Card label="Erro" tone={res.erro > 0 ? 'text-red-600' : 'text-gray-800'}>{fmtN(res.erro)}</Card>
          <Card label="Do ciclo fora da planilha" tone={res.faltantes_sem_itau_qtd > 0 ? 'text-amber-600' : 'text-gray-800'}>
            {fmtN(res.faltantes_qtd)} · {fmt(res.faltantes_valor)}
          </Card>
        </div>

        {res.faltantes_qtd > 0 && (
          <div className="text-xs text-gray-500">
            <button onClick={() => setVerFalt(v => !v)} className="underline hover:text-gray-700">
              {verFalt ? 'Ocultar' : 'Ver'} clientes do ciclo que não estão na planilha
            </button>
            {verFalt && (
              <div className="mt-2 border border-gray-100 rounded-lg max-h-48 overflow-y-auto divide-y divide-gray-50">
                {result.faltantes.map(f => (
                  <div key={f.id_smart} className="flex items-center gap-3 px-3 py-1.5">
                    <span className="flex-1 truncate text-gray-700">{f.nome || f.id_smart}</span>
                    <span className="text-gray-400 font-mono">{f.id_smart}</span>
                    <span className="w-32 text-right text-gray-700">{fmt(f.valor_ciclo)}</span>
                    <span className={`w-36 text-right ${f.motivo === 'fora da planilha' ? 'text-amber-600' : 'text-gray-400'}`}>{f.motivo}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Filtros */}
        <div className="flex flex-wrap items-center gap-2">
          {[['todos','Todos'],['ok','OK'],['atencao','Atenção'],['erro','Erro'],['desmarcados','Fora da remessa']].map(([k, l]) => (
            <button key={k} onClick={() => setFiltro(k)}
              className={`px-3 py-1 rounded-full text-xs font-medium border ${filtro === k ? 'bg-green-600 text-white border-green-600' : 'bg-white text-gray-600 border-gray-200 hover:bg-gray-50'}`}>
              {l}
            </button>
          ))}
          <div className="relative ml-auto">
            <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400" />
            <input value={busca} onChange={e => setBusca(e.target.value)} placeholder="Buscar cliente ou CNPJ..."
              className="pl-8 pr-3 py-1.5 border border-gray-200 rounded-lg text-sm w-60 focus:ring-2 focus:ring-green-500 focus:outline-none" />
          </div>
        </div>

        {/* Tabela */}
        <div className="border border-gray-100 rounded-xl overflow-hidden">
          <div className="max-h-[460px] overflow-auto">
            <table className="w-full text-sm">
              <thead className="sticky top-0 z-10 bg-gray-50">
                <tr className="text-xs text-gray-400 uppercase tracking-wide border-b border-gray-100">
                  <th className="py-2 px-3 w-10 text-center">
                    <input type="checkbox"
                      checked={visiveis.filter(i => i.situacao !== 'erro').length > 0 && visiveis.filter(i => i.situacao !== 'erro').every(i => incluir[i.linha])}
                      onChange={e => setIncluir(prev => { const n = { ...prev }; visiveis.forEach(i => { if (i.situacao !== 'erro') n[i.linha] = e.target.checked }); return n })}
                      title="Marcar/desmarcar as linhas visíveis" />
                  </th>
                  <th className="py-2 px-3 text-center w-14">Linha</th>
                  <th className="py-2 px-3 text-left">Cliente</th>
                  <th className="py-2 px-3 text-center">Venc.</th>
                  <th className="py-2 px-3 text-right">Planilha</th>
                  <th className="py-2 px-3 text-right">Ciclo</th>
                  <th className="py-2 px-3 text-center">Situação</th>
                  <th className="py-2 px-3 text-left">Avisos</th>
                </tr>
              </thead>
              <tbody>
                {visiveis.map(i => (
                  <tr key={i.linha} className={`border-t border-gray-50 ${marcada(i) ? '' : 'bg-gray-50/70 text-gray-400'}`}>
                    <td className="py-2 px-3 text-center">
                      <input type="checkbox" checked={marcada(i)} disabled={i.situacao === 'erro'}
                        onChange={e => setIncluir(prev => ({ ...prev, [i.linha]: e.target.checked }))} />
                    </td>
                    <td className="py-2 px-3 text-center text-xs text-gray-400">{i.linha}</td>
                    <td className="py-2 px-3 max-w-[260px]">
                      <p className="font-medium truncate">{i.nome || i.id_smart}</p>
                      <p className="text-xs text-gray-400 font-mono">{i.id_smart}</p>
                    </td>
                    <td className="py-2 px-3 text-center whitespace-nowrap">{fmtData(i.vencimento)}</td>
                    <td className="py-2 px-3 text-right whitespace-nowrap">{i.valor != null ? fmt(i.valor) : '—'}</td>
                    <td className="py-2 px-3 text-right whitespace-nowrap">{i.valor_ciclo != null ? fmt(i.valor_ciclo) : '—'}</td>
                    <td className="py-2 px-3 text-center">
                      <span className={`inline-block px-2 py-0.5 rounded-full text-[11px] font-bold ${SITUACAO[i.situacao].cls}`}>{SITUACAO[i.situacao].label}</span>
                    </td>
                    <td className="py-2 px-3 text-xs text-gray-500 max-w-[360px]">{i.mensagens.join(' · ') || '—'}</td>
                  </tr>
                ))}
                {visiveis.length === 0 && (
                  <tr><td colSpan={8} className="py-8 text-center text-sm text-gray-400">Nenhuma linha neste filtro.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Remessa */}
        <div className="flex flex-wrap items-center gap-3 pt-1">
          <p className="text-sm text-gray-600">
            Na remessa: <b>{fmtN(selecionadas.length)}</b> cobranças · <b>{fmt(valorSel)}</b>
            {itens.length - selecionadas.length > 0 && <span className="text-gray-400"> · {fmtN(itens.length - selecionadas.length)} de fora</span>}
          </p>
          <button onClick={abrirModal} disabled={selecionadas.length === 0}
            className="gs-btn gs-btn-green ml-auto flex items-center gap-1.5 disabled:opacity-50">
            <FileDown size={14} />
            Remessa Asaas
          </button>
        </div>

      </>)}

        {ultimo && (
        <p className="text-xs text-gray-400">
          Última execução na API ({ultimo.ambiente === 'sandbox' ? 'sandbox' : 'produção'}{ultimo.simular ? ', simulação' : ''}):{' '}
          {ultimo.criadas} criadas · {ultimo.existentes} já existiam · {ultimo.erros} com erro ·{' '}
          <button onClick={() => { setJobId(ultimo.id); setEtapa('progresso'); setModal(true) }} className="underline hover:text-gray-600">ver detalhes</button>
        </p>
      )}

      {modal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm p-4">
          <div className="gs-card w-full max-w-lg p-6 space-y-5 max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h2 className="gs-section-title text-base">
                {etapa === 'progresso' ? (job?.simular ? 'Simulação no Asaas' : 'Criação das cobranças no Asaas') : 'Exportar Remessa Asaas'}
              </h2>
              <button onClick={fecharModal} className="text-gray-400 hover:text-gray-600 text-xl leading-none">&times;</button>
            </div>

            {etapa === 'form' && (<>
              <div>
                <label className="gs-label block mb-1">Descrição</label>
                <textarea value={desc} onChange={e => setDesc(e.target.value)} rows={3}
                  className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-400 resize-none"
                  placeholder="Descrição que aparecerá nos boletos..." />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="gs-label block mb-1">Forma de pagamento</label>
                  <select value={forma} onChange={e => setForma(e.target.value)}
                    className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-400 bg-white">
                    <option>Boleto</option>
                    <option>Cartão</option>
                  </select>
                </div>
                <div>
                  <label className="gs-label block mb-1">% Juros ao mês</label>
                  <input type="number" min="0" step="0.1" value={jurosM} onChange={e => setJurosM(e.target.value)}
                    className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-400" />
                </div>
                <div>
                  <label className="gs-label block mb-1">Valor Multa</label>
                  <input type="number" min="0" step="0.1" value={multaV} onChange={e => setMultaV(e.target.value)}
                    className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-400" />
                </div>
                <div>
                  <label className="gs-label block mb-1">Tipo da Multa</label>
                  <select value={multaT} onChange={e => setMultaT(e.target.value)}
                    className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-400 bg-white">
                    <option value="PORCENTAGEM">Porcentagem</option>
                    <option value="FIXO">Fixo</option>
                  </select>
                </div>
              </div>
              <p className="text-xs text-gray-400">
                Valem para as <b>{fmtN(selecionadas.length)}</b> cobranças marcadas ({fmt(valorSel)}). Os campos preenchidos aqui substituem os da planilha.
              </p>

              <div className="rounded-lg border border-gray-100 bg-gray-50 p-3 space-y-2">
                <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider">Criar cobranças no Asaas (pela API)</p>
                {ambiente && (
                  <p className={`text-xs font-medium ${ambiente.ambiente === 'producao' ? 'text-red-600' : 'text-amber-600'}`}>
                    Ambiente: {ambiente.ambiente === 'producao' ? 'PRODUÇÃO — cobranças reais, o cliente é notificado' : 'SANDBOX — teste, ninguém é cobrado'}
                    <span className="text-gray-400 font-normal"> · {ambiente.host}</span>
                  </p>
                )}
                {ambiente && !ambiente.configurado && <p className="text-xs text-red-600">{ambiente.mensagem}</p>}
              </div>

              <div className="flex flex-wrap gap-2 pt-1">
                <button onClick={gerarRemessa} disabled={gerando} className="gs-btn gs-btn-outline flex-1 flex items-center justify-center gap-1.5">
                  {gerando ? <Loader2 size={14} className="animate-spin" /> : <FileDown size={14} />} Gerar planilha
                </button>
                <button onClick={() => iniciarCriacao(true)} disabled={iniciando || !ambiente?.configurado} className="gs-btn gs-btn-outline flex-1 flex items-center justify-center gap-1.5 disabled:opacity-50">
                  {iniciando && simulando ? <Loader2 size={14} className="animate-spin" /> : <CheckCircle size={14} />} Simular
                </button>
                <button onClick={() => { setConfTxt(''); setEtapa('confirmar') }} disabled={iniciando || !ambiente?.configurado} className="gs-btn gs-btn-primary w-full flex items-center justify-center gap-1.5 disabled:opacity-50">
                  <BadgeCheck size={14} /> Criar cobranças no Asaas
                </button>
              </div>
            </>)}

            {etapa === 'confirmar' && (<>
              <div className={`rounded-lg border p-4 text-sm ${ambiente?.ambiente === 'producao' ? 'border-red-200 bg-red-50 text-red-800' : 'border-amber-200 bg-amber-50 text-amber-800'}`}>
                Criar <b>{fmtN(selecionadas.length)}</b> cobranças · <b>{fmt(valorSel)}</b> no ambiente{' '}
                <b>{ambiente?.ambiente === 'producao' ? 'PRODUÇÃO' : 'SANDBOX'}</b>.
                {ambiente?.ambiente === 'producao'
                  ? ' Os clientes serão cobrados e notificados pelo Asaas. Para desfazer, é preciso cancelar cobrança por cobrança.'
                  : ' É um ambiente de teste: nenhum cliente real é cobrado.'}
              </div>
              {ambiente?.ambiente === 'producao' && (
                <div>
                  <label className="gs-label block mb-1">Digite <code className="bg-gray-100 px-1 rounded normal-case">CRIAR COBRANÇAS EM PRODUÇÃO</code> para confirmar</label>
                  <input value={confTxt} onChange={e => setConfTxt(e.target.value)}
                    className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-red-300" />
                </div>
              )}
              <div className="flex gap-3 pt-1">
                <button onClick={() => setEtapa('form')} className="gs-btn gs-btn-outline flex-1">Voltar</button>
                <button onClick={() => iniciarCriacao(false)}
                  disabled={iniciando || (ambiente?.ambiente === 'producao' && confTxt.trim() !== 'CRIAR COBRANÇAS EM PRODUÇÃO')}
                  className="gs-btn gs-btn-primary flex-1 flex items-center justify-center gap-1.5 disabled:opacity-50">
                  {iniciando ? <Loader2 size={14} className="animate-spin" /> : <BadgeCheck size={14} />} Confirmar e criar
                </button>
              </div>
            </>)}

            {etapa === 'progresso' && (
              <div className="space-y-4">
                {!job ? <p className="text-sm text-gray-400">Carregando...</p> : (<>
                  <p className="text-xs text-gray-500">
                    Ambiente: <b>{job.ambiente === 'producao' ? 'PRODUÇÃO' : 'SANDBOX'}</b>{job.simular ? ' · simulação (nada é criado)' : ''}
                    {' · '}{job.status === 'rodando' ? 'em andamento' : job.status === 'concluido' ? 'concluída' : job.status === 'cancelado' ? 'cancelada' : 'com erro'}
                  </p>
                  <div>
                    <div className="h-2 rounded-full bg-gray-100 overflow-hidden">
                      <div className="h-full bg-green-500 transition-all" style={{ width: `${job.total ? Math.round(job.feitos * 100 / job.total) : 0}%` }} />
                    </div>
                    <p className="text-xs text-gray-500 mt-1">{fmtN(job.feitos)} de {fmtN(job.total)} processadas</p>
                  </div>
                  <div className="grid grid-cols-3 gap-2 text-center">
                    <div className="rounded-lg bg-green-50 py-2"><p className="text-lg font-semibold text-green-700">{fmtN(job.simular ? job.feitos - job.erros : job.criadas)}</p><p className="text-[11px] text-gray-500">{job.simular ? 'prontas' : 'criadas'}</p></div>
                    <div className="rounded-lg bg-gray-50 py-2"><p className="text-lg font-semibold text-gray-700">{fmtN(job.existentes)}</p><p className="text-[11px] text-gray-500">já existiam</p></div>
                    <div className="rounded-lg bg-red-50 py-2"><p className="text-lg font-semibold text-red-600">{fmtN(job.erros)}</p><p className="text-[11px] text-gray-500">com erro</p></div>
                  </div>
                  {job.mensagem && <p className="text-xs text-red-600">{job.mensagem}</p>}
                  {job.lista_erros?.length > 0 && (
                    <div className="border border-red-100 rounded-lg max-h-44 overflow-y-auto divide-y divide-red-50 text-xs">
                      {job.lista_erros.map(e => (
                        <div key={e.linha} className="px-3 py-1.5">
                          <span className="text-gray-400">linha {e.linha}</span> · <span className="font-mono">{e.id_smart}</span> · <span className="text-red-600">{e.erro}</span>
                        </div>
                      ))}
                    </div>
                  )}
                  {job.simular && job.lista_avisos?.length > 0 && (
                    <div className="border border-amber-100 rounded-lg max-h-32 overflow-y-auto divide-y divide-amber-50 text-xs">
                      {job.lista_avisos.map(e => (
                        <div key={e.linha} className="px-3 py-1.5"><span className="font-mono">{e.id_smart}</span> · <span className="text-amber-700">{e.aviso}</span></div>
                      ))}
                    </div>
                  )}
                  <div className="flex flex-wrap gap-2 pt-1">
                    {job.status === 'rodando' && <button onClick={cancelarJob} className="gs-btn gs-btn-outline flex-1">Cancelar execução</button>}
                    {job.status !== 'rodando' && job.erros > 0 && <button onClick={refazerFalhas} className="gs-btn gs-btn-primary flex-1">Tentar novamente os que falharam</button>}
                    {job.erros > 0 && <button onClick={baixarErros} className="gs-btn gs-btn-outline flex-1">Baixar erros (CSV)</button>}
                    <button onClick={fecharModal} className="gs-btn gs-btn-outline flex-1">Fechar</button>
                  </div>
                </>)}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

function AdjustmentsTab({ adjustments, cycleId, qc, can }) {
  const [editingAdj, setEditingAdj] = useState(null)

  const approveMutation = useMutation({
    mutationFn: ({ adjId, approved }) => billingApi.approveAdjustment(+cycleId, adjId, { approved }),
    onSuccess: () => { toast.success('Atualizado!'); qc.invalidateQueries({ queryKey: ['cycle-adjustments', cycleId] }) },
    onError: (e) => toast.error(e.response?.data?.detail || 'Erro ao atualizar ajuste'),
  })

  const deleteMutation = useMutation({
    mutationFn: (adjId) => billingApi.deleteAdjustment(+cycleId, adjId),
    onSuccess: () => { toast.success('Ajuste removido'); qc.invalidateQueries({ queryKey: ['cycle-adjustments', cycleId] }) },
    onError: (e) => toast.error(e.response?.data?.detail || 'Erro ao remover ajuste'),
  })

  const editMutation = useMutation({
    mutationFn: ({ adjId, data }) => billingApi.updateAdjustment(+cycleId, adjId, data),
    onSuccess: () => {
      toast.success('Ajuste atualizado!')
      qc.invalidateQueries({ queryKey: ['cycle-adjustments', cycleId] })
      setEditingAdj(null)
    },
    onError: (e) => toast.error(e.response?.data?.detail || 'Erro ao editar ajuste'),
  })

  if (adjustments.length === 0)
    return <div className="p-8 text-center text-gray-400 text-sm">Nenhum ajuste registrado neste ciclo</div>

  const fmtV = v => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(v || 0)

  return (
    <div>
      {adjustments.map(a => (
        <div key={a.id} className="px-5 py-4 border-b border-gray-100 last:border-0">
          <div className="flex items-start justify-between gap-4">
            <div className="flex-1">
              <div className="flex items-center gap-2 mb-1">
                <span className="text-sm font-medium text-gray-800">{a.client_nome || a.id_smart}</span>
                {a.client_nome && (
                  <span className="text-xs text-gray-400 font-mono">{a.id_smart}</span>
                )}
                <AdjTypeBadge type={a.type} />
                {a.requires_approval && !a.approved_at && (
                  <span className="px-1.5 py-0.5 bg-yellow-100 text-yellow-700 text-xs rounded">Aguarda aprovação</span>
                )}
                {a.approved_at && (
                  <span className="px-1.5 py-0.5 bg-green-100 text-green-700 text-xs rounded">Aprovado</span>
                )}
              </div>
              <p className="text-sm text-gray-600">{a.justificativa}</p>
              <p className="text-xs text-gray-400 mt-1">
                Componente: {a.component} · Original: {fmtV(a.valor_original)} → Ajustado: {fmtV(a.valor_ajustado)} ({a.valor_diferenca >= 0 ? '+' : ''}{fmtV(a.valor_diferenca)})
              </p>
            </div>
            <div className="flex gap-2 shrink-0">
              {can('can_approve_adjustment') && a.requires_approval && !a.approved_at && (
                <>
                  <button onClick={() => approveMutation.mutate({ adjId: a.id, approved: true })}
                    disabled={approveMutation.isPending}
                    className="px-3 py-1.5 bg-green-600 text-white text-xs rounded-lg hover:bg-green-700 disabled:opacity-50">Aprovar</button>
                  <button onClick={() => approveMutation.mutate({ adjId: a.id, approved: false })}
                    disabled={approveMutation.isPending}
                    className="px-3 py-1.5 border border-red-300 text-red-600 text-xs rounded-lg hover:bg-red-50 disabled:opacity-50">Rejeitar</button>
                </>
              )}
              {can('can_create_adjustment') && !a.approved_at && (
                <>
                  <button
                    onClick={() => setEditingAdj(a)}
                    className="p-1.5 text-blue-400 hover:text-blue-600 border border-blue-200 hover:border-blue-400 rounded-lg"
                    title="Editar ajuste">
                    <Pencil size={13} />
                  </button>
                  <button
                    onClick={() => { if (window.confirm('Remover este ajuste?')) deleteMutation.mutate(a.id) }}
                    disabled={deleteMutation.isPending}
                    className="p-1.5 text-red-400 hover:text-red-600 border border-red-200 hover:border-red-400 rounded-lg disabled:opacity-50"
                    title="Excluir ajuste">
                    <Trash2 size={13} />
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      ))}

      {editingAdj && (
        <EditAdjustmentModal
          adj={editingAdj}
          onClose={() => setEditingAdj(null)}
          onSave={(data) => editMutation.mutate({ adjId: editingAdj.id, data })}
          isPending={editMutation.isPending}
        />
      )}
    </div>
  )
}

function EditAdjustmentModal({ adj, onClose, onSave, isPending }) {
  const COMPONENTS = [
    { value: 'total',              label: 'Total' },
    { value: 'mensalidade',        label: 'Mensalidade' },
    { value: 'ativacao',           label: 'Ativação' },
    { value: 'excedente',          label: 'Excedente' },
    { value: 'multa',              label: 'Multa' },
    { value: 'multa_cancelamento', label: 'Multa de Cancelamento' },
    { value: 'sms',               label: 'SMS' },
    { value: 'frete',             label: 'Frete' },
    { value: 'mensageria',        label: 'Mensageria' },
    { value: 'pre_ativo',         label: 'Pré-ativo' },
    { value: 'ativo',             label: 'Ativo' },
    { value: 'cancelamento',      label: 'Cancelamento' },
    { value: 'suspenso',          label: 'Suspenso' },
  ]
  const TYPES = [
    { value: 'desconto',  label: 'Desconto' },
    { value: 'acrescimo', label: 'Acréscimo' },
    { value: 'isencao',   label: 'Isenção' },
    { value: 'correcao',  label: 'Correção' },
  ]

  const [form, setForm] = useState({
    id_smart:        adj.id_smart,
    type:            adj.type,
    component:       adj.component || '',
    valor_original:  adj.valor_original,
    // Pré-preenche com o valor JÁ removido (não com adj.valor_ajustado, que é
    // sempre 0) — salvar sem alterar este campo preserva o desconto existente
    // em vez de zerá-lo silenciosamente.
    valor_ajustado:  adj.valor_original,
    justificativa:   adj.justificativa || '',
    observacao:      adj.observacao || '',
    consultor:       adj.consultor || '',
    num_fatura:      adj.num_fatura || '',
    ofensor:         adj.ofensor || '',
    data_vencimento: adj.data_vencimento || '',
  })

  const set = (k, v) => setForm(f => ({ ...f, [k]: v }))

  function handleSubmit(e) {
    e.preventDefault()
    const valorEntrada = parseFloat(form.valor_ajustado)
    onSave({
      ...form,
      valor_original: valorEntrada,
      valor_ajustado: 0,
      data_vencimento: form.data_vencimento || null,
    })
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40">
      <div className="bg-white rounded-xl shadow-xl w-full max-w-lg mx-4 max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100">
          <h3 className="text-sm font-semibold text-gray-800">Editar Ajuste — {adj.client_nome || adj.id_smart}</h3>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600"><X size={16} /></button>
        </div>
        <form onSubmit={handleSubmit} className="px-5 py-4 space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-gray-500 mb-1">Tipo</label>
              <select value={form.type} onChange={e => set('type', e.target.value)}
                className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#3CB54A]">
                {TYPES.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-xs text-gray-500 mb-1">Componente</label>
              <select value={form.component} onChange={e => set('component', e.target.value)}
                className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#3CB54A]">
                {COMPONENTS.map(c => <option key={c.value} value={c.value}>{c.label}</option>)}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-gray-500 mb-1">Valor Removido (referência)</label>
              <input type="number" step="0.01" value={form.valor_original} readOnly disabled
                className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm bg-gray-50 text-gray-500 cursor-not-allowed" />
              <p className="text-xs text-gray-400 mt-1">Não é salvo — edite ao lado</p>
            </div>
            <div>
              <label className="block text-xs text-gray-500 mb-1">Valor a Remover (R$)</label>
              <input type="number" step="0.01" value={form.valor_ajustado} onChange={e => set('valor_ajustado', e.target.value)} required
                className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#3CB54A]" />
              {form.valor_ajustado && (
                <p className="text-xs text-blue-600 mt-1">Será removido do total da fatura</p>
              )}
            </div>
          </div>

          <div>
            <label className="block text-xs text-gray-500 mb-1">Justificativa</label>
            <textarea value={form.justificativa} onChange={e => set('justificativa', e.target.value)} required rows={2}
              className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#3CB54A] resize-none" />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-gray-500 mb-1">Consultor</label>
              <input type="text" value={form.consultor} onChange={e => set('consultor', e.target.value)}
                className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#3CB54A]" />
            </div>
            <div>
              <label className="block text-xs text-gray-500 mb-1">Nº Fatura</label>
              <input type="text" value={form.num_fatura} onChange={e => set('num_fatura', e.target.value)}
                className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#3CB54A]" />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-gray-500 mb-1">Ofensor</label>
              <input type="text" value={form.ofensor} onChange={e => set('ofensor', e.target.value)}
                className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#3CB54A]" />
            </div>
            <div>
              <label className="block text-xs text-gray-500 mb-1">Data Vencimento</label>
              <input type="date" value={form.data_vencimento} onChange={e => set('data_vencimento', e.target.value)}
                className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#3CB54A]" />
            </div>
          </div>

          <div>
            <label className="block text-xs text-gray-500 mb-1">Observação</label>
            <textarea value={form.observacao} onChange={e => set('observacao', e.target.value)} rows={2}
              className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#3CB54A] resize-none" />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={onClose}
              className="px-4 py-2 text-sm text-gray-600 border border-gray-200 rounded-lg hover:bg-gray-50">
              Cancelar
            </button>
            <button type="submit" disabled={isPending}
              className="px-4 py-2 text-sm bg-[#3CB54A] text-white rounded-lg hover:bg-[#2ea33a] disabled:opacity-50 flex items-center gap-2">
              {isPending && <Loader2 size={13} className="animate-spin" />}
              Salvar
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

function AdjTypeBadge({ type }) {
  const map    = { desconto:'bg-green-100 text-green-700', acrescimo:'bg-red-100 text-red-700', isencao:'bg-teal-100 text-teal-700', correcao:'bg-blue-100 text-blue-700' }
  const labels = { desconto:'Desconto', acrescimo:'Acréscimo', isencao:'Isenção', correcao:'Correção' }
  return <span className={`px-1.5 py-0.5 rounded text-xs font-medium ${map[type] || 'bg-gray-100'}`}>{labels[type] || type}</span>
}
