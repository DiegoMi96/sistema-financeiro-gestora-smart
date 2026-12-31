# Auditoria — Controladoria

Data: 31/12/2026 | Escopo: controladoria/index.html, sync Google Sheets, KPIs vs Plano

---

## 🟡 CTRL-01 — Node legado (:3000) ainda no ar como fallback do sync

**Situação:** O CLAUDE.md registra que o sync do Google Sheets foi migrado do Node legado para o FastAPI (`/sheets/sync`), mas o servidor Node antigo ainda está rodando como fallback.

**Risco:** Dois servidores fazendo sync para a mesma planilha podem causar conflito de dados (write concorrente, dados duplicados ou sobrescritos). Se o fallback for acionado sem que o operador perceba, dados podem ser gravados errado.

**Solução proposta:** Desligar o servidor Node legado. Antes de desligar:
1. Confirmar que o FastAPI sync está funcionando por pelo menos 2 ciclos completos.
2. Monitorar os logs do FastAPI para garantir nenhum erro de sync.
3. Matar o processo Node: `pm2 stop <nome>` ou equivalente.

Risco da solução: BAIXO — só desligar um processo.

---

## 🔵 CTRL-02 — KPIs vs Plano só aparecem se o plano estiver preenchido no mês

**Situação:** Os 6 KPIs do topo da Controladoria comparam Realizado vs Plano (aba `Previsao_2026`). Se o mês não tiver plano preenchido, os cards ficam sem comparativo.

**Sugestão:** Exibir mensagem explícita "Plano não definido para este mês" em vez de zero ou card vazio. Assim o operador sabe que é ausência de dado, não realização zero.

---

## ✅ Pontos positivos confirmados

- Dashboard single-file versionado no repo — deploy por git push sem rebuild
- Login próprio da Controladoria
- Credencial Google Sheets em `system_settings` — não hardcoded no código
- Tela de Configurações reativada para gerenciar credenciais
- KPIs com sparklines para tendência visual
