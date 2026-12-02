// Lançamento de boletos (Asaas) — pedido do Diego (02/12/2026).
// Simples: escolhe o ciclo, sobe a planilha do modelo de importação do Asaas, o sistema confere e lança os
// boletos pela API. O que NÃO foi lançado (ex.: cliente sem cadastro no Asaas) sai numa planilha de
// inconsistências — a mesma planilha, só com essas linhas e o motivo.
// Usa o mesmo motor da aba Importação do ciclo (validação, criação, idempotência por cliente+mês).
import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import { Upload, Loader2, Download, RotateCcw, XCircle, PlayCircle, FlaskConical } from 'lucide-react'
import { billingApi } from '../../services/api'

const fmt  = v => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(v || 0)
const fmtN = v => new Intl.NumberFormat('pt-BR').format(v || 0)
const MESES = ['', 'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro']
const FRASE = 'CRIAR COBRANÇAS EM PRODUÇÃO'

function baixar(data, nome) {
  const url = URL.createObjectURL(new Blob([data]))
  const a = document.createElement('a')
  a.href = url; a.download = nome; a.click()
  URL.revokeObjectURL(url)
}

function Card({ label, children, tone }) {
  return (
    <div className="rounded-xl border border-gray-100 bg-gray-50 px-4 py-3 min-w-0">
      <p className="gs-label">{label}</p>
      <p className={`text-base font-semibold truncate ${tone || 'text-gray-800'}`}>{children}</p>
    </div>
  )
}

export default function LancamentoAsaasPage() {
  const [cycleId, setCycleId] = useState('')
  const [file, setFile] = useState(null)
  const [res, setRes] = useState(null)
  const [validando, setValidando] = useState(false)
  const [iniciando, setIniciando] = useState(false)
  const [confirmar, setConfirmar] = useState(false)
  const [frase, setFrase] = useState('')
  const [jobId, setJobId] = useState(null)

  const { data: ciclos } = useQuery({ queryKey: ['billing-cycles'], queryFn: () => billingApi.cycles().then(r => r.data) })
  const aprovados = (ciclos || []).filter(c => ['APROVADO', 'FECHADO'].includes(String(c.status).toUpperCase()))
    .sort((a, b) => (b.year * 100 + b.month) - (a.year * 100 + a.month))
  useEffect(() => { if (!cycleId && aprovados.length) setCycleId(String(aprovados[0].id)) }, [aprovados.length]) // eslint-disable-line react-hooks/exhaustive-deps
  const ciclo = aprovados.find(c => String(c.id) === String(cycleId))

  const { data: amb } = useQuery({ queryKey: ['asaas-ambiente'], queryFn: () => billingApi.asaasAmbiente().then(r => r.data), staleTime: 0 })
  const producao = amb?.ambiente === 'producao'
  const { data: job, refetch: refetchJob } = useQuery({
    queryKey: ['asaas-job', jobId], queryFn: () => billingApi.asaasJob(jobId).then(r => r.data),
    enabled: !!jobId, refetchInterval: q => (q.state.data?.status === 'rodando' ? 2000 : false),
  })
  const { data: ultimos, refetch: refetchUltimos } = useQuery({
    queryKey: ['asaas-jobs', cycleId], queryFn: () => billingApi.asaasJobs(cycleId).then(r => r.data),
    enabled: !!cycleId, staleTime: 0,
  })
  useEffect(() => { if (job && job.status !== 'rodando') refetchUltimos() }, [job?.status]) // eslint-disable-line react-hooks/exhaustive-deps

  const validar = async (f, cid) => {
    if (!f || !cid) return
    setValidando(true); setRes(null); setJobId(null)
    try {
      const fd = new FormData(); fd.append('planilha', f)
      setRes((await billingApi.validateImport(cid, fd)).data)
    } catch (e) {
      toast.error(e.response?.data?.detail || 'Não foi possível ler a planilha')
    } finally { setValidando(false) }
  }
  const escolher = e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) { setFile(f); validar(f, cycleId) } }
  const trocarCiclo = v => { setCycleId(v); if (file) validar(file, v) }

  const itens = res?.itens || []
  const vaoSubir = itens.filter(i => i.situacao !== 'erro' && i.incluir)
  const ficamFora = itens.length - vaoSubir.length
  const semCadastro = itens.filter(i => (i.mensagens || []).some(m => m.includes('não encontrado no Asaas'))).length
  const valorSubir = vaoSubir.reduce((a, i) => a + (i.valor || 0), 0)

  const iniciar = async simular => {
    setIniciando(true)
    try {
      const fd = new FormData()
      fd.append('planilha', file)
      fd.append('excluir', JSON.stringify(itens.filter(i => !(i.situacao !== 'erro' && i.incluir)).map(i => i.linha)))
      fd.append('simular', simular ? '1' : '0')
      if (!simular) fd.append('confirmar', frase)
      const r = await billingApi.asaasCreate(cycleId, fd)
      setJobId(r.data.job_id); setConfirmar(false); setFrase('')
      toast.success(simular ? 'Simulação iniciada' : 'Lançamento iniciado')
    } catch (e) {
      toast.error(e.response?.data?.detail || 'Não foi possível iniciar')
    } finally { setIniciando(false) }
  }
  const baixarInconsistencias = async id => {
    try {
      const r = await billingApi.asaasInconsistencias(id)
      baixar(r.data, `Inconsistencias_Asaas_${String(ciclo?.month).padStart(2, '0')}_${ciclo?.year}.xlsx`)
    } catch (e) { toast.error('Não foi possível gerar a planilha de inconsistências') }
  }
  const refazer = async () => {
    try { await billingApi.asaasRetry(jobId); refetchJob(); toast.success('Tentando de novo os que falharam') }
    catch (e) { toast.error(e.response?.data?.detail || 'Não foi possível refazer') }
  }
  const cancelar = async () => { try { await billingApi.asaasCancel(jobId); refetchJob() } catch { toast.error('Erro ao cancelar') } }

  const pct = job?.total ? Math.round(100 * (job.feitos || 0) / job.total) : 0

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="gs-page-title">Lançamento de boletos (Asaas)</h1>
          <p className="text-sm text-gray-500">Suba a planilha no modelo de importação do Asaas: o sistema confere e lança os boletos direto no Asaas.</p>
        </div>
        {amb && (
          <span className={`px-3 py-1 rounded-full text-xs font-bold ${producao ? 'bg-red-100 text-red-700' : 'bg-amber-100 text-amber-800'}`}
            title={amb.host}>
            {producao ? 'PRODUÇÃO — boletos de verdade' : 'SANDBOX — ambiente de teste do Asaas'}
          </span>
        )}
      </div>

      <div className="gs-card p-5 space-y-4">
        <div className="flex flex-wrap items-center gap-3">
          <label className="text-sm text-gray-600">Ciclo
            <select value={cycleId} onChange={e => trocarCiclo(e.target.value)} className="ml-2 border border-gray-200 rounded-lg px-3 py-1.5 text-sm bg-white">
              {aprovados.map(c => <option key={c.id} value={c.id}>{MESES[c.month]}/{c.year}</option>)}
            </select>
          </label>
          <label className={`gs-btn gs-btn-outline gs-btn-sm cursor-pointer flex items-center gap-1.5 ${!cycleId ? 'opacity-50 pointer-events-none' : ''}`}>
            {validando ? <Loader2 size={14} className="animate-spin" /> : <Upload size={14} />}
            {file ? 'Trocar planilha' : 'Subir planilha'}
            <input type="file" accept=".xlsx" className="hidden" onChange={escolher} disabled={validando || !cycleId} />
          </label>
          <span className="text-sm text-gray-500 truncate max-w-md">{file ? file.name : 'Importacao_Cobrancas_ASAAS (.xlsx)'}</span>
        </div>

        {res && (<>
          <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
            <Card label="Linhas na planilha">{fmtN(itens.length)}</Card>
            <Card label="Vão ser lançados" tone="text-green-700">{fmtN(vaoSubir.length)} · {fmt(valorSubir)}</Card>
            <Card label="Ficam de fora" tone={ficamFora ? 'text-amber-600' : 'text-gray-800'}>{fmtN(ficamFora)}</Card>
            <Card label="Sem cadastro no Asaas" tone={semCadastro ? 'text-red-600' : 'text-gray-800'}>{fmtN(semCadastro)}</Card>
            <Card label="Planilha × ciclo" tone={Math.abs(res.resumo?.diferenca || 0) > 0.01 ? 'text-red-600' : 'text-green-700'}>{fmt(res.resumo?.diferenca)}</Card>
          </div>
          <p className="text-xs text-gray-500">
            Ficam de fora as linhas com erro e as que já têm boleto no mês (Itaú ou Asaas), para não cobrar em dobro.
            {producao ? ' Cliente sem cadastro no Asaas não recebe boleto.' : ' No sandbox, o cliente que não existe é criado só para o teste.'}
            {' '}Tudo o que não for lançado sai na <b>planilha de inconsistências</b>, com o motivo.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <button onClick={() => iniciar(true)} disabled={iniciando || !vaoSubir.length || job?.status === 'rodando'}
              className="gs-btn gs-btn-outline flex items-center gap-1.5 disabled:opacity-50"><FlaskConical size={14} /> Simular (não cria nada)</button>
            <button onClick={() => (producao ? setConfirmar(true) : iniciar(false))} disabled={iniciando || !vaoSubir.length || job?.status === 'rodando'}
              className="gs-btn gs-btn-green flex items-center gap-1.5 disabled:opacity-50"><PlayCircle size={14} /> Lançar {fmtN(vaoSubir.length)} boletos{producao ? '' : ' no sandbox'}</button>
          </div>
        </>)}
      </div>

      {job && (
        <div className="gs-card p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="gs-section-title text-base">{job.simular ? 'Simulação' : 'Lançamento'} nº {job.id} · {job.ambiente === 'producao' ? 'produção' : 'sandbox'}</h2>
            <span className="text-sm text-gray-500">{job.status === 'rodando' ? `${fmtN(job.feitos)} de ${fmtN(job.total)}…` : job.status === 'concluido' ? 'Concluído' : job.status === 'cancelado' ? 'Cancelado' : 'Erro'}</span>
          </div>
          <div className="h-2 rounded-full bg-gray-100 overflow-hidden"><div className="h-2 bg-green-500 transition-all" style={{ width: `${pct}%` }} /></div>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <Card label={job.simular ? 'Seriam criados' : 'Criados'} tone="text-green-700">{fmtN(job.simular ? (job.total - (job.nao_lancados ?? 0)) : job.criadas)}</Card>
            <Card label="Já existiam">{fmtN(job.existentes)}</Card>
            <Card label="Com erro" tone={job.erros ? 'text-red-600' : 'text-gray-800'}>{fmtN(job.erros)}</Card>
            <Card label="Não lançados (inconsistências)" tone={job.nao_lancados ? 'text-amber-600' : 'text-gray-800'}>{job.nao_lancados == null ? '…' : fmtN(job.nao_lancados)}</Card>
          </div>
          {job.mensagem && <p className="text-sm text-red-600">{job.mensagem}</p>}
          <div className="flex flex-wrap gap-2">
            {job.status === 'rodando' && <button onClick={cancelar} className="gs-btn gs-btn-outline gs-btn-sm flex items-center gap-1.5"><XCircle size={14} /> Parar</button>}
            {job.status !== 'rodando' && job.erros > 0 && !job.simular && <button onClick={refazer} className="gs-btn gs-btn-outline gs-btn-sm flex items-center gap-1.5"><RotateCcw size={14} /> Tentar de novo os que falharam</button>}
            {job.status !== 'rodando' && job.nao_lancados > 0 && <button onClick={() => baixarInconsistencias(job.id)} className="gs-btn gs-btn-green gs-btn-sm flex items-center gap-1.5"><Download size={14} /> Baixar planilha de inconsistências</button>}
          </div>
        </div>
      )}

      {(ultimos || []).length > 0 && (
        <div className="gs-card p-5">
          <h2 className="gs-section-title text-sm mb-2">Últimas execuções deste ciclo</h2>
          <div className="divide-y divide-gray-50 text-sm">
            {ultimos.map(u => (
              <div key={u.id} className="flex flex-wrap items-center gap-3 py-2">
                <span className="text-gray-700">nº {u.id} · {u.simular ? 'simulação' : 'lançamento'} · {u.ambiente === 'producao' ? 'produção' : 'sandbox'}</span>
                <span className="text-gray-500">{fmtN(u.criadas)} criados · {fmtN(u.existentes)} já existiam · {fmtN(u.erros)} com erro</span>
                <span className="text-xs text-gray-400">{u.iniciado_em ? new Date(u.iniciado_em).toLocaleString('pt-BR') : ''}</span>
                <button onClick={() => setJobId(u.id)} className="ml-auto text-xs underline text-gray-500 hover:text-gray-800">ver</button>
                {u.status !== 'rodando' && u.nao_lancados > 0 && <button onClick={() => baixarInconsistencias(u.id)} className="text-xs underline text-green-700">inconsistências ({fmtN(u.nao_lancados)})</button>}
              </div>
            ))}
          </div>
        </div>
      )}

      {confirmar && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="gs-card w-full max-w-md p-6 space-y-4">
            <h2 className="gs-section-title text-base text-red-700">Lançar boletos em PRODUÇÃO</h2>
            <p className="text-sm text-gray-600">Vão ser criados <b>{fmtN(vaoSubir.length)} boletos de verdade</b> no Asaas ({fmt(valorSubir)}), ciclo {MESES[ciclo?.month]}/{ciclo?.year}. Para confirmar, digite <b>{FRASE}</b>:</p>
            <input value={frase} onChange={e => setFrase(e.target.value)} className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm" placeholder={FRASE} />
            <div className="flex justify-end gap-2">
              <button onClick={() => { setConfirmar(false); setFrase('') }} className="gs-btn gs-btn-outline gs-btn-sm">Cancelar</button>
              <button onClick={() => iniciar(false)} disabled={frase !== FRASE || iniciando} className="gs-btn gs-btn-sm bg-red-600 text-white disabled:opacity-50">Lançar boletos</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
