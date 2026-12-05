import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, X, HelpCircle, Clock, CheckCircle2, XCircle, PhoneOff, MessageCircle } from 'lucide-react'
import toast from 'react-hot-toast'
import { cobrancaApi } from '../../services/api'
import { horaBR } from './ui'
import { Card } from './CarteiraTab'
import { Filtros, useOrdem, Pager } from './v2ui'

const ST = {
  aceitou:         { rotulo: 'Autorizou', cls: 'b-g' },
  pedido_enviado:  { rotulo: 'Aguardando resposta', cls: 'b-b' },
  respondeu_outro: { rotulo: 'Respondeu outra coisa', cls: 'b-a' },
  recusou:         { rotulo: 'Não quer WhatsApp', cls: 'b-r' },
  sem_whatsapp:    { rotulo: 'Número sem WhatsApp', cls: 'b-x' },
}
const FILTROS = [['', 'Todas'], ['respondeu_outro', 'Precisam de decisão'], ['pedido_enviado', 'Aguardando resposta'], ['aceitou', 'Autorizou'], ['recusou', 'Não quer WhatsApp'], ['sem_whatsapp', 'Número sem WhatsApp']]
const COLS = [
  { k: 'nome', l: 'Cliente', v: a => a.nome },
  { k: 'tel', l: 'Telefone', v: a => a.telefone },
  { k: 'st', l: 'Situação', v: a => a.status },
  { k: 'resp', l: 'Resposta do cliente', v: a => a.respondido_em || '' },
]

// Aba WhatsApp (layout v2, neutro): autorizações de cada cliente. Mesmas funções de antes.
export default function WhatsAppTab({ resumo }) {
  const qc = useQueryClient()
  const [st, setSt] = useState('')
  const [busca, setBusca] = useState('')
  const [page, setPage] = useState(1)
  const [por, setPor] = useState(50)
  const { th, aplicar } = useOrdem('nome')
  const { data } = useQuery({
    queryKey: ['cobranca-autorizacoes', st, busca, page, por],
    queryFn: () => cobrancaApi.autorizacoes({ status: st || undefined, search: busca, page, limit: por }).then(r => r.data),
    staleTime: 0, placeholderData: prev => prev,
  })
  const wa = resumo?.whatsapp
  const c = wa?.consent || {}
  const decidir = async (id, status) => {
    let motivo = ''
    if (status === 'aceitou') {
      motivo = (window.prompt('Como e quando o cliente autorizou? (ex.: respondeu por e-mail em 24/10) — fica registrado na auditoria') || '').trim()
      if (motivo.length < 5) { toast.error('Informe como e quando o cliente autorizou.'); return }
    }
    try { await cobrancaApi.decidirAutorizacao(id, status, motivo); toast.success(status === 'aceitou' ? 'Marcado como autorizado' : 'Marcado como não quer WhatsApp'); qc.invalidateQueries({ queryKey: ['cobranca-autorizacoes'] }); qc.invalidateQueries({ queryKey: ['cobranca-resumo'] }) }
    catch (e) { toast.error(e.response?.data?.detail || 'Erro ao salvar') }
  }
  const filtra = k => { setSt(st === k ? '' : k); setPage(1) }
  const itens = aplicar(data?.itens || [], COLS)
  const n = v => String(v ?? 0)

  return (
    <div>
      {!wa?.ativo && <div className="aviso-off"><MessageCircle /><div><b>WhatsApp desligado.</b> Os pedidos de autorização e as mensagens só saem quando ligar em Configuração e cadastrar os templates aprovados na Umbler. O e-mail é sempre obrigatório; o WhatsApp é adicional, só para quem autorizou.</div></div>}
      <div className="kc c5">
        <Card k="hj" icon={<HelpCircle />} titulo="Precisam de decisão" valor={n(c.respondeu_outro)} sub="responderam outra coisa" alvo="respondeu_outro" ativo={st} onTop={() => filtra('respondeu_outro')} dica={<><b>O que é</b>Clientes que responderam algo que não é Sim nem Não. O analista lê e decide.</>} />
        <Card k="tot" icon={<Clock />} titulo="Aguardando" valor={n(c.pedido_enviado)} sub="pedido enviado" alvo="pedido_enviado" ativo={st} onTop={() => filtra('pedido_enviado')} dica={<><b>O que é</b>Já receberam o pedido de autorização e ainda não responderam.</>} />
        <Card k="av" icon={<CheckCircle2 />} titulo="Autorizaram" valor={n(c.aceitou)} sub="recebem pelo WhatsApp" alvo="aceitou" ativo={st} onTop={() => filtra('aceitou')} dica={<><b>O que é</b>Aceitaram receber cobrança pelo WhatsApp, além do e-mail.</>} />
        <Card k="ve" icon={<XCircle />} titulo="Recusaram" valor={n(c.recusou)} sub="só e-mail" alvo="recusou" ativo={st} onTop={() => filtra('recusou')} dica={<><b>O que é</b>Não querem WhatsApp. Só um gestor pode mudar isso.</>} />
        <Card k="tot" icon={<PhoneOff />} titulo="Sem WhatsApp" valor={n(c.sem_whatsapp)} sub="número não tem WhatsApp" alvo="sem_whatsapp" ativo={st} onTop={() => filtra('sem_whatsapp')} dica={<><b>O que é</b>O telefone do cadastro não tem WhatsApp. Corrija em Clientes.</>} />
      </div>
      <Filtros
        campos={[
          { l: 'Situação', ico: 'sit', el: <select value={st} onChange={e => { setSt(e.target.value); setPage(1) }} style={{ width: '100%', minWidth: 0 }}>{FILTROS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select> },
          { l: 'Buscar', ico: 'busca', el: <input type="text" value={busca} placeholder="Buscar cliente" onChange={e => { setBusca(e.target.value); setPage(1) }} style={{ width: '100%', minWidth: 0 }} /> },
        ]}
        tags={[...(st ? [['Situação: ' + FILTROS.find(f => f[0] === st)[1], () => setSt('')]] : []), ...(busca ? [['Busca: ' + busca, () => setBusca('')]] : [])]}
        limpar={() => { setSt(''); setBusca(''); setPage(1) }} />
      <div className="tbl"><table>
        <thead><tr>{COLS.map(th)}<th className="r">Ações</th></tr></thead>
        <tbody>
          {!itens.length && <tr><td colSpan={5} className="c muted" style={{ padding: 30 }}>{!data ? 'Carregando…' : 'Nenhum cliente nesta lista ainda. Os pedidos de autorização aparecem aqui depois de enviados.'}</td></tr>}
          {itens.map(a => {
            const s = ST[a.status] || { rotulo: a.status, cls: 'b-x' }
            return (
              <tr key={a.id_smart}>
                <td><div className="gs-nome" title={a.nome}>{a.nome}</div><div className="gs-id">{a.id_smart}</div></td>
                <td style={{ whiteSpace: 'nowrap' }}>{a.telefone || '—'}</td>
                <td><span className={`badge ${s.cls}`}>{s.rotulo}</span>{a.origem === 'manual' && <div className="muted" style={{ fontSize: 12 }}>marcado pelo analista</div>}</td>
                <td style={{ maxWidth: 300, whiteSpace: 'normal' }}>{a.resposta_texto ? `“${a.resposta_texto}”` : <span className="muted">—</span>}{a.respondido_em && <div className="muted" style={{ fontSize: 12 }}>{horaBR(a.respondido_em)}</div>}</td>
                <td className="r" style={{ whiteSpace: 'nowrap' }}>
                  {a.status !== 'aceitou' && <button className="btn sm g" onClick={() => decidir(a.id_smart, 'aceitou')}><Check size={12} />Autorizou</button>}{' '}
                  {a.status !== 'recusou' && <button className="btn sm" onClick={() => decidir(a.id_smart, 'recusou')}><X size={12} />Não quer</button>}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table></div>
      {data && <Pager page={page} pages={data.pages || 1} total={data.total} por={por} setPor={setPor} setPage={setPage} />}
    </div>
  )
}
