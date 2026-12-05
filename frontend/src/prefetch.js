// Pré-carregamento em segundo plano (05/12/2026 — pedido do Diego: trocar de tela rápido sem perder o certo).
// 1) Baixa o código das telas do menu do módulo aberto, quando o navegador está ocioso.
// 2) Pré-busca os dados da Comunicação de Cobrança (Carteira), que é a tela mais pesada.
// Nada aqui muda o que a tela mostra: os dados continuam sendo conferidos e atualizados a cada visita
// (staleTime 60s nas próprias telas); isto só evita a espera do primeiro carregamento.
import { cobrancaApi } from './services/api'

const PAGINAS = {
  '/dashboard':          () => import('./pages/dashboard/AnalystDashboard'),
  '/faturamento':        () => import('./pages/billing/BillingPage'),
  '/atencao':            () => import('./pages/billing/AttentionPage'),
  '/lancamento-asaas':   () => import('./pages/billing/LancamentoAsaasPage'),
  '/cobranca':           () => import('./pages/cobranca/CobrancaPage'),
  '/ajustes':            () => import('./pages/billing/AdjustmentsPage'),
  '/comissao-analistas': () => import('./pages/billing/AnalystCommissionPage'),
  '/clientes':           () => import('./pages/clients/ClientsPage'),
  '/configuracoes':      () => import('./pages/settings/SettingsPage'),
}

// Tempo que os dados da Carteira ficam guardados no navegador depois de sair da tela (antes: 5 min, padrão).
export const CARTEIRA_GUARDA_MS = 30 * 60 * 1000
export const carteiraQuery = {
  queryKey: ['cobranca-carteira'],
  queryFn: () => cobrancaApi.carteira().then(x => x.data),
  staleTime: 60000,
  gcTime: CARTEIRA_GUARDA_MS,
}

const quandoOcioso = fn => (window.requestIdleCallback ? window.requestIdleCallback(fn, { timeout: 4000 }) : setTimeout(fn, 1500))

export function preCarregar({ rotas = [], qc, podeCobranca = false }) {
  quandoOcioso(() => {
    rotas.forEach(r => { try { PAGINAS[r]?.().catch(() => {}) } catch { /* sem efeito na tela */ } })
    if (podeCobranca && qc) qc.prefetchQuery(carteiraQuery).catch(() => {})
  })
}
