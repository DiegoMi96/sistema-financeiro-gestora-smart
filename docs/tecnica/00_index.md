# Gestora Smart — Documentação Técnica

**Versão:** Dezembro/2026  
**Responsável:** Miranda (Controller Financeiro)

---

## O que é este sistema

Sistema financeiro web da Gestora Smart, empresa B2B de conectividade que vende SIM cards e soluções M2M/IoT (rastreamento veicular, terminais POS) com as operadoras Vivo, Tim e Claro.

Substitui um processo 100% manual em Excel com 669 mil+ linhas e ~3.000 boletos mensais.

---

## Índice de documentos

| # | Módulo | Arquivo | Descrição |
|---|---|---|---|
| 1 | **Faturamento** | [01_faturamento.md](01_faturamento.md) | Motor de cálculo, ciclos, Clube Smart, Asaas, boletos Itaú, comissionamento de analistas |
| 2 | **Comunicação de Cobrança** | [02_cobranca.md](02_cobranca.md) | Régua de e-mail + WhatsApp, fila de envio, PDFs Itaú, conferência boleto × ciclo |
| 3 | **Controladoria** | [03_controladoria.md](03_controladoria.md) | Dashboard financeiro, Google Sheets, KPIs, link público de apresentação |
| 4 | **Comissionamento** | [04_comissionamento.md](04_comissionamento.md) | Comissão de parceiros, cadastro por link personalizado, leitura de inventário |
| 5 | **Guardião** | [05_guardiao.md](05_guardiao.md) | Sistema externo (Thalles), login unificado, Neon |
| 6 | **Controle de Estoque** | [06_controle_estoque.md](06_controle_estoque.md) | Sistema externo (Thalles), Google Sheets, Next.js 16 |
| 7 | **Organograma** | [07_organograma.md](07_organograma.md) | Estrutura hierárquica, fotos de colaboradores |
| 8 | **Gestão de Acessos** | [08_gestao_acessos.md](08_gestao_acessos.md) | Perfis, permissões granulares, JWT, gestores de área |
| 9 | **Infraestrutura** | [09_infraestrutura.md](09_infraestrutura.md) | DigitalOcean, Docker, deploy, backup, SSL, nginx |

---

## Stack tecnológico

```
Backend:   FastAPI (Python 3.12) + PostgreSQL 16
Frontend:  React 18 + Vite + Tailwind CSS
Externos:  Next.js (Guardião + Estoque, Thalles)
           HTML puro (Controladoria + Comissionamento)
Infra:     DigitalOcean + Docker Compose + nginx + Cloudflare Tunnel
```

---

## Mapa de roteamento — onde cada botão vai

| O usuário clica em... | Vai para... | Componente |
|---|---|---|
| Faturamento (menu) | `/billing` | `BillingPage.jsx` |
| Ciclo específico | `/billing/:id` | `BillingCyclePage.jsx` |
| Cliente no ciclo | `/billing/:id/clients/:id_smart` | `ClientDetailPage.jsx` |
| Atenção (menu Faturamento) | `/billing/attention` | `AttentionPage.jsx` |
| Importação de Boletos | `/billing/:id/lancamento` | `LancamentoAsaasPage.jsx` |
| Comunicação de Cobrança (menu) | `/cobranca` | `CobrancaPage.jsx` |
| Dashboard (admin) | `/dashboard` | `AdminDashboard.jsx` |
| Dashboard (analista) | `/dashboard` | `AnalystDashboard.jsx` |
| Comissão de analistas | `/billing/comissao-analistas` | `AnalystCommissionPage.jsx` |
| Clientes | `/clientes` | `ClientsPage.jsx` |
| Organograma | `/organograma` | `OrganoPage.jsx` |
| Gestão de Acessos | `/acessos` | `AcessosPage.jsx` |
| Configurações | `/configuracoes` | — |
| Guardião | card na welcome page | Sistema externo (Next.js) |
| Controle de Estoque | card na welcome page | Sistema externo (Next.js) |
| Controladoria | card na welcome page | `controladoria/index.html` |
| Comissionamento | card na welcome page | `comissionamento/index.html` |

---

## Regras invioláveis do sistema

1. **Nunca filtrar boletos Itaú por `vencimento - 1 mês`** — o ciclo já faz isso via `CICLO_SQL`. Ver [01_faturamento.md](01_faturamento.md).
2. **Nunca alterar `CICLO_SQL`** sem entender o ciclo rolante — boletos de dezembro/2026 têm vencimento em janeiro/2027.
3. **Nunca carregar `billing_lines` via ORM para agregações** — 692 mil registros. Sempre SQL direto.
4. **Nunca remover entradas de `REAJUSTE_RODADAS`** em `billing_engine.py` — zeraria reajustes históricos.
5. **Nunca reprocessar um ciclo** sem verificar se parcelas do Clube Smart deste ciclo já foram cobradas num ciclo posterior.
6. **Nunca enviar WhatsApp ou e-mail** sem a chave `regua_envio_ativo = 1` e aprovação manual.
7. **Teste de e-mail:** só para `financeiro@gestorasmart.com.br` — nunca para o cliente real sem autorização explícita.

---

## Fluxo completo de um mês de faturamento

```
~Dia 20 do mês anterior
└── Baixar inventário CSV da operadora
└── Baixar planilha de Vencimentos

~Dia 21-25
└── Faturamento → Novo Faturamento → Upload 7 arquivos
└── Aguardar processamento (background, pode demorar ~10 min para 692 mil linhas)
└── Revisar ciclo na tela (clientes, breakdown, ajustes)
└── Aprovar ciclo

Após aprovação
└── Comunicação de Cobrança → Carteira → Gerar e-mails de lançamento
└── Fila → Aprovar envios
└── Baixar extrato do Itaú e importar na aba Boletos Itaú
└── Vincular PDFs dos boletos Itaú (aba Boletos Itaú)

Ao longo do mês
└── Acompanhar fila de envio (lembretes, vencimentos, atraso, bloqueio)
└── Monitorar comissionamento de analistas
└── Registrar pagamentos manuais (PIX, depósito) no Dashboard
```
