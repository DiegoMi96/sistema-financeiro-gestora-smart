# Auditoria Gestora Smart — 2026-12-31
**Escopo:** varredura completa dos 8 módulos do sistema  
**Método:** leitura de código-fonte, sem alterações  

---

## Índice de Relatórios

| Arquivo | Módulo | Achados Altos | Achados Médios | Achados Baixos |
|---------|--------|--------------|----------------|----------------|
| [01_faturamento.md](01_faturamento.md) | Faturamento | 0 | 1 | 2 |
| [02_comissionamento.md](02_comissionamento.md) | Comissionamento Parceiros | 0 | 2 | 2 |
| [03_logistica_cobranca.md](03_logistica_cobranca.md) | Cobrança / Boletos Itaú | 1 | 2 | 2 |
| [04_controladoria.md](04_controladoria.md) | Controladoria | 0 | 2 | 3 |
| [05_guardiao.md](05_guardiao.md) | Guardião | 0 | 1 | 2 |
| [06_estoque.md](06_estoque.md) | Estoque | 1 | 1 | 2 |
| [07_organograma.md](07_organograma.md) | Organograma | 0 | 0 | 2 |
| [08_gestao_acesso.md](08_gestao_acesso.md) | Gestão de Acessos / Auth | 0 | 3 | 2 |
| [09_seguranca_infra.md](09_seguranca_infra.md) | Segurança / Infraestrutura | 2 | 2 | 2 |

---

## Top Achados por Severidade

### ALTO — Ação prioritária

| # | Módulo | Achado |
|---|--------|--------|
| 1 | Segurança/Infra | `SECRET_KEY` com fallback fraco no código-fonte — se `.env` faltar, JWT forjável |
| 2 | Segurança/Infra | Sem rate limiting no login — força bruta possível |
| 3 | Cobrança | Número oficial de WhatsApp — sem redundância, perda = régua para |
| 4 | Estoque | `CANCELAMENTO_SHEET_ID` e `SAIDA_SHEET_ID` não configurados — funcionalidades inoperantes |

### MÉDIO — Planejar correção

| # | Módulo | Achado |
|---|--------|--------|
| 1 | Auth | Logout apenas no cliente — token JWT válido por 8h mesmo após logout |
| 2 | Auth | Token SSO da Controladoria exposto em query string (logs de servidor) |
| 3 | Auth | CORS com `allow_methods=["*"]` e `allow_headers=["*"]` — desnecessariamente amplo |
| 4 | Faturamento | `billing.py` com 2803 linhas — risco de manutenção crescente |
| 5 | Comissionamento | Motor de cálculo sem testes automatizados |
| 6 | Cobrança | Fila sem monitoramento de saúde em produção |
| 7 | Controladoria | Dashboard single-file de 4111 linhas |
| 8 | Estoque | Dados 100% em Google Sheets — risco de perda sem backup |
| 9 | Guardião | `GUARDIAO_DATABASE_URL` sem fail-fast (falha silenciosa) |

### BAIXO — Melhoria incremental

Ver relatórios individuais para lista completa.

---

## Regra #1 do Sistema

> **Nada que fazemos pode quebrar o código.** Mudanças pequenas, isoladas e reversíveis. Verificar/testar antes de dar como pronto.

Todos os achados foram avaliados com essa regra em mente. Nenhuma solução proposta aqui quebra funcionalidade existente — são adições e validações, não refatorações.

---

## Pontos Fortes do Sistema

- Arquitetura bem separada (backend FastAPI + frontend React + sistemas integrados isolados)
- Permissões granulares implementadas no backend (não só no frontend)
- Escopo de gestor de área validado no servidor
- Audit log em operações sensíveis
- Portas Docker vinculadas a 127.0.0.1 (correção de 24/10/2026)
- Régua de cobrança publicada com tudo desligado por padrão
- Advisory locks para concorrência no envio de e-mail e WhatsApp
- Sanitização e rate limit no cadastro público de parceiros
- Motor de faturamento testado em produção com ~692k linhas

---

## Próximos Passos Recomendados (ordem de prioridade)

1. **Configurar SHEET_IDs do Estoque** (Saída e Cancelamento) — sem mudança de código
2. **Rate limiting no login** — adicionar `slowapi` em `auth.py:138`
3. **Fail-fast para SECRET_KEY** — validação no startup do FastAPI
4. **Verificar GUARDIAO_CRON_SECRET** — garantir 32+ caracteres aleatórios
5. **Configurar feriados municipais** na régua de cobrança
6. **Verificar path traversal** no endpoint de fotos do organograma
7. **Desligar Node.js legado** (:3000) se a migração do Sheets sync estiver estável
