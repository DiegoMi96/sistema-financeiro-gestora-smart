import { useState, useEffect } from 'react'
import { Outlet, NavLink, useNavigate, useLocation } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { preCarregar } from '../../prefetch'
import { useAuth } from '../../contexts/AuthContext'
import { useModule } from '../../contexts/ModuleContext'
import api from '../../services/api'
import {
  LayoutDashboard, FileText, Users, LogOut,
  LayoutGrid, AlertCircle, TrendingUp,
  Settings, SlidersHorizontal, Menu, ChevronRight, ChevronLeft,
  Truck, BarChart2, LineChart, Contact, UserCog, AlertTriangle, Percent, Send, Receipt
} from 'lucide-react'

const NAV_ICONS = {
  '/faturamento':                 FileText,
  '/clientes':        Contact,
  '/ajustes':         AlertTriangle,
  '/atencao':         SlidersHorizontal,
  '/cobranca':        Send,
  '/comissao-analistas': Percent,
  '/contestacao':     AlertCircle,
  '/logistica':       Truck,
  '/controladoria':   BarChart2,
  '/dashboard':       LayoutDashboard,
  '/usuarios':        Users,
  '/configuracoes':   Settings,
  '/lancamento-asaas': Receipt,
  '/organograma':                Users,
  '/organograma/gerenciar':      UserCog,
  '/controladoria/indicadores':  LineChart,
}

const NAV_SECTIONS = {
  '/dashboard':                   'PAINÉIS',
  '/faturamento':                 'MÓDULOS',
  '/clientes':                    'MÓDULOS',
  '/ajustes':                     'MÓDULOS',
  '/atencao':                     'MÓDULOS',
  '/cobranca':                    'MÓDULOS',
  '/comissao-analistas':          'MÓDULOS',
  '/contestacao':                 'MÓDULOS',
  '/logistica':                   'MÓDULOS',
  '/controladoria':               'MÓDULOS',
  '/usuarios':                    'CONFIGURAÇÕES',
  '/configuracoes':               'CONFIGURAÇÕES',
  '/lancamento-asaas':            'CONFIGURAÇÕES',
}

const PAGE_TITLES = {
  '/faturamento':     'Faturamento',
  '/clientes':        'Clientes',
  '/ajustes':         'Contestações de Cobrança',
  '/atencao':         'Regras de Faturamento',
  '/cobranca':        'Comunicação de Cobrança',
  '/comissao-analistas': 'Comissionamento',
  '/dashboard':       'Painel',
  '/usuarios':        'Usuários',
  '/configuracoes':   'Configurações',
  '/lancamento-asaas': 'Importação de Boletos',
  '/contestacao':     'Contestação',
}

const BG  = '#FFFFFF'
const BDR = '1px solid #E5E9ED'
const GRN = '#3CB54A'

export default function Layout() {
  const { user, logout, can } = useAuth()
  const { currentModule, availableModules, clearModule } = useModule()
  const navigate  = useNavigate()
  const location  = useLocation()

  const { data: appCfg } = useQuery({
    queryKey: ['settings'],
    queryFn: () => api.get('/settings').then(r => r.data),
    staleTime: 1000 * 60 * 10,
    retry: false,
  })
  const companyLogo = appCfg?.empresa_logo || null

  const [mobileOpen, setMobileOpen] = useState(false)
  const [collapsed,  setCollapsed]  = useState(
    () => localStorage.getItem('sidebar_collapsed') === 'true'
  )
  // showText defasado: some imediatamente ao recolher, aparece só após a sidebar abrir
  const [showText, setShowText] = useState(!collapsed)

  const toggleCollapsed = () =>
    setCollapsed(prev => {
      const next = !prev
      localStorage.setItem('sidebar_collapsed', String(next))
      if (next) {
        setShowText(false)           // recolhendo: some o texto na hora
      } else {
        setTimeout(() => setShowText(true), 160)  // expandindo: aguarda animação
      }
      return next
    })

  const handleLogout = () => { logout(); navigate('/login') }

  // pageBase = primeiro segmento da rota (ex.: '/controladoria')
  const pageBase  = '/' + location.pathname.split('/')[1]

  // Módulo efetivo do menu: derivado da URL, não apenas do módulo salvo na
  // sessão. Sem isto, após um F5 o menu podia mostrar um módulo (ex.:
  // Faturamento) enquanto o conteúdo era de outro (ex.: Controladoria /
  // Indicadores), porque o módulo ativo vinha do sessionStorage e podia estar
  // dessincronizado da rota. Regra: se a rota pertence a UM único módulo,
  // segue esse módulo; se é compartilhada (ex.: /faturamento e /clientes
  // aparecem em vários módulos), mantém o módulo ativo atual.
  const routeOwners = availableModules.filter(m =>
    (m.nav || []).some(item => ('/' + item.to.split('/')[1]) === pageBase)
  )
  const effectiveModule =
    routeOwners.length === 1
      ? routeOwners[0]
      : (routeOwners.find(m => m.id === currentModule?.id) || routeOwners[0] || currentModule)

  const navItems = effectiveModule?.nav || []
  // pré-carrega (em segundo plano) as telas do menu e os dados da Comunicação de Cobrança — 1x por módulo aberto
  const qc = useQueryClient()
  const rotasMenu = navItems.filter(i => !i.permission || can(i.permission)).map(i => i.to).join('|')
  useEffect(() => {
    if (!rotasMenu) return
    const rotas = rotasMenu.split('|')
    preCarregar({ rotas, qc, podeCobranca: rotas.includes('/cobranca') })
  }, [rotasMenu])  // eslint-disable-line react-hooks/exhaustive-deps
  const grouped  = navItems.reduce((acc, item) => {
    if (item.permission && !can(item.permission)) return acc
    if (item.roles    && !item.roles.includes(user?.role)) return acc
    const section = item.section || NAV_SECTIONS[item.to] || 'MENU'
    if (!acc[section]) acc[section] = []
    acc[section].push(item)
    return acc
  }, {})

  const pageTitle = PAGE_TITLES[pageBase] || effectiveModule?.label || ''
  const initials  = user?.name
    ? user.name.split(' ').map(w => w[0]).slice(0, 2).join('').toUpperCase()
    : '?'

  // Atenção: as strings 'lg:!w-14' e 'w-[232px]' devem aparecer completas para o Tailwind não purgar
  const sidebarW = collapsed ? 'lg:!w-14' : ''   // mobile always w-[232px] (05/12: menu 256→232px)

  return (
    <div className="flex h-screen overflow-hidden" style={{ background: '#F5F5F5' }}>

      {/* ── Backdrop mobile ──────────────────────────────── */}
      {mobileOpen && (
        <div
          className="fixed inset-0 bg-black/40 z-40 lg:hidden"
          onClick={() => setMobileOpen(false)}
        />
      )}

      {/* ══ SIDEBAR ══════════════════════════════════════ */}
      <aside
        className={`fixed inset-y-0 left-0 z-50 w-[232px] flex flex-col transition-all duration-200 ease-in-out lg:relative lg:flex-shrink-0 lg:translate-x-0 ${mobileOpen ? 'translate-x-0' : '-translate-x-full'} ${sidebarW}`}
        style={{ background: BG, borderRight: BDR }}
      >
        {/* ── Logo ────────────────────────────────────── */}
        <div
          className="flex items-center flex-shrink-0 overflow-hidden"
          style={{
            borderBottom: BDR,
            minHeight: 64,
            padding: showText ? '8px 14px' : '12px 0',
          }}
        >
          {/* Sem fallback em texto — pedido do Diego (21/08/2026): o texto
              "GESTORA/SMART" piscava como placeholder enquanto a query de
              settings carregava. Agora, enquanto não chega a imagem, não
              renderiza nada (em vez de mostrar e trocar depois). */}
          {!showText ? (
            companyLogo && (
              <div className="w-full flex justify-center">
                <img src={companyLogo} alt="Logo" style={{ width: 32, height: 32, objectFit: 'contain' }} />
              </div>
            )
          ) : companyLogo ? (
            // A imagem cadastrada tem bastante margem transparente ao redor
            // do desenho (confirmado: ~34% acima, ~27% abaixo do "SMART") —
            // por isso aumentar a altura só crescia espaço vazio, não o
            // desenho. Corta essa margem via CSS (recorte fixo, sem alterar
            // o arquivo original usado em Configurações/PDFs), com uma
            // margem de ~4px nos 4 lados pra não colar/cortar o "S" na
            // borda — pedido do Diego (21/08/2026), depois do 1º recorte
            // ter ficado sem respiro nenhum.
            <div style={{ width: 197, height: 48, overflow: 'hidden', position: 'relative' }}>
              <img
                src={companyLogo}
                alt="Logo"
                style={{ position: 'absolute', top: -31, left: 2, height: 104, width: 'auto' }}
              />
            </div>
          ) : null}
        </div>

        {/* ── Navegação ───────────────────────────────── */}
        <nav className="flex-1 overflow-y-auto overflow-x-hidden gs-nav-scroll" style={{ padding: '8px 0' }}>
          {Object.entries(grouped).map(([section, items], si) => (
            <div key={section} style={{ marginBottom: 6 }}>
              {/* Separador entre seções (04/12/2026) */}
              {si > 0 && <div style={{ borderTop: BDR, margin: showText ? '0 16px 6px' : '0 8px 6px' }} />}
              {showText && (
                <p style={{ display: 'flex', alignItems: 'center', gap: 7, color: '#4B5563', fontSize: 10.5, fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', padding: '0 16px', margin: '2px 0 4px' }}>
                  <span style={{ width: 3, height: 12, borderRadius: 2, background: GRN, flexShrink: 0 }} />
                  {section}
                </p>
              )}

              {items.map(({ to, label }) => {
                const Icon = NAV_ICONS[to] || FileText
                // end=true quando esta rota é prefixo de outra na mesma nav (ex: /organograma vs /organograma/gerenciar)
                const isParent = navItems.some(item => item.to !== to && item.to.startsWith(to + '/'))
                return (
                  <NavLink
                    key={to}
                    to={to}
                    end={isParent}
                    onClick={() => setMobileOpen(false)}
                    className="relative flex items-center group gs-nav-item"
                    style={({ isActive }) => ({
                      justifyContent:  showText ? 'flex-start' : 'center',
                      gap:             showText ? 8 : 0,
                      padding:         showText ? '4px 8px' : '5px 0',
                      margin:          showText ? '1px 6px' : '1px 0',
                      borderRadius:    8,
                      fontSize:        12.5,
                      fontWeight:      isActive ? 600 : 400,
                      color:           isActive ? GRN : '#4A5868',
                      background:      isActive ? 'rgba(60,181,74,0.12)' : 'transparent',
                      borderLeft:      isActive && showText ? `3px solid ${GRN}` : '3px solid transparent',
                      paddingLeft:     showText ? 8 : 0,
                      textDecoration:  'none',
                      transition:      'all 0.15s',
                      overflow:        'hidden',
                      whiteSpace:      'nowrap',
                    })}
                  >
                    {({ isActive }) => (<>
                    <span style={{
                      width: 22, height: 22, borderRadius: 7, flexShrink: 0,
                      display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                      background: isActive ? 'rgba(60,181,74,0.16)' : '#F1F3F5',
                    }}>
                      <Icon size={15} />
                    </span>
                    {showText && <span style={{ whiteSpace: 'normal', lineHeight: 1.25 }}>{label}</span>}

                    {/* Tooltip colapsado */}
                    {!showText && (
                      <span
                        className="pointer-events-none absolute opacity-0 group-hover:opacity-100 transition-opacity z-50"
                        style={{
                          left: '100%', top: '50%', transform: 'translateY(-50%)',
                          marginLeft: 10,
                          background: '#1F1F1F', color: '#F9FAFB',
                          border: '1px solid #333',
                          padding: '4px 10px', borderRadius: 6,
                          fontSize: 12, fontWeight: 500,
                          whiteSpace: 'nowrap',
                          boxShadow: '0 4px 12px rgba(0,0,0,0.5)',
                        }}
                      >
                        {label}
                      </span>
                    )}
                    </>)}
                  </NavLink>
                )
              })}
            </div>
          ))}
        </nav>

        {/* ── Trocar módulo ───────────────────────────── */}
        {availableModules.length > 1 && (
          <div style={{ padding: '0 8px 8px' }}>
            <button
              onClick={() => { clearModule(); navigate('/') }}
              title="Trocar módulo"
              style={{
                width: '100%', display: 'flex', alignItems: 'center',
                justifyContent: showText ? 'flex-start' : 'center',
                gap: showText ? 8 : 0,
                padding: showText ? '7px 10px' : '8px 0',
                borderRadius: 8, fontSize: 12, fontWeight: 500,
                color: '#6B7280', border: '1px dashed #D8DEE3',
                background: 'transparent', cursor: 'pointer', transition: 'background 0.15s',
              }}
              onMouseEnter={e => e.currentTarget.style.background = '#F3F4F6'}
              onMouseLeave={e => e.currentTarget.style.background = 'transparent'}
            >
              <LayoutGrid size={14} style={{ flexShrink: 0 }} />
              {showText && <span>Trocar módulo</span>}
            </button>
          </div>
        )}

        {/* ── Perfil + Sair ───────────────────────────── */}
        <div style={{ borderTop: BDR, padding: showText ? '10px' : '10px 6px' }}>
          {!showText ? (
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
              <div title={user?.name} style={{ width: 32, height: 32, borderRadius: '50%', background: '#1F3A23', color: GRN, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 12, fontWeight: 700 }}>
                {initials}
              </div>
              <button
                onClick={handleLogout}
                title="Sair da conta"
                style={{ width: 32, height: 32, borderRadius: 8, display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#6B7280', background: 'transparent', border: 'none', cursor: 'pointer', transition: 'all 0.15s' }}
                onMouseEnter={e => { e.currentTarget.style.background = 'rgba(239,68,68,0.08)'; e.currentTarget.style.color = '#EF4444' }}
                onMouseLeave={e => { e.currentTarget.style.background = 'transparent'; e.currentTarget.style.color = '#6B7280' }}
              >
                <LogOut size={14} />
              </button>
            </div>
          ) : (
            <>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: 8, borderRadius: 8, background: '#F6F8FA' }}>
                <div style={{ width: 28, height: 28, borderRadius: '50%', background: '#1F3A23', color: GRN, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 11, fontWeight: 700, flexShrink: 0 }}>
                  {initials}
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <p style={{ color: '#0F1B2D', fontSize: 12, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{user?.name}</p>
                  <p style={{ color: '#6B7280', fontSize: 10, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{user?.role_label}</p>
                </div>
                {/* Sair como ícone no próprio cartão (10/12/2026): libera a linha do botão e tira a rolagem do menu */}
                <button
                  onClick={handleLogout}
                  title="Sair da conta"
                  aria-label="Sair da conta"
                  style={{ width: 28, height: 28, flexShrink: 0, borderRadius: 8, display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#6B7280', background: 'transparent', border: 'none', cursor: 'pointer', transition: 'all 0.15s' }}
                  onMouseEnter={e => { e.currentTarget.style.background = 'rgba(239,68,68,0.08)'; e.currentTarget.style.color = '#EF4444' }}
                  onMouseLeave={e => { e.currentTarget.style.background = 'transparent'; e.currentTarget.style.color = '#6B7280' }}
                >
                  <LogOut size={14} />
                </button>
              </div>
            </>
          )}
        </div>

        {/* ── Botão colapsar — canto inferior direito (desktop) ── */}
        <button
          onClick={toggleCollapsed}
          title={collapsed ? 'Expandir menu' : 'Recolher menu'}
          className="hidden lg:flex absolute items-center justify-center"
          style={{
            right: -12, bottom: 28, zIndex: 10,
            width: 24, height: 24, borderRadius: '50%',
            background: '#FFFFFF', border: '1px solid #E5E9ED',
            color: '#4A5868', cursor: 'pointer', transition: 'all 0.15s',
            boxShadow: '0 2px 8px rgba(15,27,45,0.18)',
          }}
          onMouseEnter={e => { e.currentTarget.style.background = GRN; e.currentTarget.style.color = '#FFF' }}
          onMouseLeave={e => { e.currentTarget.style.background = '#FFFFFF'; e.currentTarget.style.color = '#4A5868' }}
        >
          {collapsed ? <ChevronRight size={12} /> : <ChevronLeft size={12} />}
        </button>
      </aside>

      {/* ══ CONTEÚDO PRINCIPAL ══════════════════════════ */}
      <div className="flex flex-col min-w-0 overflow-hidden" style={{ flex: 1 }}>

        {/* Topbar mobile */}
        <div
          className="lg:hidden flex items-center gap-3 flex-shrink-0"
          style={{ background: BG, height: 52, borderBottom: BDR, padding: '0 16px' }}
        >
          <button
            onClick={() => setMobileOpen(true)}
            style={{ padding: 6, borderRadius: 8, color: '#4A5868', background: 'transparent', border: 'none', cursor: 'pointer', display: 'flex' }}
            onMouseEnter={e => e.currentTarget.style.background = '#F3F4F6'}
            onMouseLeave={e => e.currentTarget.style.background = 'transparent'}
          >
            <Menu size={20} />
          </button>
          <div>
            <p style={{ color: '#6B7280', fontSize: 8, fontWeight: 600, letterSpacing: '0.1em', textTransform: 'uppercase' }}>GESTORA SMART</p>
            <p style={{ color: '#0F1B2D', fontSize: 14, fontWeight: 700, lineHeight: 1.2 }}>{pageTitle}</p>
          </div>
        </div>

        {/* Conteúdo */}
        <main className="flex-1 overflow-y-auto gs-main" style={{ background: '#F5F5F5', padding: 24 }}>
          <Outlet />
        </main>
      </div>
    </div>
  )
}
