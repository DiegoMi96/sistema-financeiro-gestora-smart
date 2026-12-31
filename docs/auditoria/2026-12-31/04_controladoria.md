# Auditoria — Módulo Controladoria
**Data:** 2026-12-31  
**Escopo:** Dashboard single-file, sincronização com Google Sheets, SSO, configurações  
**Referências:** `controladoria/index.html`, `backend/app/routers/sheets.py`, `backend/app/routers/apresentacao.py`

---

## Resumo Executivo

A Controladoria funciona como um dashboard independente: um único arquivo HTML de ~4111 linhas servido estaticamente pelo nginx, com autenticação própria e integração com Google Sheets via FastAPI. A arquitetura é simples e funciona bem para o caso de uso atual (relatório para a gestão).

O maior risco arquitetural é a concentração em um único arquivo HTML massivo — difícil de manter e de auditar. A dependência do Google Sheets como fonte de dados cria fragilidade: se a planilha mudar de formato ou a credencial expirar, o dashboard para de funcionar sem log de erro visível ao usuário.

---

## Achados

### [MÉDIO] Token SSO exposto em query string (já registrado em 08_gestao_acesso.md)
**Arquivo:** `backend/app/routers/auth.py:434`  
**Severidade:** MÉDIO  
**Detalhe:** A URL de acesso ao dashboard da Controladoria inclui o token SSO como parâmetro GET (`?key=...`). Isso o expõe em logs de servidor, histórico do navegador e Referer headers.  
**Solução proposta:** Passar o token via fragmento de URL (`#key=...`) ou cookie HttpOnly com TTL curto.

---

### [MÉDIO] Dashboard single-file de 4111 linhas — risco de manutenção
**Arquivo:** `controladoria/index.html`  
**Severidade:** MÉDIO (manutenção, não funcional)  
**Detalhe:** Toda a lógica (autenticação, fetch de dados, renderização, gráficos, KPIs, alertas) está em um único arquivo HTML. Qualquer mudança de layout ou lógica exige edição direta nesse arquivo, sem modularidade.  
**Solução proposta:** Nenhuma ação imediata. Se a Controladoria for expandida significativamente, considerar migrar para React (como os outros módulos). Por ora, manter e documentar bem.

---

### [BAIXO] Falha da credencial do Google Sheets sem alerta visível
**Arquivo:** `backend/app/routers/sheets.py`  
**Severidade:** BAIXO  
**Detalhe:** A sincronização com o Google Sheets (`POST /sheets/sync`) usa uma credencial de service account armazenada em `system_settings`. Se a credencial expirar ou a planilha mudar de formato, o erro é logado no backend mas o dashboard simplesmente para de atualizar, sem mensagem clara para o usuário.  
**Solução proposta:** O endpoint de sync deveria retornar o erro para o frontend, que exibiria um banner de "Última sincronização com erro: HH:MM — verifique a credencial".

---

### [BAIXO] Legado Node.js (:3000) ainda no ar como fallback
**Referência:** memória `controladoria_integracao.md`  
**Severidade:** BAIXO  
**Detalhe:** O sync do Google Sheets foi migrado do Node legado (porta 3000) para o FastAPI, mas o serviço Node ainda está rodando como fallback.  
**Solução proposta:** Desligar o processo Node.js e remover do docker-compose assim que a migração para FastAPI estiver estável (já deveria estar — verificar).

---

### [BAIXO] Comparação "Realizado vs Plano" requer dados preenchidos na aba Previsao_2026
**Arquivo:** `controladoria/index.html`  
**Severidade:** BAIXO  
**Detalhe:** Os 6 KPIs do topo que comparam Realizado vs Plano dependem da aba `Previsao_2026` da planilha Google Sheets estar preenchida com o mês. Se o mês não estiver preenchido, os cards aparecem zerados sem mensagem explicativa.  
**Solução proposta:** Adicionar tooltip ou texto "Plano não preenchido para este mês" quando o valor planejado for zero/nulo.

---

## Arquitetura do Módulo

```
controladoria/index.html    → SPA estático servido pelo nginx
                              Auth própria com JWT do mesmo sistema
                              Fetch de dados via FastAPI /sheets/*

backend/app/routers/sheets.py    → sincroniza planilha Google Sheets
backend/app/routers/apresentacao.py → endpoint público para apresentação SSO
```

**Deploy:** git push → nginx serve o arquivo estático. Sem rebuild. Zero downtime.

---

## Pontos Positivos

- Deploy simples: só nginx, sem rebuild
- Cache de 5 minutos com thread lock no endpoint de apresentação
- Security headers configurados na apresentação pública
- Token SSO usa `secrets.compare_digest` (timing-safe)
- Sync migrado do Node legado para FastAPI (byte-idêntico)
- Credencial da planilha em `system_settings` (banco), não em arquivo de configuração

---

## Pendências Conhecidas

- Miolo pesado do Redesign do Resumo Executivo (sparklines, waterfall, alertas) — pendente por limite de API em sessão anterior
- Verificar se o processo Node.js (:3000) ainda está rodando e desligá-lo
- Confirmar preenchimento da aba `Previsao_2026` para jan/2027
