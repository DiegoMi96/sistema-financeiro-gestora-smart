# Auditoria — Módulo Guardião
**Data:** 31/12/2026  
**Escopo:** Integração Next.js + Neon, mainAuth.ts, 26 rotas protegidas, card no lugar do SMT  
**Regra:** Apenas leitura. Nenhum arquivo foi modificado.

---

## Resumo Executivo

O Guardião é o sistema do Thalles (Next.js + banco Neon) integrado ao sistema principal via login unificado (`mainAuth.ts`). 26 rotas antes abertas foram protegidas. O card substitui o SMT na tela de módulos. Foram identificados **7 achados**.

---

## Achados por Categoria

### 🔴 Alta — Risco Operacional Real

#### A1 — `DATABASE_URL` real ainda pendente
**Documentado em:** CLAUDE.md: "pendente DATABASE_URL real"  
**Problema:** Se o Guardião está rodando com um banco temporário ou de teste em vez do banco de produção Neon, dados inseridos no ambiente errado podem ser perdidos ou não estar sincronizados com o ambiente correto.  
**Risco:** Usuários pensam que estão usando o sistema real mas dados vão para banco de teste.  
**Ação imediata:** Verificar qual `DATABASE_URL` está configurada no ambiente de produção do Guardião antes de qualquer uso intensivo.

#### A2 — Login unificado via `mainAuth.ts` — risco de bypass
**Problema:** A integração de auth usa `mainAuth.ts` que valida o token do sistema principal. Se esse arquivo tiver alguma rota que aceita tokens expirados ou não valida a assinatura JWT corretamente, as 26 rotas "protegidas" estariam abertas.  
**Verificar:** `mainAuth.ts` — confirmar que valida: (1) assinatura do token, (2) expiração, (3) `is_active` do usuário.  
**Nota:** Sem acesso ao código do Next.js do Thalles nesta sessão — auditoria parcial.

---

### 🟡 Médio — Risco Latente

#### B1 — 26 rotas protegidas — verificar se todas têm o middleware aplicado
**Problema:** "26 rotas antes abertas agora protegidas" — mas como foi verificado que TODAS as 26 estão cobertas? Uma rota esquecida expõe dados financeiros do Guardião sem autenticação.  
**Solução proposta:** Script de smoke test que tenta acessar todas as rotas sem token e verifica que todas retornam 401/403.

#### B2 — Sem sincronização de permissões entre os sistemas
**Problema:** O sistema principal tem permissões granulares (`can_view_billing`, `can_approve_billing`, etc.). O Guardião, ao usar auth unificada, autentica o usuário mas provavelmente não envia as permissões específicas do sistema. O Guardião pode usar roles genéricas (admin/usuário) sem respeitar as permissões finas do sistema principal.  
**Risco:** Um analista sem permissão de aprovação no sistema principal pode ter acesso completo no Guardião.

---

### 🟢 Baixo — Melhoria / Ajuste de Qualidade

#### C1 — Card do SMT substituído pelo Guardião — SMT ainda funcional?
**Documentado em:** CLAUDE.md: "card no lugar do SMT"  
**Problema:** Se o SMT ainda é necessário para alguma operação e foi substituído pelo card do Guardião, o acesso foi perdido visualmente. Usuários que precisam do SMT não sabem mais como acessá-lo.  
**Verificar:** Se o SMT ainda é usado operacionalmente, adicionar link de acesso direto na tela de módulos ou no menu do Guardião.

#### C2 — Banco Neon (serverless PostgreSQL) — cold start
**Problema:** Neon tem "branching" e pode entrar em modo de suspensão após inatividade. Primeira query após suspensão tem latência de 2–5s (cold start). Em uma tela de dashboard que faz múltiplas queries simultâneas, isso pode causar timeout aparente.  
**Solução proposta:** Configurar "auto-suspend delay" mínimo no Neon (ex.: 5 min) para sistemas em uso constante.

#### C3 — Sem documentação das 26 rotas protegidas
**Problema:** Não há lista documentada de quais eram as 26 rotas abertas antes e quais estão agora protegidas. Numa auditoria futura ou em caso de regressão, é impossível verificar sem rever o histórico de commits.  
**Solução proposta:** Manter lista em `docs/tecnica/04_guardiao.md` com cada rota e o middleware aplicado.

---

## O Que Está Muito Bem

- **Login unificado**: usuário não precisa de duas contas
- **26 rotas protegidas**: eliminou superfície de ataque significativa
- **Arquitetura separada**: Guardião tem seu próprio banco (Neon), não compartilha dados com o sistema principal — reduz risco de conflito
- **Card integrado**: UX unificada na tela de módulos

---

*Auditoria executada por Claude Sonnet 4.6 em 31/12/2026. Nenhum arquivo foi modificado.*
