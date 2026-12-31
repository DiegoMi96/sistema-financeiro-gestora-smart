# Auditoria — Módulo Controladoria
**Data:** 31/12/2026  
**Escopo:** controladoria/index.html, backend/app/routers/sheets.py, estrutura de integração Google Sheets  
**Regra:** Apenas leitura. Nenhum arquivo foi modificado.

---

## Resumo Executivo

A Controladoria é um dashboard single-file HTML (~4.111 linhas) com login próprio, servido estaticamente pelo nginx. Integra com Google Sheets via FastAPI (`/sheets/sync`). Foram identificados **9 achados**.

---

## Achados por Categoria

### 🔴 Alta — Risco Operacional Real

#### A1 — Login próprio da Controladoria não está integrado com o sistema principal
**Problema:** A Controladoria tem autenticação independente do sistema principal. Se um usuário é removido do sistema principal (ex.: funcionário demitido), seu acesso à Controladoria **não é automaticamente revogado** — são dois sistemas de auth separados.  
**Risco:** Ex-funcionários com as credenciais da Controladoria continuam acessando dados financeiros sensíveis.  
**Documentado em:** CLAUDE.md: "login próprio e iframe ainda não unificados"  
**Solução proposta:** Redirecionar auth da Controladoria para o endpoint `/auth/token` do sistema principal (JWT compartilhado), ou verificar o token do sistema principal num middleware nginx.

#### A2 — Credencial do Google Sheets armazenada em `system_settings` (banco de dados)
**Problema:** A credencial do Google Sheets (provavelmente JSON de service account) fica em `system_settings.value` no banco. Se o banco for comprometido, as credenciais do Google Workspace são expostas.  
**Risco:** Acesso não autorizado a todas as planilhas do Google Drive da organização.  
**Solução proposta:** Mover credenciais para variáveis de ambiente ou secret manager (AWS Secrets Manager, DigitalOcean Secrets). O banco deve armazenar apenas referências (nome do secret), não os valores.

---

### 🟡 Médio — Risco Latente

#### B1 — Servidor Node.js legado (:3000) ainda no ar como fallback
**Documentado em:** CLAUDE.md: "legado ainda no ar como fallback (matar depois)"  
**Problema:** Dois sistemas fazendo sync do Google Sheets aumenta o risco de conflito de dados (duas escritas simultâneas), duplicidade de logs e superfície de ataque adicional.  
**Solução proposta:** Desligar o Node.js após confirmar que o FastAPI `/sheets/sync` está funcionando por pelo menos 1 mês sem incidentes.

#### B2 — Dashboard single-file de 4.111 linhas — sem testes
**Problema:** Um arquivo HTML/JS de 4k linhas sem cobertura de testes automatizados. Qualquer edição direta pode quebrar funcionalidades sem feedback imediato.  
**Risco:** Alto acoplamento — um erro de sintaxe JS derruba o dashboard inteiro.  
**Solução proposta:** Adicionar smoke tests com Playwright ou Cypress para as funcionalidades críticas (login, carregamento dos KPIs, comparativo vs planejado).

#### B3 — 6 KPIs vs Plano dependem da aba `Previsao_2026` estar preenchida
**Documentado em:** CLAUDE.md: "precisa do plano preenchido no mês pra aparecer"  
**Problema:** Se a aba não for preenchida a tempo (início do mês), os cards ficam sem dados — o usuário pode interpretar como erro do sistema.  
**Solução proposta:** Exibir "Plano não preenchido para [mês]" em vez de zero/vazio. Alertar por e-mail quando o mês vira e o plano ainda não foi preenchido.

---

### 🟢 Baixo — Melhoria / Ajuste de Qualidade

#### C1 — Sync do Google Sheets é manual (botão)
**Problema:** A tela de Configurações foi reativada para o sync manual. Dados podem ficar desatualizados por horas entre syncs.  
**Solução proposta:** Agendar sync automático (a cada 30 min ou 1h) como cron job no FastAPI + BackgroundScheduler, com possibilidade de forçar sync manual.

#### C2 — iframe ainda não unificado com o sistema principal
**Documentado em:** CLAUDE.md: "iframe ainda não unificado"  
**Problema:** Navegar entre o sistema principal e a Controladoria exige dois logins separados, URL diferente, sem contexto compartilhado.  
**Solução proposta (fase 2):** Unificar via SSO (token do sistema principal passado como query param na abertura do iframe) ou redirecionar diretamente para `/controladoria/`.

#### C3 — Deploy via git push — sem ambiente de staging
**Problema:** Alterações no `controladoria/index.html` vão direto para produção via `git push`. Não há como testar uma versão antes de publicar.  
**Solução proposta:** Manter uma branch `controladoria-staging` que serve em `/controladoria-preview/` para validação visual antes de fazer merge para main.

#### C4 — Sem versionamento do schema da planilha Google Sheets
**Problema:** Se alguém renomear uma aba ou coluna na planilha do Google Sheets, o sync quebra silenciosamente. Não há validação do schema esperado.  
**Solução proposta:** No início do sync, verificar que as abas e colunas esperadas existem. Em caso de divergência, retornar erro claro ao invés de dados incorretos.

---

## O Que Está Muito Bem

- **Dashboard single-file**: deploy trivial via git push, sem processo de build
- **Dados locais no HTML**: funcionamento offline parcial (após primeiro carregamento)
- **Comparativo vs Planejado**: diferencial competitivo para a diretoria
- **Migração Node.js → FastAPI**: elimina dependência do servidor Node legado (quando finalizado)
- **Credencial mascarada na API**: valor não exposto em `/sheets/sync` GET

---

*Auditoria executada por Claude Sonnet 4.6 em 31/12/2026. Nenhum arquivo foi modificado.*
