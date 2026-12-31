# Auditoria — Módulo Controle de Estoque
**Data:** 31/12/2026  
**Escopo:** Sistema do Thalles (Next.js 16, sem banco próprio), integrado em 20/08/2026  
**Regra:** Apenas leitura. Nenhum arquivo foi modificado.

---

## Resumo Executivo

O Controle de Estoque é um sistema Next.js 16 integrado em 20/08/2026 que usa Google Sheets como banco de dados (sem PostgreSQL próprio). As páginas foram reescritas de Server Components para Client Components para proteger dados sensíveis. Foram identificados **8 achados**.

---

## Achados por Categoria

### 🔴 Alta — Risco Operacional Real

#### A1 — Google Sheets como banco de dados — sem controle de concorrência
**Problema:** Múltiplos usuários editando o estoque simultaneamente podem causar race conditions no Google Sheets (last-write-wins sem transações). Se dois analistas registram uma saída ao mesmo tempo, ambas as escritas podem sobrescrever a mesma célula e uma delas é perdida.  
**Risco:** Estoque inconsistente — saldo negativo ou perdas não registradas.  
**Solução proposta:** Curto prazo: implementar lock otimista (versão da linha). Longo prazo: migrar para PostgreSQL.

#### A2 — IDs de Saída/Cancelamento pendentes (`SHEET_IDs`)
**Documentado em:** CLAUDE.md: "pendente SHEET_IDs de Saída/Cancelamento"  
**Problema:** Se os IDs das planilhas de Saída e Cancelamento não estão configurados, essas operações podem estar falhando silenciosamente ou usando planilhas erradas.  
**Ação imediata:** Verificar se `SHEET_IDs` estão configurados no ambiente de produção antes de qualquer uso operacional.

---

### 🟡 Médio — Risco Latente

#### B1 — Server Components → Client Components expõe lógica de acesso no browser
**Documentado em:** CLAUDE.md: "páginas reescritas (Server→Client Components) pra proteger dados"  
**Problema conceitual:** A conversão foi feita "pra proteger dados" — mas Client Components no Next.js ainda executam no servidor na primeira renderização (SSR). A proteção real de dados em Next.js vem de Route Handlers ou API Routes com auth, não da distinção Server/Client.  
**Verificar:** Como o auth é feito — se é via cookies httpOnly com verificação server-side, está correto. Se é via localStorage/JWT no browser, há risco de dados expostos.

#### B2 — Volume Docker próprio — sem backup configurado
**Documentado em:** CLAUDE.md: "volume Docker próprio"  
**Problema:** Se o volume Docker que armazena dados locais do Estoque não tem backup configurado, uma falha no servidor DigitalOcean causa perda de dados.  
**Avaliação:** Se o "volume" é apenas para uploads/cache temporário e os dados reais ficam no Google Sheets, o risco é baixo. Se há dados persistentes no volume Docker, backup é crítico.

#### B3 — Sem autenticação integrada com o sistema principal
**Problema:** Similar ao Guardião — o Estoque tem autenticação própria ou usa a do sistema principal? Se própria, ex-funcionários retêm acesso.  
**Verificar:** `mainAuth.ts` ou equivalente no Estoque.

---

### 🟢 Baixo — Melhoria / Ajuste de Qualidade

#### C1 — Google Sheets como fonte de dados — sem validação de schema
**Problema:** Se alguém renomear uma coluna ou aba da planilha de estoque, o sistema quebra. Sem validação de schema, o erro pode ser silencioso (linha ignorada) ou visível (crash).  
**Solução proposta:** Validar ao iniciar ou ao fazer sync que as colunas esperadas existem.

#### C2 — Sem inventário de quais planilhas são usadas
**Problema:** "SHEET_IDs de Saída/Cancelamento" são configurações externas não documentadas no sistema. Novo desenvolvedor não sabe quais planilhas do Google Drive são a fonte de verdade.  
**Solução proposta:** Documentar IDs e propósito de cada planilha em `docs/tecnica/05_estoque.md`.

#### C3 — Sem auditoria de quem fez cada movimentação
**Problema:** Se múltiplos usuários têm acesso ao Estoque, não há como saber quem registrou uma saída ou cancelamento — auditoria impossível.  
**Solução proposta:** Adicionar coluna "Registrado por" + "Data/hora" em cada movimento. Usar o usuário autenticado pelo sistema principal.

#### C4 — Sem alertas de estoque baixo
**Melhoria:** Sistema não avisa quando um item cai abaixo de um threshold. O analista precisa verificar manualmente.  
**Solução proposta (fase 2):** Configurar alertas por e-mail ou painel quando estoque < mínimo configurado por item.

---

## O Que Está Muito Bem

- **Integração em 20/08/2026**: funcional sem banco novo (reutiliza Google Sheets existente)
- **Volume Docker separado**: dados do Estoque isolados do sistema principal
- **Reescrita de Server→Client Components**: iniciativa correta de segurança (mesmo que a motivação seja parcialmente incorreta conceitualmente)

---

*Auditoria executada por Claude Sonnet 4.6 em 31/12/2026. Nenhum arquivo foi modificado.*
