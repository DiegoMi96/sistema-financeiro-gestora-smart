# Controladoria — Documentação Técnica

**Sistema Gestora Smart | Módulo Controladoria**  
Atualizado: 2026-12-30

---

## Visão Geral

A Controladoria é um dashboard financeiro que exibe KPIs gerenciais, DFC (Demonstração de Fluxo de Caixa), comparativo Realizado × Plano e indicadores de margem. Os dados vêm de uma planilha Google Sheets gerenciada pelo financeiro.

**URL de produção:** `sistema.gestorasmart.com.br/controladoria/`  
**Link público (para apresentações):** `sistema.gestorasmart.com.br/api/public/apresentacao/<token>`

---

## Arquitetura

### Como o dashboard funciona

```
Google Sheets (planilha financeira)
       ↓ sync via /sheets/sync (autenticado — exige login + can_view_controladoria)
backend/app/services/google_sheets.py (cache em system_settings)
       ↓ /api/sync → nginx → FastAPI
controladoria/index.html (SPA em HTML/CSS/JS puro)
       ↓ servido como arquivo estático pelo nginx
```

### Arquivos principais

| Arquivo | Função |
|---|---|
| `controladoria/index.html` | Dashboard SPA (~4111 linhas, HTML/JS/CSS numa única página) |
| `routers/sheets.py` | Endpoints `/sheets/sync`, `/sheets/config`, `/sheets/cache/clear` |
| `services/google_sheets.py` | Leitura da planilha via API do Google (credencial em `system_settings`) |
| `routers/apresentacao.py` | Endpoints do link público de apresentação |
| `services/previsao_apresentacao.py` | Leitura da planilha de previsão para o link público |

### Tabelas/configurações

A Controladoria não tem tabelas próprias no banco. Usa `system_settings` para:
- `sheets_sync_credentials` — credencial da conta de serviço Google (JSON)
- `sheets_spreadsheet_id` — ID da planilha Google Sheets
- `apresentacao_controladoria_token` — token do link público (apagar desliga o link)
- `apresentacao_previsao_json` — JSON da aba de previsão para o link público

---

## Integração Google Sheets

### Abas lidas

| Aba | Conteúdo |
|---|---|
| `AAAA` (ex.: `2026`) | DFC anual — receitas, despesas, resultado |
| `Saidas_AAAA` | Detalhamento de saídas |
| `Operadoras_AAAA` | Faturamento por operadora |
| `Previsao_AAAA` | Plano orçamentário do ano (para o comparativo Realizado × Plano) |

### Sync e cache

- `POST /sheets/sync` — força a leitura da planilha e atualiza o cache em `system_settings`
- `POST /sheets/cache/clear` — limpa o cache (próxima chamada vai ao Google)
- **Autenticação obrigatória:** ambos exigem `get_current_user` + `can_view_controladoria`

> **Segurança corrigida (24/10/2026):** os endpoints `/sheets/sync` e `/sheets/cache/clear` eram desprotegidos (acessíveis com uma chave fixa em texto no HTML público). Agora exigem o token JWT do sistema. Se precisar de chamadas externas (scripts), usar o token do usuário autenticado.

---

## KPIs do topo

6 cards que comparam **Realizado** do mês atual × **Plano** (aba `Previsao_AAAA` do Google Sheets):

1. Receita Bruta
2. Deduções
3. Receita Líquida
4. Despesas Operacionais
5. EBITDA
6. Margem EBITDA

> Os cards só aparecem com o valor planejado se a aba `Previsao_AAAA` tiver os dados do mês. Sem eles, mostra só o realizado.

---

## Deploy

A Controladoria não usa React nem Vite — é um arquivo HTML estático versionado no repositório (`controladoria/index.html`).

**Para publicar mudanças:**
```bash
# No servidor de produção:
cd /opt/gestora-smart
git pull
# Não precisa rebuild — nginx serve o arquivo estático diretamente
```

**Para o link público:** se o `index.html` da Controladoria mudar, rodar:
```bash
python3 controladoria/gerar_apresentacao.py
# Depois fazer deploy do backend (o HTML gerado fica em backend/app/static/)
```

---

## Link Público de Apresentação

URL: `https://sistema.gestorasmart.com.br/api/public/apresentacao/<token>`

- Dados ao vivo da planilha Google Sheets (cache de 5 min por aba)
- Esconde Configurações, menu do usuário e "Trocar módulo"
- `noindex`, `no-store`, `no-referrer` nos cabeçalhos
- **Desligar o link:** apagar ou trocar `apresentacao_controladoria_token` em Configurações (sem deploy)

### Aba Previsão no link público
Dados de um arquivo Excel de previsão separado (`PREVISAO.xlsx`), não da planilha principal.

**Atualizar a previsão:**
```bash
# No container do backend:
python -m app.services.previsao_apresentacao arquivo.xlsx > previsao.json
# Gravar o JSON na chave apresentacao_previsao_json em system_settings
```

---

## Endpoints

```
GET    /sheets/config          → configuração da integração Google Sheets
PUT    /sheets/config          → atualizar credencial e ID da planilha
POST   /sheets/sync            → forçar sync com Google Sheets (autenticado)
POST   /sheets/cache/clear     → limpar cache (autenticado)

GET    /public/apresentacao/{token}/sync         → dados da planilha (link público)
GET    /public/apresentacao/{token}/previsao     → aba de previsão (link público)
```

---

## Permissões

| Permissão | Acesso |
|---|---|
| `can_view_controladoria` | Ver o dashboard e as rotas de sync |
| Admin | Configurar credenciais e ID da planilha |

---

## Notas técnicas

1. **O dashboard é monolítico** — toda a lógica de renderização está em `controladoria/index.html`. Não há componentes React ou build step.
2. **Login do sistema** — a Controladoria usa o mesmo token JWT (`localStorage.getItem('token')`) que o sistema principal. O "login visual" próprio da Controladoria é código legado inativo.
3. **Dados em cache** — o dashboard lê o cache do banco, não o Google Sheets diretamente. Se os dados estiverem desatualizados, clicar em "Atualizar" no dashboard ou chamar `/sheets/sync`.
4. **Separação de cards (bug histórico):** bug de "pulo" para a Controladoria no F5 foi corrigido — cards compartilhavam rotas; fix = menu da Controladoria só com rotas próprias + `activeModule` sync no `sessionStorage` + menu derivado da URL.
