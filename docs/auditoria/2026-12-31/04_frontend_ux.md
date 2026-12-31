# Auditoria — Frontend / UX / Design
**Data:** 2026-12-31  
**Escopo:** React, autenticação frontend, armazenamento local, XSS, UX  
**Status:** Apenas leitura — nenhum arquivo foi alterado

---

## Resumo Executivo

O frontend está bem estruturado com React Query, Tailwind e React Router. Autenticação via JWT no localStorage é o padrão da indústria para SPAs, com risco de XSS conhecido. Nenhum `dangerouslySetInnerHTML` com dados de usuário encontrado. A principal questão é o token JWT no localStorage (exposição em XSS), mas sem XSS identificado no sistema, o risco é baixo.

---

## Achados por Categoria

### 1. JWT Token no localStorage — 🟡 ATENÇÃO

**Arquivo:** `frontend/src/contexts/AuthContext.jsx:11,24`

```javascript
localStorage.setItem('token', r.data.access_token)
localStorage.setItem('user', JSON.stringify(r.data.user))
```

**Risco:** Se um script malicioso for injetado na página (XSS), pode roubar o token do localStorage. Alternativa mais segura seria cookie `httpOnly`, que JavaScript não consegue ler.

**Contexto:** Sistema interno, sem usuários externos. Risco real é baixo. Mas a migração para cookie `httpOnly` + `sameSite=strict` eliminaria completamente o vetor. Requer mudança no backend (endpoint de login retorna cookie em vez de JSON).

**Proposta:** Apenas documentar. Prioridade baixa dado o contexto interno.

---

### 2. innerHTML em ReguaTab — 🟢 SEM RISCO

**Arquivo:** `frontend/src/pages/cobranca/ReguaTab.jsx:146,168`

```javascript
original = prim.innerHTML
// ...
prim.innerHTML = original
```

Verificação: `prim` é um elemento DOM controlado pelo React (não dados de usuário). É usado para restaurar o conteúdo original do editor após uma operação. Sem injeção de dados externos. ✅

---

### 3. sessionStorage — activeModule — 🟢 BOM

`ModuleContext.jsx` guarda apenas o ID do módulo ativo (string como `"faturamento"`). Sem dados sensíveis. ✅

---

### 4. Dados do Usuário no localStorage — 🟡 ATENÇÃO

`AuthContext.jsx:25`: `localStorage.setItem('user', JSON.stringify(r.data.user))`

O objeto `user` retornado pelo backend pode conter campos sensíveis (permissões, role, e-mail). Esses dados ficam visíveis para qualquer script da página. Recomenda-se verificar que o endpoint `/me` não retorne dados além do necessário para o frontend.

**Proposta:** Verificar que `user_to_dict()` em `auth.py` não inclui `hashed_password` ou campos sensíveis. (Quick check: `hashed_password` não aparece em `user_to_dict` no audit de segurança — parece OK.)

---

### 5. Rotas sem Proteção — 🟢 BOM

`App.jsx` usa `PrivateRoute` ou `Depends(get_current_user)` para todas as rotas autenticadas. As rotas públicas (organograma externo, cadastro público, apresentação) são intencionais. ✅

---

### 6. React Query staleTime — 🟡 ATENÇÃO (Já Corrigido Parcialmente)

CLAUDE.md documenta fix do staleTime para `analyst-commission` (22/10/2026): agora usa `staleTime: 0, refetchOnMount: 'always'`. O problema de cache desatualizado foi identificado e corrigido para o comissionamento.

**Risco remanescente:** Outros módulos ainda podem ter o `staleTime` global (5 minutos). Se um analista importar um extrato do Itaú e imediatamente abrir a Carteira, pode ver dados antigos por até 5 minutos.

**Proposta:** Verificar que todos os uploads que modificam dados invalidam corretamente os caches React Query dos módulos afetados.

---

### 7. Console.log com Dados Sensíveis — 🟢 LIMPO

Grep por `console.log` com termos sensíveis (token, senha, cnpj, password, secret, key): sem resultados. ✅

---

### 8. KPI Cards — Valor Não Quebra Linha — 🟢 BOM

CLAUDE.md documenta fix de 19/10/2026: `whitespace-nowrap` em KPICard, font-size responsivo. ✅

---

### 9. Paginação — 🟢 BOM

Componentes de listagem de clientes e linhas de faturamento usam paginação (200 linhas/página). ✅

---

## Tabela de Prioridades

| # | Achado | Severidade | Ação |
|---|--------|-----------|------|
| 1 | JWT no localStorage (risco XSS) | 🟡 Média | Documentar; migrar para httpOnly cookie no futuro |
| 2 | Dados do usuário no localStorage | 🟡 Média | Verificar campos expostos em `user_to_dict` |
| 3 | staleTime global para módulos de upload | 🟡 Média | Verificar invalidação de cache por módulo |
| 4 | innerHTML em ReguaTab | 🟢 Sem risco | Sem ação |

---

*Auditoria realizada em modo somente-leitura. Nenhum arquivo foi modificado.*
