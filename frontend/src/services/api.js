import axios from 'axios'

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:8000'

// withCredentials: envia o cookie HttpOnly em todas as requisições (A2)
const api = axios.create({ baseURL: API_URL, withCredentials: true })

// Redireciona para login se 401 (cookie expirado ou inválido), exceto se já estiver na tela de login
api.interceptors.response.use(
  (r) => r,
  (err) => {
    if (err.response?.status === 401 && window.location.pathname !== '/login') {
      localStorage.removeItem('user')
      window.location.href = '/login'
    }
    return Promise.reject(err)
  }
)

// ── Auth ─────────────────────────────────────────────────────
export const authApi = {
  login:  (email, password) => api.post('/auth/login', new URLSearchParams({ username: email, password })),
  logout: ()                => api.post('/auth/logout'),
  me:     ()                => api.get('/auth/me'),
  users:  ()                => api.get('/auth/users'),
  createUser: (data)        => api.post('/auth/users', data),
  updateUser: (id, data)    => api.put(`/auth/users/${id}`, data),
  deleteUser: (id)          => api.delete(`/auth/users/${id}`),
  deleteUserPermanently: (id) => api.delete(`/auth/users/${id}/permanent`),
  changePassword: (data)    => api.post('/auth/change-password', data),
}

// ── Dashboard ─────────────────────────────────────────────────
export const dashboardApi = {
  summary:        ()         => api.get('/dashboard/summary'),
  cycleBreakdown: (cycleId)  => api.get(`/dashboard/cycles/${cycleId}/breakdown`),
  statusEvolution:  ()        => api.get("/dashboard/status-evolution"),
  executiveSummary: ()        => api.get("/dashboard/executive-summary"),
}

// ── Faturamento ───────────────────────────────────────────────
export const billingApi = {
  cycles:          ()                        => api.get('/billing/cycles'),
  cycle:           (id)                      => api.get(`/billing/cycles/${id}`),
  approveCycle:    (id)                      => api.post(`/billing/cycles/${id}/approve`),
  processBilling:  (year, month, formData, extra = {}) => api.post(`/billing/cycles/process?year=${year}&month=${month}` + (extra.data_inicio ? `&data_inicio=${extra.data_inicio}` : '') + (extra.data_fim ? `&data_fim=${extra.data_fim}` : ''), formData, { headers: { 'Content-Type': 'multipart/form-data' }, timeout: 300000 }),
  clients:         (cycleId, params)         => api.get(`/billing/cycles/${cycleId}/clients`, { params }),
  allAdjustments:  (params)                  => api.get('/billing/adjustments', { params }),
  adjustments:     (cycleId)                 => api.get(`/billing/cycles/${cycleId}/adjustments`),
  createAdjustment:(cycleId, data)           => api.post(`/billing/cycles/${cycleId}/adjustments`, data),
  approveAdjustment:(cycleId, adjId, data)   => api.put(`/billing/cycles/${cycleId}/adjustments/${adjId}/approve`, data),
  updateAdjustment: (cycleId, adjId, data)   => api.put(`/billing/cycles/${cycleId}/adjustments/${adjId}`, data),
  deleteAdjustment: (cycleId, adjId)         => api.delete(`/billing/cycles/${cycleId}/adjustments/${adjId}`),
  deleteCycle:     (cycleId)                 => api.delete(`/billing/cycles/${cycleId}`),
  exportExcel:        (cycleId)              => api.get(`/billing/cycles/${cycleId}/export/excel`, { responseType: 'blob', timeout: 600000 }),
  startExcelExport:   (cycleId)             => api.post(`/billing/cycles/${cycleId}/export/excel/start`),
  excelExportStatus:  (cycleId, taskId)     => api.get(`/billing/cycles/${cycleId}/export/excel/status?task_id=${taskId}`),
  excelDownloadFile:  (cycleId, taskId)     => api.get(`/billing/cycles/${cycleId}/export/excel/file?task_id=${taskId}`, { responseType: 'blob', timeout: 120000 }),
  exportPdf:          (cycleId, idSmart)     => api.get(`/billing/cycles/${cycleId}/clients/${idSmart}/pdf`, { responseType: 'blob', timeout: 120000 }),
  exportClientExcel:  (cycleId, idSmart)     => api.get(`/billing/cycles/${cycleId}/clients/${idSmart}/excel`, { responseType: 'blob', timeout: 120000 }),
  exportRemessa:         (cycleId, formData) => api.post(`/billing/cycles/${cycleId}/export/remessa`, formData, { responseType: 'blob', headers: { 'Content-Type': 'multipart/form-data' } }),
  exportRemessaTemplate: (cycleId)          => api.get(`/billing/cycles/${cycleId}/export/remessa-template`, { responseType: 'blob' }),
  validateImport:       (cycleId, formData) => api.post(`/billing/cycles/${cycleId}/import/validate`, formData, { headers: { 'Content-Type': 'multipart/form-data' } }),
  remessaImport:        (cycleId, formData) => api.post(`/billing/cycles/${cycleId}/import/remessa`, formData, { responseType: 'blob', headers: { 'Content-Type': 'multipart/form-data' } }),
  asaasAmbiente:        ()                  => api.get('/billing/asaas-criacao/ambiente'),
  asaasCreate:          (cycleId, formData) => api.post(`/billing/cycles/${cycleId}/import/asaas-create`, formData, { headers: { 'Content-Type': 'multipart/form-data' } }),
  asaasJob:             (jobId)             => api.get(`/billing/asaas-jobs/${jobId}`),
  asaasJobs:            (cycleId)           => api.get(`/billing/cycles/${cycleId}/asaas-jobs`),
  asaasRetry:           (jobId)             => api.post(`/billing/asaas-jobs/${jobId}/retry`),
  asaasCancel:          (jobId)             => api.post(`/billing/asaas-jobs/${jobId}/cancel`),
  asaasInconsistencias: (jobId)             => api.get(`/billing/asaas-jobs/${jobId}/inconsistencias`, { responseType: 'blob' }),
  exportVencimentos:  (cycleId)              => api.get(`/billing/cycles/${cycleId}/export/vencimentos`, { responseType: 'blob' }),
  breakdown:          (cycleId)              => api.get(`/billing/cycles/${cycleId}/breakdown`),
  clientLines:        (cycleId, idSmart, params) => api.get(`/billing/cycles/${cycleId}/clients/${idSmart}/lines`, { params }),
  clientSummary:      (cycleId, idSmart)         => api.get(`/billing/cycles/${cycleId}/clients/${idSmart}/summary`),
}

// ── Analyst ───────────────────────────────────────────────────
export const analystApi = {
  weeklyAgenda:       ()         => api.get('/analyst/weekly-agenda'),
  alerts:             ()         => api.get('/analyst/alerts'),
  registerPayment:    (data)     => api.post('/analyst/payments', data),
  updateDueDate:      (data)     => api.put('/analyst/due-date', data),
  payments:           (cycleId, idSmart) => api.get(`/analyst/payments/${cycleId}/${idSmart}`),
  paymentPlanning:    (month, year)      => api.get(`/analyst/payment-planning?month=${month}&year=${year}`),
  vencidosNotas:      (month, year)      => api.get(`/analyst/vencidos-notas?mes=${month}&ano=${year}`),
  upsertVencidoNota:  (cnpj, month, year, data) => api.put(`/analyst/vencidos-notas/${cnpj}?mes=${month}&ano=${year}`, data),
}

// ── Settings / Roles ──────────────────────────────────────────
export const settingsApi = {
  getRoles:              ()           => api.get('/settings/roles'),
  updateRolePermissions: (role, data) => api.put(`/settings/roles/${role}`, data),
}

// ── Asaas ─────────────────────────────────────────────────────
export const asaasApi = {
  payments:    (idSmart)  => api.get(`/asaas/payments/${idSmart}`),
  syncBoletos: (cycleId)  => api.post(`/asaas/cycles/${cycleId}/sync-boletos`),
}

// ── Clientes ──────────────────────────────────────────────────
export const clientsApi = {
  list:        (params)          => api.get('/clients', { params }),
  get:         (idSmart)         => api.get(`/clients/${idSmart}`),
  update:      (idSmart, data)   => api.patch(`/clients/${idSmart}`, data),
  arquivar:    (idSmart)         => api.post(`/clients/${idSmart}/arquivar`),
  restaurar:   (idSmart)         => api.post(`/clients/${idSmart}/restaurar`),
  export:      ()                => api.get('/clients/export', { responseType: 'blob' }),
  import:      (formData)        => api.post('/clients/import', formData, { headers: { 'Content-Type': 'multipart/form-data' } }),
  // Bancos
  banks:       ()                => api.get('/clients/banks'),
  createBank:  (data)            => api.post('/clients/banks', data),
  updateBank:  (id, data)        => api.patch(`/clients/banks/${id}`, data),
  deleteBank:  (id)              => api.delete(`/clients/banks/${id}`),
}

export default api

// ── Organograma ───────────────────────────────────────────────
// Aba "Atenção" do Faturamento — clientes com proporcional/desconto que o motor consulta a cada ciclo
export const analystCommissionApi = {
  get:        (year, month, userId) => api.get('/analyst-commission', { params: { year, month, user_id: userId || undefined } }),
  saveConfig: (data)                => api.put('/analyst-commission/config', data),
  saveSalary: (data)                => api.put('/analyst-commission/salary', data),
  saveWindow: (data)                => api.put('/analyst-commission/window', data),
  resetWindow: (year, month, dia)   => api.delete('/analyst-commission/window', { params: { year, month, dia } }),
  addMember:  (data)                => api.post('/analyst-commission/members', data),
  export:     (year, month)         => api.get('/analyst-commission/export', { params: { year, month }, responseType: 'blob' }),
}

export const attentionApi = {
  list:    (params)       => api.get('/attention', { params }),
  lookup:  (q)            => api.get('/attention/lookup', { params: { q } }),
  create:  (data)         => api.post('/attention', data),
  update:  (id, data)     => api.put(`/attention/${id}`, data),
  lote:    (data)         => api.post('/attention/lote', data),
  remove:  (id)           => api.delete(`/attention/${id}`),
  import:  (formData)     => api.post('/attention/import', formData, { headers: { 'Content-Type': 'multipart/form-data' } }),
}

export const orgApi = {
  tree:        (view)         => api.get(`/organograma/tree?view=${view}`),
  members:     ()             => api.get('/organograma/members'),
  create:      (data)         => api.post('/organograma/members', data),
  update:      (id, data)     => api.put(`/organograma/members/${id}`, data),
  remove:      (id)           => api.delete(`/organograma/members/${id}`),
  uploadPhoto:  (id, formData) => api.post(`/organograma/members/${id}/photo`, formData, { headers: { 'Content-Type': 'multipart/form-data' } }),
  removePhoto:  (id)           => api.delete(`/organograma/members/${id}/photo`),
}

export const cobrancaApi = {
  resumo:        ()            => api.get('/cobranca/resumo'),
  carteira:      ()            => api.get('/cobranca/carteira'),
  carteiraGerar: (body)        => api.post('/cobranca/carteira/gerar', body),
  carteiraPrevia:(body)        => api.post('/cobranca/carteira/previa', body),
  gerar:         ()            => api.post('/cobranca/gerar'),
  envios:        (params)      => api.get('/cobranca/envios', { params }),
  previaEnvio:   (id)          => api.get(`/cobranca/envios/${id}/previa`),
  aprovar:       (body)        => api.post('/cobranca/envios/aprovar', body),
  cancelar:      (body)        => api.post('/cobranca/envios/cancelar', body),
  validarCiclo:  (body)        => api.post('/cobranca/envios/validar-ciclo', body),
  reenviar:      (body)        => api.post('/cobranca/envios/reenviar', body),
  concluir:      (body)        => api.post('/cobranca/envios/concluir', body),
  etapas:        ()            => api.get('/cobranca/etapas'),
  salvarEtapa:   (chave, body) => api.put(`/cobranca/etapas/${chave}`, body),
  previaEtapa:   (chave, body) => api.post(`/cobranca/etapas/${chave}/previa`, body),
  layoutGlobal:  ()            => api.get('/cobranca/layout-global'),
  salvarLayoutGlobal: (body)   => api.put('/cobranca/layout-global', body),
  config:        ()            => api.get('/cobranca/config'),
  salvarConfig:  (body)        => api.put('/cobranca/config', body),
  smtpTeste:     (body)        => api.post('/cobranca/smtp-teste', body || {}),
  autorizacoes:  (params)      => api.get('/cobranca/whatsapp/autorizacoes', { params }),
  decidirAutorizacao: (id, status, motivo = '') => api.put(`/cobranca/whatsapp/autorizacoes/${id}`, { status, motivo }),
  atualizarEstados: ()         => api.post('/cobranca/whatsapp/atualizar-estados'),
  testarUmbler:  ()            => api.post('/cobranca/whatsapp/testar'),
  testarCaixa:   ()            => api.post('/cobranca/devolucoes/testar'),
  lerDevolucoes: ()            => api.post('/cobranca/devolucoes/ler'),
  emailsInvalidos: ()          => api.get('/cobranca/emails-invalidos'),
  liberarEmail:  (email)       => api.post('/cobranca/emails-invalidos/liberar', { email }),
  boletosItau:   (params)      => api.get('/cobranca/boletos-itau', { params }),
  ciclosBoletosItau: ()        => api.get('/cobranca/boletos-itau/ciclos'),
  uploadBoletosItau: (fd)      => api.post('/cobranca/boletos-itau/upload', fd, { headers: { 'Content-Type': 'multipart/form-data' }, timeout: 300000 }),
  pdfBoletoItau: (nosso)       => api.get(`/cobranca/boletos-itau/${encodeURIComponent(nosso)}/pdf`, { responseType: 'blob' }),
  removerBoletoItau: (nosso)   => api.delete(`/cobranca/boletos-itau/${encodeURIComponent(nosso)}`),
  pausas:        ()            => api.get('/cobranca/pausas'),
  criarPausa:    (body)        => api.post('/cobranca/pausas', body),
  removerPausa:  (id)          => api.delete(`/cobranca/pausas/${id}`),
}
