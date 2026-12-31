# Auditoria — Design, UX e Frontend

Data: 31/12/2026 | Escopo: App.jsx, Layout, páginas principais, acessibilidade, loading states

---

## 🟡 UX-01 — PageLoader sem feedback visual real

**Arquivo:** `frontend/src/App.jsx` (componente `PageLoader`)

**Problema:** O `PageLoader` exibe apenas o texto "Carregando..." sem animação, spinner ou skeleton. Para páginas pesadas (ex.: `BillingCyclePage` com 692k linhas) que podem demorar 2-5 segundos, o usuário fica olhando para uma tela estática sem saber se algo está acontecendo.

**Sugestão:** Adicionar um spinner ou skeleton loader. Exemplo mínimo com Tailwind:
```jsx
<div className="flex items-center justify-center h-screen">
  <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-green-600" />
</div>
```
Risco: ZERO — apenas visual.

---

## 🟡 UX-02 — Ausência de feedback de erro de rede em páginas principais

**Arquivos:** `BillingPage.jsx`, `AdminDashboard.jsx`, `AnalystDashboard.jsx`

**Problema:** React Query retorna `isError: true` quando a API falha, mas as páginas só usam `isLoading`. Uma falha de rede (backend down, timeout) resulta em tela vazia ou dados zerados sem mensagem ao usuário.

**Sugestão:** Adicionar padrão de erro em todas as páginas principais:
```jsx
if (isError) return (
  <div className="text-center py-12 text-red-600">
    Erro ao carregar dados. {error?.response?.data?.detail || 'Verifique sua conexão.'}
    <button onClick={() => refetch()} className="ml-2 underline">Tentar novamente</button>
  </div>
)
```
Risco: ZERO — apenas adição de branch.

---

## 🔵 UX-03 — `window.confirm()` nativo em vez de modal React

**Arquivo:** `frontend/src/pages/billing/BillingPage.jsx:167`, e outros arquivos

**Problema:** Uso de `confirm()` nativo para ações destrutivas (excluir ciclo, etc.). Não pode ser estilizado, bloqueia a thread, inconsistente com o design system do projeto.

**Sugestão:** Criar componente `ConfirmModal` reutilizável com título, mensagem e botões "Cancelar"/"Confirmar" seguindo o padrão visual atual. Risco: ZERO.

---

## 🔵 UX-04 — Ausência de atributos de acessibilidade (ARIA)

**Arquivos:** Todos os JSX em `frontend/src/pages/`

**Problema:** Nenhuma das páginas principais usa `aria-label`, `aria-describedby`, `role` ou `tabIndex` explícitos. Botões de ícone (apenas ícone sem texto) não têm `aria-label`.

**Impacto:** Sistema inacessível para usuários de leitor de tela. Baixo impacto no contexto B2B interno, mas boas práticas recomendam pelo menos `aria-label` em botões sem texto.

**Sugestão:** Adicionar `aria-label` nos botões de ícone. Exemplo:
```jsx
<button aria-label="Excluir ciclo" onClick={...}>
  <TrashIcon />
</button>
```

---

## 🔵 UX-05 — `staleTime` global de 5 minutos pode exibir dados desatualizados

**Arquivo:** `frontend/src/App.jsx`

```javascript
const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 5 * 60 * 1000 } }
})
```

**Situação:** Dados financeiros (boletos, pagamentos, alertas) ficam cacheados por 5 minutos. Se dois analistas estão trabalhando simultaneamente, um pode ver dados que o outro já atualizou.

**Mitigação já aplicada:** `AnalystCommissionPage` usa `staleTime: 0` explicitamente. Seguir o mesmo padrão nas páginas críticas.

**Sugestão:** Reduzir `staleTime` global para 60 segundos para dados financeiros, ou aplicar `staleTime: 0` nas queries das páginas do analista.

---

## 🔵 UX-06 — Logística é ComingSoon sem estimativa de prazo

**Arquivo:** `frontend/src/App.jsx` (rota `/logistica`)

**Situação:** O módulo de Logística aparece no menu como ComingSoon com emoji 🚧 mas sem data estimada ou status de desenvolvimento.

**Sugestão:** Atualizar o componente `ComingSoon` para aceitar uma `estimativa` prop opcional. Se não houver prazo, remover o item do menu até que haja desenvolvimento concreto — menus com itens inacessíveis diminuem a confiança do usuário.

---

## ✅ Pontos positivos confirmados

- Lazy loading com `React.lazy` + `Suspense` em todas as rotas — boa performance inicial
- `React Router` com nested routes bem estruturado
- `Toaster` configurado (4s, top-right) — notificações consistentes
- `QueryClient` com `staleTime` evita requests excessivos
- `AccessDenied` page clara e amigável
- `PrivateRoute` esconde conteúdo de usuários sem permissão antes de renderizar
- Validação de formulários no frontend antes de enviar ao backend
- Dashboard dual (Admin vs Analista) com roteamento automático por perfil
- Filtros no painel do analista (banco, período, valor mínimo) com badge de count
- KPI cards com `whitespace-nowrap` — valores nunca quebram em múltiplas linhas
- Responsive: 5 cards em 1280px+, 3 colunas em telas menores
