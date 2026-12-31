# Auditoria — Módulo Controladoria

**Data:** 2026-12-31  
**Escopo:** `controladoria/index.html` (8479 linhas), `routers/sheets.py`, `routers/apresentacao.py`

---

## RESUMO EXECUTIVO

| Severidade | Qtd |
|---|---|
| Alta | 0 |
| Média | 2 |
| Baixa | 1 |
| Info / Melhoria | 2 |

**Top 3 mais críticos:**
1. Proteção anti-brute-force do login da Controladoria está no **frontend** (localStorage) — pode ser bypassada fazendo requests direto ao `/api/auth/verify`
2. Scripts externos (Chart.js) carregados de CDN sem `integrity` (SRI) — se o CDN for comprometido, scripts maliciosos executam na página
3. Arquivo HTML monolítico de 8479 linhas — altamente difícil de manter e auditar

---

## Achados Detalhados

---

### [MÉDIA] 1. Proteção anti-brute-force apenas no frontend

**Arquivo:** `controladoria/index.html:2782`

**O que foi encontrado:**
```javascript
// ── Brute-force: verifica bloqueio ─────────────────────────────────────
const bf = _getBF(email);
if (bf.u > Date.now()) {
  // bloqueia no frontend
  return;
}
```

O bloqueio de tentativas repetidas usa `localStorage` no browser — qualquer atacante que faça requests diretamente ao endpoint `/api/auth/verify` bypassa completamente essa proteção. O servidor precisa implementar rate limiting independente.

**Risco:** Ataque de força bruta direto ao endpoint de login da Controladoria (sem passar pelo browser) não tem proteção server-side.

**Proposta:** Verificar se `/api/auth/verify` (no backend) tem rate limiting por IP ou por e-mail. Se não tiver, adicionar (mesmo mecanismo sugerido para o login principal — `slowapi`).

**Risco de quebrar:** Nenhum — adiciona camada, não muda lógica existente.

---

### [MÉDIA] 2. Scripts de CDN sem Subresource Integrity (SRI)

**Arquivo:** `controladoria/index.html:8-9`

**O que foi encontrado:**
```html
<script src="https://cdn.jsdelivr.net/npm/chart.js@4.4.1/dist/chart.umd.min.js"></script>
<script src="https://cdn.jsdelivr.net/npm/chartjs-plugin-datalabels@2.2.0/dist/chartjs-plugin-datalabels.min.js"></script>
```

Versões fixas (4.4.1, 2.2.0) — bom. Mas sem atributo `integrity` (SRI). Se o jsDelivr for comprometido e a versão 4.4.1 for substituída por script malicioso, o browser aceita sem questionar.

**Risco:** Supply chain attack via CDN comprometido. Baixo na prática (jsDelivr é confiável), mas sem SRI o browser não detecta a adulteração.

**Proposta:** Adicionar hash SRI:
```html
<script 
  src="https://cdn.jsdelivr.net/npm/chart.js@4.4.1/dist/chart.umd.min.js"
  integrity="sha384-..." 
  crossorigin="anonymous"></script>
```

Gerar hashes em: `https://www.srihash.org/` ou `openssl dgst -sha384 -binary chart.min.js | openssl base64 -A`

**Risco de quebrar:** Nenhum — apenas adiciona verificação. Se o hash estiver correto, funciona igual.

---

### [BAIXA] 3. Arquivo HTML monolítico de 8479 linhas

**Arquivo:** `controladoria/index.html`

**O que foi encontrado:**
Todo o dashboard da Controladoria é um único arquivo HTML com CSS e JavaScript inline de 8479 linhas.

**Risco técnico:** Sem risco funcional imediato. Mas:
- Qualquer mudança exige navegar 8479 linhas
- Merge conflicts em git são devastadores
- Bugs são difíceis de isolar (tudo no mesmo escopo)
- Auditoria de segurança é demorada (como esta)

**Proposta (médio/longo prazo):** Migrar para componentes React/Vite alinhado com o resto do sistema. No curto prazo, extrair CSS e JS para arquivos separados (`controladoria.css`, `controladoria.js`). Deploy continua igual (nginx serve estático).

---

### [INFO] 4. Proteção de acesso ao HTML bem implementada

**Arquivo:** `controladoria/index.html:882`

**O que foi encontrado:**
```javascript
// Sem token no localStorage, redireciona ANTES de renderizar qualquer conteúdo
if (!localStorage.getItem('token')) {
  (window.top || window).location.replace('/');
  return;
}
```

A verificação no `<script>` imediato (antes do body renderizar) impede que conteúdo sensível seja exibido antes da autenticação. Adiciona `.gsm-has-session` ao `<html>` para controlar CSS de visibilidade.

**Avaliação:** Implementação consciente. O token do localStorage é do sistema principal — sem ele não há dados disponíveis (os endpoints de API também requerem auth).

---

### [INFO] 5. Endpoint de apresentação pública bem protegido

**Arquivo:** `backend/app/routers/apresentacao.py`

**O que foi encontrado:**
- Token com `secrets.compare_digest` (tempo constante, sem timing attack)
- Whitelist de abas: regex `r"^(?:\d{4}|Saidas_\d{4}|Operadoras_\d{4}|Previsao_\d{4})$"`
- Cache de 5 min por aba
- Headers de segurança: `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `X-Robots-Tag`
- Sem token = 404 (não revela que o endpoint existe)

**Avaliação:** Implementação de alta qualidade para um endpoint público. Referência para outros endpoints públicos do sistema.

---

## O que foi verificado e está OK

| Ponto | Status |
|---|---|
| Verificação de token antes de renderizar qualquer conteúdo | ✅ |
| Scripts CDN com versões fixas (não @latest) | ✅ |
| Endpoint de apresentação pública com token de tempo constante | ✅ |
| Whitelist de abas no endpoint de apresentação | ✅ |
| Cache de dados do Google Sheets (evita rate limit) | ✅ |
| Dados do Google Sheets só em rotas autenticadas | ✅ |
| Credenciais do Google Sheets em `system_settings` (não hardcoded) | ✅ |

---

## Resumo de ações sugeridas

| Prioridade | Ação | Arquivo | Risco de quebrar |
|---|---|---|---|
| Média | Verificar rate limiting server-side no `/api/auth/verify` | sheets.py ou auth.py | Nenhum |
| Média | Adicionar SRI nos scripts do CDN | controladoria/index.html | Nenhum |
| Baixa | Extrair CSS e JS para arquivos separados | controladoria/ | Baixo — testar após split |
| Info | Planejar migração para React (médio/longo prazo) | — | Feature |
