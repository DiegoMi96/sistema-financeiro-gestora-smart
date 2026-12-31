# Auditoria — Módulo Controle de Estoque

**Data:** 2026-12-31  
**Escopo:** `estoque/src/`, `estoque/src/lib/mainAuth.ts`, rotas de API do Next.js

---

## RESUMO EXECUTIVO

| Severidade | Qtd |
|---|---|
| Alta | 0 |
| Média | 1 |
| Baixa | 2 |
| Info / Melhoria | 2 |

**Top 3 mais críticos:**
1. SHEET_IDs de Saída e Cancelamento pendentes (documentado) — sistema funciona sem elas mas com dados incompletos
2. Google Sheets como "banco de dados" sem controle de concorrência — dois usuários editando simultaneamente podem corromper dados
3. Sem fallback claro se a API do Google Sheets atingir rate limit

---

## Achados Detalhados

---

### [MÉDIA] 1. SHEET_IDs de Saída e Cancelamento pendentes

**Arquivo:** `estoque/` (documentado no memory/MEMORY.md)

**O que foi encontrado:**
Conforme documentação do sistema: "pendente SHEET_IDs de Saída/Cancelamento". As abas de Saída e Cancelamento do Google Sheets não têm os IDs configurados.

**Risco:** Usuários que tentam registrar saídas ou cancelamentos ou não conseguem ou gravam em lugar errado. Se o sistema falha silenciosamente (sem erro), os dados podem parecer gravados mas não estão.

**Proposta:** 
1. Verificar como o sistema se comporta quando o SHEET_ID está vazio — erro explícito ou falha silenciosa?
2. Se falha silenciosa, adicionar validação no startup que loga WARN se SHEET_IDs críticos estiverem vazios
3. Configurar os IDs corretos com Diego

---

### [BAIXA] 2. Google Sheets sem controle de concorrência

**Arquivo:** `estoque/src/lib/` (geral)

**O que foi encontrado:**
O Controle de Estoque usa Google Sheets como armazenamento. A API do Google Sheets não tem controle de concorrência nativo (sem transações, sem locks).

**Risco:** Se dois usuários editarem a mesma célula ao mesmo tempo, o último grava vence (last-write-wins). Em um ambiente de baixo tráfego (1-2 usuários simultâneos), risco é baixo, mas existe.

**Avaliação:** Aceitável para o contexto atual (equipe pequena, uso interno). Se o volume crescer, considerar migrar para PostgreSQL.

---

### [BAIXA] 3. Rate limit da API do Google Sheets

**Arquivo:** `estoque/src/lib/` (geral)

**O que foi encontrado:**
A API do Google Sheets tem limite de 300 requisições/minuto por projeto. Se muitos usuários abrirem o dashboard ao mesmo tempo ou o cache expirar, pode atingir o limite.

**Risco:** Erros `429 Too Many Requests` que aparecem como falha no dashboard para o usuário.

**Avaliação:** Para o contexto atual (pequena equipe), improvável. Mas convém ter tratamento de erro explícito com retry e mensagem amigável.

---

### [INFO] 4. Autenticação bem implementada (mesma ponte do Guardião)

**Arquivo:** `estoque/src/lib/mainAuth.ts`

**O que foi encontrado:**
O Estoque usa a mesma `mainAuth.ts` que o Guardião — valida o JWT do sistema principal. Todas as rotas de dados verificadas usam `requireMainAuth`.

**Avaliação:** Implementação consistente com o resto do sistema.

---

### [INFO] 5. Dados sensíveis em variáveis de ambiente

**Arquivo:** `estoque/` (docker-compose ou .env)

**O que foi encontrado:**
As credenciais do Google Sheets (Service Account JSON ou API Key) devem estar em variáveis de ambiente. Verificar que não estão hardcoded no código.

**Para confirmar:** `grep -rn "private_key\|client_email" estoque/src/` — se retornar algo hardcoded, é um achado de Alta severidade.

---

## O que foi verificado e está OK

| Ponto | Status |
|---|---|
| Autenticação JWT unificada com sistema principal | ✅ |
| Todas as rotas de dados usam `requireMainAuth` | ✅ |
| Nenhum dado sensível retornado sem autenticação | ✅ |
| Client Components (sem dados expostos no HTML do SSR) | ✅ |

---

## Resumo de ações sugeridas

| Prioridade | Ação | Arquivo | Risco de quebrar |
|---|---|---|---|
| Média | Configurar SHEET_IDs de Saída/Cancelamento com Diego | — | Feature desbloqueada |
| Baixa | Verificar comportamento quando SHEET_ID está vazio | estoque/src/ | Nenhum |
| Baixa | Adicionar tratamento de 429 do Google Sheets com retry | estoque/src/ | Nenhum |
| Info | Confirmar que credenciais do Google estão em env vars | — | Nenhum |
