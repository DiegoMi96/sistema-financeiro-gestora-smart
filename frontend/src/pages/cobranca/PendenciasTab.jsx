import { useState, useEffect } from 'react'
import { useQuery } from '@tanstack/react-query'
import { MailX, FileText, ShieldCheck, Receipt, Clock, CalendarX, X } from 'lucide-react'
import { cobrancaApi } from '../../services/api'
import DevolvidosTab from './DevolvidosTab'

// Aba Pendências (Cobrança v2, Parte 2): o que trava a cobrança, num lugar só.
// Tudo calculado no navegador a partir da Carteira (mesma consulta, já em cache) + e-mails devolvidos.
const brl = v => (v ?? 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
const dt = iso => new Date(iso + 'T12:00:00')

export default function PendenciasTab({ irCarteira, irAba, onChange }) {
  const [dev, setDev] = useState(false)
  const { data, isLoading } = useQuery({ queryKey: ['cobranca-carteira'], queryFn: () => cobrancaApi.carteira().then(x => x.data), staleTime: 60000 })
  const { data: inval } = useQuery({ queryKey: ['cobranca-invalidos'], queryFn: () => cobrancaApi.emailsInvalidos().then(r => r.data), staleTime: 0 })
  useEffect(() => {
    if (!dev) return
    const esc = e => e.key === 'Escape' && setDev(false)
    window.addEventListener('keydown', esc); return () => window.removeEventListener('keydown', esc)
  }, [dev])

  if (isLoading || !data) return <div className="card" style={{ padding: 40, textAlign: 'center' }}><span className="muted">Carregando as pendências…</span></div>

  const h = dt(data.hoje)
  const cli = r => data.clientes?.[r.id || r.doc]
  const abertos = data.linhas.filter(r => r.s === 'aberto')
  const nCli = a => new Set(a.map(r => r.id || r.doc)).size
  const soma = a => a.reduce((x, r) => x + (r.val || 0), 0)
  const dias = r => Math.round((dt(r.v) - h) / 864e5)

  const semEmail = abertos.filter(r => !cli(r)?.email)
  const semPdf = abertos.filter(r => r.b === 'Itaú' && !r.pdf && r.v && dias(r) >= 0)
  const conferir = abertos.filter(r => r.conf)
  const ultCiclo = data.ciclos?.[0]?.rot
  const semBoleto = data.linhas.filter(r => r.s === 'semboleto' && r.c === ultCiclo)
  const devolvidos = (inval || []).filter(i => !i.liberado)
  const v7 = abertos.filter(r => r.v && dias(r) < -7)
  const fr = data.frescor || {}

  const P = [
    ['ve', MailX, nCli(semEmail), 'clientes sem e-mail', `Não recebem nenhuma cobrança · ${brl(soma(semEmail))} em aberto.`, 'Ver clientes', () => irCarteira({ pend: 'semEmail' })],
    ['hj', FileText, semPdf.length, 'boletos do Itaú sem PDF', 'O e-mail com o boleto fica travado até vincular o PDF.', 'Vincular PDFs', () => irAba('boletos')],
    ['hj', ShieldCheck, conferir.length, 'boletos para conferir com o ciclo', 'Valor/cliente não bate exatamente com o ciclo aprovado. O analista valida ou corrige.', 'Conferir', () => irCarteira({ pend: 'conferir' })],
    ['tot', Receipt, nCli(semBoleto), 'clientes do ciclo sem boleto emitido', `Faturados no ciclo ${data.ciclos?.[0]?.nome || '—'}, sem boleto no Asaas nem no Itaú.`, 'Ver no ciclo', () => irCarteira({ ciclo: ultCiclo || '', sit: 'semboleto' })],
    ['ve', MailX, devolvidos.length, 'e-mails devolvidos', 'Endereço inválido — corrija no cadastro do cliente e libere.', 'Ver devolvidos', () => setDev(true)],
    ['tot', Clock, v7.length, 'vencidos há mais de 7 dias', 'Passaram de todas as etapas — cobrança manual ou e-mail pela Carteira.', 'Abrir na Carteira', () => irCarteira({ pend: 'v7' })],
    ['hj', CalendarX, fr.itau_ok ? '—' : '!', fr.itau_ok ? 'Planilha do Itaú em dia' : 'Planilha do Itaú com mais de 3 dias',
      fr.itau_ok ? 'Aparece aqui quando a planilha do Painel ficar velha: a situação do Itaú pode estar desatualizada.' : 'A situação do Itaú pode estar desatualizada e os boletos do Itaú não entram na fila. Suba a planilha nova no Painel.',
      'Ir para o Painel', () => { window.location.href = '/dashboard' }],
  ]

  return (
    <>
      <div className="pend-grid">
        {P.map(([tom, Ic, n, t, d, b, go]) => (
          <div key={t} className={`pend-card kc2 ${tom}`}>
            <div className="ic"><Ic /></div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div className="pd-t"><b className="pd-n">{typeof n === 'number' ? n.toLocaleString('pt-BR') : n}</b> {t}</div>
              <div className="muted" style={{ fontSize: 13, marginTop: 3 }}>{d}</div>
            </div>
            <button className="btn sm" onClick={go}>{b}</button>
          </div>
        ))}
      </div>
      {dev && (
        <div className="modal-bg" style={{ display: 'flex' }} onClick={() => setDev(false)}>
          <div className="modal" onClick={e => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
              <h2 style={{ margin: 0, fontSize: 18 }}>E-mails devolvidos</h2>
              <button className="btn link" onClick={() => setDev(false)} title="Fechar (Esc)"><X size={16} /></button>
            </div>
            <DevolvidosTab onChange={onChange} />
          </div>
        </div>
      )}
    </>
  )
}
