# Auditoria — Infraestrutura e Deploy

Data: 31/12/2026 | Escopo: Docker, DigitalOcean, Cloudflare Tunnel, SSL, CI/CD

---

## 🟡 INF-01 — Deploy manual via git push sem pipeline de CI

**Situação atual:** Deploy é feito via `git push` com PAT direto para o servidor DigitalOcean. Não há pipeline de CI (GitHub Actions, etc.) que rode testes antes do deploy.

**Risco:** Um push com bug chega diretamente em produção sem barreira automática. Um arquivo Python com sintaxe inválida, por exemplo, derruba o backend.

**Sugestão:** Adicionar GitHub Action mínima:
```yaml
# .github/workflows/ci.yml
name: CI
on: [push]
jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-python@v5
        with: { python-version: '3.12' }
      - run: pip install -r backend/requirements.txt
      - run: python -m py_compile backend/app/main.py  # syntax check mínimo
      - run: cd frontend && npm ci && npm run build    # build check
```
Risco da mudança: ZERO — apenas adicionar arquivo de CI.

---

## 🔵 INF-02 — SSL com validade curta (vence 05/03/2027)

**Situação:** Certificado SSL reemitido em 05/12/2026 (após expiração anterior), válido por 90 dias. Vence em 05/03/2027.

**Risco:** Se o renovação automática (`certbot renew` via cron) não funcionar, o sistema ficará inacessível por HTTPS.

**Verificar:** `crontab -l | grep certbot` no servidor — confirmar que a renovação automática está configurada.

**Sugestão:** Adicionar monitoramento de expiração de certificado. Serviços gratuitos como UptimeRobot têm alertas de SSL. Configurar alerta para 30 dias antes da expiração.

---

## 🔵 INF-03 — Cloudflare Tunnel sem fallback documentado

**Situação:** `smt.gestorasmart.com.br` passa por Cloudflare Tunnel real. Se o túnel cair (processo local parar, Windows reiniciar), o sistema fica offline sem alerta automático.

**Sugestão:**
1. Configurar `cloudflared` como serviço do Windows (auto-restart).
2. Adicionar monitoramento externo (UptimeRobot, BetterStack free tier) no endpoint `GET /health` para alertar quando o sistema ficar inacessível.

---

## ✅ Pontos positivos confirmados

- Docker Compose orquestrando backend + frontend + banco — ambiente reproduzível
- Docs da API (`/docs`) desabilitados em produção (`DEBUG=False`)
- PostgreSQL 16 — versão moderna e suportada
- Cloudflare Tunnel para exposição segura (sem porta aberta diretamente)
- Certbot para SSL — gratuito e automatizável
- Variáveis sensíveis em `.env` (não hardcoded, exceto o SECRET_KEY padrão — ver SEG-01)
- 2 workers no backend para processamento paralelo (remessa Asaas, régua de cobrança)
