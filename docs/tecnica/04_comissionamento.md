# Módulo 03 — Comissionamento

Este módulo tem **duas partes independentes** com origens e escopos diferentes:

1. **Comissionamento de executivos/vendedores** — sistema separado (protótipo em `Downloads/comissionamento_prototipo`), regras complexas por operadora e faixa de satisfação.
2. **Comissionamento dos analistas (Contas a Receber)** — integrado ao sistema principal, calcula comissão por adimplência dos boletos.

---

## Parte 1 — Comissionamento de Executivos

### Arquivos

| Arquivo | Responsabilidade |
|---------|-----------------|
| `backend/app/routers/comissionamento.py` | API de comissionamento de vendedores (`/comissionamento/*`) |
| `frontend/src/pages/comissionamento/` | Telas: Consolidado, Executivo, Vendedor, Dealer, Indicadores, Projeto Especial, Gestor de Operações, Diretor Comercial, Diretor Administrativo, Cadastro, Importar |
| `Downloads/comissionamento_prototipo/REGRAS_DE_NEGOCIO.md` | **Ler antes de alterar cálculos** — regras de negócio completas |

### Permissões por aba

| Permissão | Aba |
|-----------|-----|
| `can_view_com_consolidado` | Consolidado (visão geral) |
| `can_view_com_executivo` | Detalhe por executivo |
| `can_view_com_vendedor` | Detalhe por vendedor |
| `can_view_com_dealer` | Dealers |
| `can_view_com_indicadores` | Indicadores |
| `can_view_com_projeto_especial` | Projeto Especial |
| `can_view_com_gestor_operacoes` | Gestor de Operações |
| `can_view_com_diretor_comercial` | Diretor Comercial |
| `can_view_com_diretor_adm` | Diretor Administrativo |
| `can_view_com_cadastro` | Cadastro de regras |
| `can_view_com_importar` | Importar planilha |

### Regras principais (resumo)

- Comissão calculada por **linha individual**, cruzando com `ss_ID` (vínculo cliente-vendedor).
- **Preço por coluna Operadora** no ar desde out/2026.
- Projeto Especial: valida contra planilha (Imperio/Loja).
- **Sempre ler `REGRAS_DE_NEGOCIO.md` antes de alterar qualquer cálculo**.

---

## Parte 2 — Comissionamento dos Analistas (Contas a Receber)

### Arquivos

| Arquivo | Responsabilidade |
|---------|-----------------|
| `backend/app/routers/analyst_commission.py` | API (`/analyst-commission/*`) |
| `frontend/src/pages/billing/AnalystCommissionPage.jsx` | Tela da aba Comissionamento |

### Conceito

Calcula comissão por **adimplência**: o analista ganha uma porcentagem do que foi recebido no dia do vencimento (dentro da janela).

### Vencimentos e janelas

Boletos são agrupados pelo dia de vencimento: **10, 15, 20 ou 25**.

Cada vencimento tem sua janela de "recebido no dia":
- Dia útil comum: vencimento e dia seguinte.
- Sábado: sábado ao terça (1 dia útil depois).
- Domingo: domingo ao terça (1 dia útil depois).
- Feriado: não há calendário de feriados — trata como dia útil normal.

**Vencimento usado**: `COALESCE(asaas_payments_sync.original_due_date, due_date)` — usa o vencimento ORIGINAL do Asaas (não o alterado). Itaú só tem o vencimento atual.

### Cálculo

```
meta_minima = meta × (1 − margem_meta_pct / 100)
              # padrão: margem_meta_pct = 5% → meta_minima = 95% da meta

comissão = percentual × recebido_no_dia
           # só liberada se recebido_no_dia >= meta_minima (meta 0 = sem meta)
```

### Configuração

Tabela `analyst_commission_config`: uma linha por mês + dia de vencimento.

| Campo | Descrição |
|-------|-----------|
| `mes` | Mês de referência (YYYY-MM) |
| `dia` | Dia de vencimento (10/15/20/25) |
| `percentual` | % sobre o valor recebido |
| `meta` | Meta em R$ (0 = sem meta) |

Mês sem configuração herda o mês anterior.

Configuração global `system_settings.analistas_margem_meta_pct`: margem de tolerância da meta (padrão 5%).

### Endpoints

```
GET  /analyst-commission/{mes}         → resultado do mês por vencimento
GET  /analyst-commission/config/{mes}  → configuração do mês
POST /analyst-commission/config        → salva configuração
```

### Universo de boletos considerados

- Boletos Asaas + boletos do Itaú (`itau_boletos`) com vencimento no mês.
- Clientes do ciclo de faturamento cruzados por CNPJ.
- Cliente do ciclo sem boleto → entra no "faturado" mas não no "recebido".
- Cliente do Asaas fora do ciclo → não entra (ex.: clientes avulsos).

### Atualização de dados

A aba usa `staleTime: 0` + `refetchOnMount: 'always'` para sempre mostrar dados frescos.  
O upload de arquivo do Itaú invalida também a query `['analyst-commission', ...]`.

### Salário base

Exibido num bloco separado na tela, não entra no cálculo da comissão por adimplência.

### Pendência

Comissão por **analista individual** (carteira de clientes por analista) ainda não implementada — hoje o cálculo é global para o grupo de Contas a Receber.
