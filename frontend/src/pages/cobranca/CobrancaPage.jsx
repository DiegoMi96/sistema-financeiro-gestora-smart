import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { RefreshCw, ShieldAlert, Wallet, Send, Layers, Landmark, MessageCircle, AlertCircle, PauseCircle, Settings } from 'lucide-react'
import toast from 'react-hot-toast'
import { cobrancaApi } from '../../services/api'
import { useAuth } from '../../contexts/AuthContext'
import FilaTab from './FilaTab'
import ReguaTab from './ReguaTab'
import PausasTab from './PausasTab'
import PendenciasTab from './PendenciasTab'
import BoletosItauTab from './BoletosItauTab'
import WhatsAppTab from './WhatsAppTab'
import ConfigTab from './ConfigTab'
import CarteiraTab from './CarteiraTab'
import './cobranca.css'

const quando = iso => {
  if (!iso) return 'nunca'
  const h = (Date.now() - new Date(iso).getTime()) / 36e5
  if (h < 1) return `há ${Math.max(1, Math.round(h * 60))} min`
  if (h < 48) return `há ${Math.round(h)} h`
  return new Date(iso).toLocaleDateString('pt-BR')
}

// Régua de cobrança: o analista confere e aprova a fila; nada é enviado sem aprovação e sem a chave geral ligada.
export default function CobrancaPage() {
  const { can } = useAuth()
  const admin = can('can_approve_billing')
  const qc = useQueryClient()
  const [tab, setTab] = useState('carteira')
  const [preset, setPreset] = useState(null)   // filtro vindo de um botão da Pendências
  const irCarteira = p => { setPreset({ ...p, _k: Date.now() }); setTab('carteira') }
  const irAba = k => { setPreset(null); setTab(k) }
  const [gerando, setGerando] = useState(false)

  const { data: r } = useQuery({ queryKey: ['cobranca-resumo'], queryFn: () => cobrancaApi.resumo().then(x => x.data), staleTime: 0, refetchInterval: 30000 })
  const refresh = () => { qc.invalidateQueries({ queryKey: ['cobranca-resumo'] }); qc.invalidateQueries({ queryKey: ['cobranca-envios'] }); qc.invalidateQueries({ queryKey: ['cobranca-carteira'] }) }

  const gerar = async () => {
    setGerando(true)
    try {
      const { data } = await cobrancaApi.gerar()
      toast.success(data.total_criados ? `${data.total_criados} novo(s) item(ns) na fila` : 'Fila já está atualizada')
      if (!data.frescor.asaas_ok) toast.error('Dados do Asaas desatualizados: boletos do Asaas não entraram na fila')
      if (!data.frescor.itau_ok) toast.error('Planilha do Itaú desatualizada: boletos do Itaú não entraram na fila')
      refresh()
    } catch (e) { toast.error(e.response?.data?.detail || 'Erro ao atualizar a fila') }
    finally { setGerando(false) }
  }

  const tabs = [['carteira', 'Carteira', Wallet], ['fila', 'Fila de envios', Send], ['regua', 'Régua', Layers], ['pend', 'Pendências', AlertCircle], ['boletos', 'Boletos Itaú', Landmark],
    ['whatsapp', 'WhatsApp', MessageCircle], ['pausas', 'Pausas', PauseCircle], ...(admin ? [['config', 'Configuração', Settings]] : [])]
  const pend = r?.contagem?.pendente || 0
  const conferir = r?.contagem?.conferir || 0
  const semBoleto = r?.contagem?.sem_boleto || 0
  const fr = r?.frescor
  const statusEnvio = !r ? '' : `Envio ${r.envio_ativo ? 'ligado' : 'desligado'}${r.modo_teste ? ' · modo teste' : ''}`
  const alertas = !r ? [] : [
    !r.smtp_configurado && 'E-mail não configurado',
    r.whatsapp?.pausado_motivo && `WhatsApp pausado: ${r.whatsapp.pausado_motivo}`,
    !fr?.asaas_ok && 'Dados do Asaas desatualizados: boletos do Asaas não entram na fila',
    !fr?.itau_ok && 'Planilha do Itaú desatualizada: boletos do Itaú não entram na fila',
  ].filter(Boolean)

  return (
    <div className="cob2">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginBottom: 6 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <h1 className="ttl-main">Comunicação de Cobrança</h1>
          {r && <span className={`pill ${r.envio_ativo && !r.modo_teste ? 'ok' : 'warn'}`}
            title={r.modo_teste ? `Modo teste: quando enviar, tudo vai para ${r.email_teste}` : r.envio_ativo ? 'Os e-mails aprovados estão sendo enviados aos clientes' : 'Envio desligado: nada sai'}>
            <span className="dot" />{statusEnvio}</span>}
          {r?.whatsapp?.configurado && !r.whatsapp.pausado_motivo && <span className={`pill ${r.whatsapp.ativo ? 'ok' : 'off'}`}><span className="dot" />WhatsApp {r.whatsapp.ativo ? 'ligado' : 'desligado'}</span>}
        </div>
        <button onClick={gerar} disabled={gerando} className="btn" title="Atualiza a carteira e gera a fila do dia (nada é enviado)">
          <RefreshCw size={14} className={gerando ? 'animate-spin' : ''} style={{ verticalAlign: '-2px', marginRight: 6 }} />Atualizar dados
        </button>
      </div>
      {r && <div className="muted" style={{ marginBottom: 14, fontSize: 13 }} title="Asaas atualiza sozinho pela API; o Itaú pela planilha que o analista sobe no Painel">
        Asaas atualizado {quando(fr?.asaas_em)} · Itaú pela planilha {fr?.itau_em ? 'de ' + new Date(fr.itau_em).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '—'} · envia em dias úteis, {r.horario?.inicio}–{r.horario?.fim}{r.horario?.agora_dentro ? '' : ` (próxima janela: ${r.horario?.proximo_envio})`} · hoje: {r.enviados_hoje} de {r.limite_diario} e-mails
      </div>}
      {alertas.map(a => <div key={a} className="pill" style={{ background: '#FEF2F2', color: '#991B1B', borderColor: '#FECACA', marginRight: 8, marginBottom: 10 }}><ShieldAlert size={13} />{a}</div>)}

      <div className="tabs">
        {tabs.map(([k, l, Ic]) => (
          <div key={k} className={`tab ${tab === k ? 'on' : ''}`} onClick={() => irAba(k)}>
            <Ic className="i" />{l}
            {k === 'fila' && pend > 0 && <span className="badge b-a">{pend}</span>}
            {k === 'fila' && conferir > 0 && <span className="badge b-o" title="Conferir com o ciclo">{conferir}</span>}
            {k === 'boletos' && semBoleto > 0 && <span className="badge b-r">{semBoleto}</span>}
          </div>
        ))}
      </div>

      {tab === 'carteira' && <CarteiraTab key={preset?._k || 0} preset={preset} onChange={refresh} />}
      {tab === 'pend' && <div className="neutro"><PendenciasTab irCarteira={irCarteira} irAba={irAba} onChange={refresh} /></div>}
      {tab === 'fila' && <div className="neutro"><FilaTab resumo={r} onChange={refresh} irAba={irAba} /></div>}
      {tab === 'regua' && <div className="gs-card overflow-hidden"><ReguaTab admin={admin} /></div>}
      {tab === 'boletos' && <div className="neutro"><BoletosItauTab onChange={refresh} /></div>}
      {tab === 'whatsapp' && <div className="neutro"><WhatsAppTab resumo={r} /></div>}
      {tab === 'pausas' && <div className="neutro"><PausasTab onChange={refresh} /></div>}
      {tab === 'config' && admin && <div className="neutro"><div className="card" style={{ padding: 0 }}><ConfigTab onChange={refresh} /></div></div>}
    </div>
  )
}
