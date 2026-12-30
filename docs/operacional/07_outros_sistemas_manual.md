# Manual Operacional — Controladoria, Guardião e Estoque

---

## PARTE A — Controladoria

### O que é

Dashboard gerencial da diretoria. Exibe KPIs financeiros, vendas, operação, RH, logística e DFC, puxando dados em tempo real do Google Sheets. Acesse em `sistema.gestorasmart.com.br/controladoria`.

**Quem acessa:** perfis com permissão `can_view_controladoria`. Cada aba tem permissão própria (veja abaixo).

---

### Como entrar

1. Faça login normalmente no sistema principal
2. No menu, clique em **Controladoria**
3. O dashboard abre diretamente — não há login separado (usa a sessão do sistema principal)

Se aparecer tela em branco ou redirecionamento para a raiz: seu perfil não tem permissão `can_view_controladoria`. Fale com o admin.

---

### Abas disponíveis e permissões

| Aba | Permissão necessária |
|---|---|
| Resumo Executivo | `can_view_ctrl_indicadores` |
| Resumo Financeiro | `can_view_ctrl_dre` |
| Vendas & Performance | `can_view_ctrl_sales` |
| Operação | `can_view_ctrl_ops` |
| Logística | `can_view_ctrl_logistics` |
| RH | `can_view_ctrl_rh` |
| DFC Gerencial | `can_view_ctrl_fluxo_caixa` |

---

### Cards "Realizado vs Plano" (6 KPIs do topo)

Os 6 cards do topo comparam o realizado do mês com o plano. Para aparecerem corretamente:

- O plano do mês precisa estar preenchido na aba **Previsao_2026** da planilha Google Sheets
- Se o plano não estiver preenchido, os cards mostram só o realizado (sem % de atingimento)

---

### Dados desatualizados ou em branco

Os dados vêm da planilha Google Sheets via o endpoint `/api/sheets/sync`. Se a tela mostrar erro ou dados antigos:

1. Verifique se a planilha Google Sheets está atualizada
2. Recarregue a página (F5)
3. Se persistir, acesse **Configurações → Planilha** e clique em **Testar conexão**
   - Permissão necessária: `can_manage_users`
   - Se falhar, a service account ou o ID da planilha está incorreto — fale com o admin

---

### Configurar a planilha (admin/gestor)

Acesse **Configurações → Planilha**:

1. Cole o **ID da planilha** Google Sheets (string alfanumérica da URL)
2. Cole o **JSON completo** da Service Account (fornecido pelo Google Cloud)
3. Clique em **Salvar**
4. Use **Testar conexão** para confirmar que as abas estão acessíveis

**Atenção:** o JSON da Service Account é mascarado na interface após salvo. Para substituir, cole o novo JSON completo.

---

### Deploy de alterações

O dashboard é um arquivo HTML estático (`controladoria/index.html`). Para publicar alterações:

```bash
git add controladoria/index.html
git commit -m "atualização dashboard controladoria"
git push
```

Sem reiniciar container. Sem rebuild. O nginx serve o novo arquivo imediatamente.

---

## PARTE B — Guardião

### O que é

Sistema de controle de consumo de franquias de linhas móveis. Monitora quando uma linha ultrapassa 100% (individual) ou 300% (compartilhada) da franquia e gera **acionamentos** (alertas). Permite enviar e-mail (Brevo) e SMS (SmsMarket) de notificação.

**Acesso:** `sistema.gestorasmart.com.br/guardiao`

**Responsável pelo sistema:** Thalles (desenvolvedor original).

---

### Como entrar

1. Faça login normalmente no sistema principal
2. No menu, clique em **Guardião**
3. A sessão do sistema principal é usada automaticamente — não há login separado

Se aparecer redirecionamento para a raiz: sem permissão `can_view_guardiao`. Fale com o admin.

---

### Mapeamento de perfis

| Perfil no sistema principal | Perfil no Guardião |
|---|---|
| Admin, Gestor | Admin |
| Contas a Receber | Analyst |
| Outros | Viewer |

---

### Páginas e permissões

| Página | Permissão |
|---|---|
| Dashboard | `can_view_grd_dashboard` |
| Histórico de Importes | `can_view_grd_importacoes` |
| Linha do Tempo | `can_view_grd_timeline` |
| Consumo Crítico | `can_view_grd_analises` |
| Histórico de Envios | `can_view_grd_envios` |
| Não Acionados | `can_view_grd_nao_acionados` |
| Importar Planilha | `can_view_grd_upload` |
| Acionamentos | `can_view_grd_alerts` |
| Histórico de Acionamentos | `can_view_grd_history` |
| Histórico Mensal | `can_view_grd_historico_mensal` |
| Clientes | `can_view_grd_clientes` |
| Regras de Consumo | `can_view_grd_configuracoes` |

---

### Fluxo operacional típico

1. **Importar planilha de consumo** (aba "Importar Planilha")
   - Faça upload do arquivo com os dados de consumo do mês
   - O sistema analisa linha a linha e identifica linhas acima do threshold

2. **Verificar Consumo Crítico**
   - Acesse a aba para ver linhas que ultrapassaram o limite
   - Linhas na aba "Não Acionados" = críticas mas sem acionamento ainda

3. **Criar acionamentos**
   - Na aba "Acionamentos", os alertas gerados ficam listados
   - Marque como resolvido quando o problema for tratado

4. **Enviar notificações (opcional)**
   - E-mail via Brevo e SMS via SmsMarket, se as chaves estiverem configuradas
   - Histórico de envios fica na aba correspondente

---

### Telas com erro de banco de dados

Se qualquer tela de dados mostrar erro de conexão, o problema é a variável `GUARDIAO_DATABASE_URL` (connection string do Neon). Essa variável só o Thalles tem.

**O que fazer:** contate o Thalles para fornecer a string de conexão e configurá-la no docker-compose.

A autenticação e o menu funcionam normalmente mesmo sem o banco — só os dados das telas ficam indisponíveis.

---

### Variáveis de ambiente

| Variável | Status | O que faz |
|---|---|---|
| `GUARDIAO_DATABASE_URL` | **Pendente** (Thalles) | Banco de dados Neon — sem isso nenhuma tela mostra dados |
| `GESTORA_JWT_SECRET` | Configurado | Autenticação unificada |
| `GUARDIAO_CRON_SECRET` | Opcional | Limpeza mensal automática |
| `GUARDIAO_BREVO_API_KEY` | Opcional | E-mail de alerta |
| `GUARDIAO_SMSMARKET_USER` | Opcional | SMS de alerta |
| `GUARDIAO_SMSMARKET_PASSWORD` | Opcional | SMS de alerta |

---

### Problemas comuns

| Sintoma | Causa | Solução |
|---|---|---|
| Redirecionamento para login ao acessar /guardiao | Sem sessão no sistema principal | Faça login no sistema primeiro |
| Todas as telas mostram erro de banco | `GUARDIAO_DATABASE_URL` não configurada | Contate o Thalles |
| Página não carrega (loop de redirect) | Bug de proxy nginx | Verificar `trailingSlash: true` no next.config.js |

---

## PARTE C — Controle de Estoque

### O que é

Sistema de controle de inventário de SIM cards (chips) e dispositivos. Registra entrada (compras), saída (entrega de SIM cards para ativação) e cancelamentos. Dados armazenados no Google Sheets.

**Acesso:** `sistema.gestorasmart.com.br/estoque`

---

### Como entrar

1. Faça login normalmente no sistema principal
2. No menu, clique em **Estoque**
3. Sessão unificada — não há login separado

---

### Páginas e permissões

| Página | Permissão |
|---|---|
| Dashboard geral | `can_view_est_dashboard` |
| Estoque Geral | `can_view_est_geral` |
| Estoque SMART | `can_view_est_smart` |
| Estoque SMT | `can_view_est_smt` |
| Upload de planilhas | `can_view_est_upload` |
| Dashboard de Saídas | `can_view_est_saida_dashboard` |
| Resumo de Saídas | `can_view_est_saida_resumo` |
| Saída do Dia | `can_view_est_saida_dia` |
| Retornos | `can_view_est_saida_retornos` |
| Multas Contratuais | `can_view_est_canc_multa` |
| Configurações | `can_view_est_config` |

---

### Configurar IDs das planilhas (primeira vez ou troca)

Acesse **Estoque → Configurações** (`can_view_est_config`):

1. Cole o ID da planilha de **Saída** (string da URL do Google Sheets)
2. Cole o ID da planilha de **Cancelamento**
3. Salve

**Atenção:** se os IDs não estiverem configurados, as abas de Saída e Cancelamento mostrarão erro. Os IDs são fornecidos pelo Thalles.

---

### Registrar nova entrada de estoque

1. Acesse **Estoque Geral** (`can_view_est_geral`)
2. Na tabela, localize o produto e clique no botão de nova compra (componente `NovaCompraCell`)
3. Preencha os dados da compra
4. Confirme — o registro é gravado diretamente na planilha Google Sheets

---

### Upload de planilhas

1. Acesse **Estoque → Upload** (`can_view_est_upload`)
2. Faça o upload do arquivo Excel/XLSX
3. O sistema processa e atualiza os dados nas planilhas correspondentes
4. Arquivos são temporários — não ficam armazenados no servidor após o processamento

---

### Dados de saída ou cancelamento não aparecem

Causa mais comum: IDs das planilhas não configurados ou planilha sem compartilhamento com a service account.

1. Acesse **Configurações** e confirme que os IDs estão preenchidos
2. Verifique no Google Sheets se a planilha está compartilhada com o e-mail da service account
3. Se o erro persistir, contate o Thalles (que administra as planilhas originais)

---

### Problemas comuns

| Sintoma | Causa | Solução |
|---|---|---|
| Saída/Cancelamento sem dados | SHEET_IDs não configurados | Configurações → preencher IDs |
| Dados desatualizados | Planilha Google Sheets desatualizada | Atualizar diretamente no Sheets |
| Erro de autenticação nas rotas | Sem sessão válida | Fazer login no sistema principal |
| Loop de redirect ao acessar /estoque | Bug de proxy (mesmo padrão do Guardião) | Verificar `trailingSlash: true` no next.config.ts |

---

## Resumo — acesso rápido

| Sistema | URL | Permissão base |
|---|---|---|
| Controladoria | `/controladoria` | `can_view_controladoria` |
| Guardião | `/guardiao` | `can_view_guardiao` |
| Estoque | `/estoque` | `can_view_estoque` |

Todos os três usam o login unificado do sistema principal. Sem sessão ativa = redirecionamento para a raiz.

Para problemas de banco no Guardião ou IDs de planilha no Estoque: contate o **Thalles** (responsável pelo banco Neon e pelas planilhas originais do Google Sheets).
