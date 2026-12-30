# Controle de Estoque — Documentação Técnica

## Visão geral

Sistema de controle de inventário de SIM cards (chips) e dispositivos. Registra entrada (compras), saída (entrega de SIM cards para ativação) e cancelamentos. Integrado ao sistema principal Gestora Smart com login unificado e permissões granulares.

**Acesso:** `sistema.gestorasmart.com.br/estoque`

**Permissão:** `can_view_estoque` + permissões granulares por página (`can_view_est_*`)

## Stack

- **Framework:** Next.js 16 (App Router) full-stack — frontend E rotas de API no mesmo app
- **Banco:** Google Sheets (sem banco próprio dedicado — dados lidos/escritos em planilhas)
- **Docker:** container `estoque`, com volume próprio para uploads temporários
- **basePath Next.js:** `/estoque`

## Integração com o sistema principal

### Login unificado

Mesmo mecanismo do Guardião:
- Lê `localStorage.getItem('token')` e `localStorage.getItem('user')` gravados pelo sistema principal (mesma origem)
- Valida o JWT do backend FastAPI (`SECRET_KEY` compartilhada)
- Sem sessão do sistema principal = redireciona para `/`

### Autenticação nas rotas de API

Todas as rotas de API (`src/app/api/**/route.ts`) exigem autenticação via JWT. Acesso às rotas de dados é verificado antes de retornar qualquer dado das planilhas.

## Configuração de infraestrutura

**next.config.ts:**
```js
{
  basePath: "/estoque",
  trailingSlash: true,     // previne loop de redirect com nginx
  output: "standalone",
  serverExternalPackages: ["xlsx"]  // lib de Excel
}
```

**nginx:** `location /estoque/` proxeia para `127.0.0.1:3003` (ou porta configurada).

**Volume Docker:** usado para uploads temporários de planilhas (processamento sem persistência em banco).

## Páginas e funcionalidades

| Rota | Permissão | Descrição |
|---|---|---|
| `/estoque/dashboard` | `can_view_est_dashboard` | Dashboard geral de estoque |
| `/estoque/estoque-geral` | `can_view_est_geral` | Inventário geral de SIM cards |
| `/estoque/estoque-smart` | `can_view_est_smart` | Estoque SMART (produto específico) |
| `/estoque/estoque-smt` | `can_view_est_smt` | Estoque SMT |
| `/estoque/upload` | `can_view_est_upload` | Upload de planilhas de entrada/estoque |
| `/estoque/saida/dashboard` | `can_view_est_saida_dashboard` | Dashboard de saídas |
| `/estoque/saida/resumo` | `can_view_est_saida_resumo` | Resumo por operadora |
| `/estoque/saida/do-dia` | `can_view_est_saida_dia` | Saída do dia |
| `/estoque/saida/retornos` | `can_view_est_saida_retornos` | Retornos e reenvios |
| `/estoque/cancelamento/multa-contratual` | `can_view_est_canc_multa` | Controle de multas contratuais |
| `/estoque/configuracoes` | `can_view_est_config` | Configurações (IDs das planilhas) |

## Estrutura de rotas de API

```
src/app/api/
├── config/           → lê/salva IDs das planilhas Google Sheets (SHEET_IDs)
├── data/             → lê dados das planilhas (inventário, saídas)
├── export/           → exporta relatórios
├── export-multa-contratual/ → exporta relatório de multas
├── nova-compra/      → registra nova entrada de estoque
└── upload/           → recebe planilhas para processamento
```

## Integração Google Sheets

O Controle de Estoque usa Google Sheets como banco de dados. Cada categoria (entrada, saída, cancelamento) tem um `SHEET_ID` próprio configurado em Configurações.

**Configuração:** tela `/estoque/configuracoes` (permissão `can_view_est_config`) — IDs das planilhas de Saída e Cancelamento.

**Pendência:** `SHEET_IDs` de Saída e Cancelamento precisam ser configurados nas telas depois da integração (os IDs foram deixados em branco no deploy inicial).

## Componentes especiais

- `NovaCompraCell.tsx` — componente de registro de nova compra (entrada) na tabela de estoque geral
- Leitura e escrita de planilhas via `serverExternalPackages: ["xlsx"]`
- Páginas foram reescritas de Server Components para **Client Components** para proteger dados sensíveis (antes de integrar ao sistema, algumas páginas serviam dados sem autenticação)

## Notas de integração (20/08/2026)

**Integrado em 20/08/2026** — sistema do Thalles (Next.js 16, sem banco) integrado ao sistema principal.

Bugs resolvidos (os mesmos do Guardião, pois têm o mesmo padrão de integração):
1. `trailingSlash: true` — sem isso, loop infinito de redirect entre nginx e Next.js
2. `output: "standalone"` — build para container Docker
3. Componentes Server → Client — necessário para proteger dados (server components executam no servidor sem verificar autenticação do usuário no localStorage)

**Pendências após integração:**
- `SHEET_IDs` de Saída e Cancelamento (Thalles fornece)
- Testar escrita nas planilhas com autenticação real
