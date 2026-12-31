# Auditoria — Módulo Controle de Estoque (Sistema Thalles)
**Data:** 2026-12-31  
**Escopo:** Integração Next.js, Google Sheets, proteção de dados, deploy Docker  
**Arquivos lidos:** `docker-compose.yml` (seção estoque), `estoque/CLAUDE.md`, `estoque/AGENTS.md`

---

## Resumo Executivo

O módulo de Estoque é o segundo sistema do Thalles integrado à Gestora Smart (20/08/2026). A arquitetura é Next.js sem banco de dados — os dados vêm inteiramente de Google Sheets. A integração foi feita com reescrita de páginas de Server Components para Client Components, mantendo a proteção de dados sensíveis. As duas pendências principais são os SHEET_IDs de Saída e Cancelamento, que ainda não foram configurados.

---

## Achados

### [ALTO] CANCELAMENTO_SHEET_ID e SAIDA_SHEET_ID não configurados
**Arquivo:** `docker-compose.yml:95`, `estoque/CLAUDE.md`  
**Severidade:** ALTO (funcional)  
**Detalhe:** As planilhas de Saída e Cancelamento ainda não têm os IDs configurados no `.env`. Isso significa que as funcionalidades de saída e cancelamento do estoque estão inoperantes em produção desde a integração.  
**Solução:** Diego precisa criar as planilhas de Saída e Cancelamento no Google Sheets e configurar os IDs no `.env` de produção. Nenhuma mudança de código necessária.

---

### [MÉDIO] Dados de estoque sem banco de dados — risco de perda
**Arquivo:** `estoque/` (sem `src/db/` ou similar)  
**Severidade:** MÉDIO  
**Detalhe:** Todo o estado do estoque vive nas planilhas Google Sheets. Se uma planilha for acidentalmente excluída, editada incorretamente ou se o acesso à conta Google for perdido, os dados de estoque são irrecuperáveis.  
**Solução proposta:** (1) Configurar permissões da planilha para que apenas service accounts possam editar (não qualquer usuário com o link). (2) Ativar histórico de versões no Google Drive. (3) A longo prazo, considerar migrar para um banco de dados real (como o PostgreSQL já disponível).

---

### [BAIXO] Reescrita de Server Components para Client Components — verificar se protege dados
**Arquivo:** `estoque/src/` (páginas reescritas)  
**Severidade:** BAIXO  
**Detalhe:** A reescrita foi feita para evitar que dados sensíveis do Google Sheets fossem expostos no HTML server-rendered. Verificar se todas as páginas foram migradas e se nenhuma ainda expõe dados brutos no fonte da página.  
**Solução:** Auditoria visual das páginas do Estoque: inspecionar o código-fonte HTML renderizado e verificar se dados sensíveis (quantidades, valores, fornecedores) não aparecem no HTML inicial.

---

## Arquitetura do Módulo

```
estoque/                    → Next.js (TypeScript), sem banco de dados
    src/                    → páginas reescritas para Client Components
    Dockerfile              → container Docker próprio
    
Google Sheets               → fonte de dados única (Entrada, Saída, Cancelamento)
```

**JWT:** compartilhado com o FastAPI (`SECRET_KEY` do `.env`).  
**Port:** 3002 (nginx reverse proxy, não exposto externamente).

---

## Pontos Positivos

- Integração com volume Docker próprio (isolamento de dados)
- Login unificado com JWT compartilhado
- Reescrita para Client Components (proteção de dados)
- Sem conflito de porta
- Documentado em `estoque/CLAUDE.md` e `estoque/AGENTS.md`

---

## Pendências Conhecidas

- **CANCELAMENTO_SHEET_ID:** criar planilha no Sheets e configurar no .env
- **SAIDA_SHEET_ID:** idem
- Auditoria visual das páginas para confirmar proteção de dados no HTML
- Verificar permissões das planilhas Google (quem pode editar)
