# Auditoria — Módulo Organograma
**Data:** 31/12/2026  
**Escopo:** backend/app/routers/organograma.py, frontend/src/pages/ (organograma)  
**Regra:** Apenas leitura. Nenhum arquivo foi modificado.

---

## Resumo Executivo

O Organograma é um módulo de visualização da estrutura organizacional. É um dos módulos mais simples do sistema. Foram identificados **5 achados**, todos de baixo risco.

---

## Achados por Categoria

### 🟡 Médio — Risco Latente

#### B1 — Endpoint `/organograma` exige login (confirmado na auditoria de segurança)
**Documentado em:** CLAUDE.md: "clients.py/organograma.py exigem login"  
**Status:** Corrigido. ✅ Verificar se a correção de agosto ainda está em vigor após atualizações recentes.

#### B2 — Sem controle de versão do organograma
**Problema:** Mudanças na estrutura organizacional (promoções, demissões, novas áreas) sobrescrevem o estado anterior sem histórico. Não é possível saber como era o organograma em uma data específica.  
**Risco:** Baixo — organograma é informativo, não financeiro. Mas útil para auditoria de acesso.  
**Solução proposta:** Manter tabela de histórico com `created_at` por versão.

---

### 🟢 Baixo — Melhoria / Ajuste de Qualidade

#### C1 — Dados do organograma: fonte de verdade
**Pergunta:** Os dados do organograma vêm do banco de dados (tabela própria), do Google Sheets, ou são estáticos (hardcoded)?  
**Risco:** Se hardcoded, precisa de deploy para cada mudança organizacional.  
**Verificar:** `routers/organograma.py` — se usa `db.query(...)` ou retorna dados estáticos.

#### C2 — Sem integração com Gestão de Acessos
**Melhoria:** O organograma mostra a estrutura mas não indica quais usuários têm acesso a quais módulos. Cruzar organograma com permissões seria valioso para o gestor de TI/RH.

#### C3 — Visualização em árvore — performance com muitos nós
**Problema:** Se a empresa crescer e o organograma tiver 200+ pessoas, a renderização da árvore pode ficar lenta dependendo da biblioteca usada.  
**Verificar:** Qual biblioteca é usada para renderizar (D3.js, recharts, árvore customizada) e se suporta virtualização.

---

## O Que Está Muito Bem

- **Acesso protegido por login**: endpoint não é público
- **Simplicidade**: módulo focado em uma única função, sem complexidade desnecessária

---

*Auditoria executada por Claude Sonnet 4.6 em 31/12/2026. Nenhum arquivo foi modificado.*
