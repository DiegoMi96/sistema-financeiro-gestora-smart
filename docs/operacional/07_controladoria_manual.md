# Controladoria — Manual de Uso

> Para quem é: **Diretoria** e **Miranda** (Controller).
> Quando usar: para visualizar KPIs gerenciais, comparar realizado vs. planejado e acompanhar a saúde financeira da empresa.

---

## O que é a Controladoria

A Controladoria é um **dashboard gerencial estratégico** que exibe KPIs financeiros, vendas, operação, RH, logística e DFC (Demonstrativo de Fluxo de Caixa). Os dados vêm de uma **planilha Google Sheets** conectada ao sistema.

É uma aplicação separada (single-file HTML), acessada em: `https://sistema.gestorasmart.com.br/controladoria/`

---

## 1. Acessar a Controladoria

1. Faça login normalmente no sistema (`https://sistema.gestorasmart.com.br`)
2. No menu lateral, clique em **Controladoria**
3. O dashboard abre automaticamente com seu login (usa o mesmo token)

> Se aparecer tela em branco ou redirecionamento: verifique se seu usuário tem permissão `can_view_controladoria`. Peça ao admin se necessário.

---

## 2. Abas disponíveis

A Controladoria tem 7 abas, cada uma com permissão separada:

| Aba | O que mostra | Permissão |
|---|---|---|
| **Resumo Executivo** | 6 KPIs principais vs. planejado | `can_view_ctrl_indicadores` |
| **Resumo Financeiro** | DRE resumido | `can_view_ctrl_dre` |
| **Vendas & Performance** | Metas e resultados de vendas | `can_view_ctrl_sales` |
| **Operação** | Indicadores operacionais | `can_view_ctrl_ops` |
| **Logística** | Frete, remessas | `can_view_ctrl_logistics` |
| **RH** | Headcount, folha | `can_view_ctrl_rh` |
| **DFC Gerencial** | Fluxo de Caixa Gerencial | `can_view_ctrl_fluxo_caixa` |

---

## 3. Resumo Executivo — 6 KPIs vs. Planejado

O topo da Controladoria exibe 6 cards comparando **Realizado vs. Plano**:

- Os dados de **Plano** vêm da aba `Previsao_2026` da planilha Google Sheets
- Os dados de **Realizado** vêm das abas de dados do Google Sheets
- Os cards só mostram a comparação corretamente se **o plano do mês estiver preenchido** na planilha

> Se os cards mostrarem valores zerados ou "-": verifique se a aba `Previsao_2026` da planilha tem os dados do mês atual preenchidos.

---

## 4. Atualizar os dados (sincronizar com Google Sheets)

Os dados da Controladoria são lidos diretamente da planilha Google Sheets. Para atualizar:

1. **Atualize a planilha Google Sheets** com os dados mais recentes (faça isso normalmente no Sheets)
2. **Na Controladoria**, recarregue a página (F5) ou clique no botão de atualização da aba
3. Os dados serão buscados automaticamente

> O sistema faz a leitura das abas do Sheets via o endpoint `/api/sheets/sync?tab=NomeDaAba`. Não há sincronização automática periódica — a Controladoria busca os dados ao carregar cada aba.

---

## 5. Configurar a planilha Google Sheets (admin)

Se a planilha mudou de ID ou é a primeira configuração:

1. Acesse **Configurações** no menu lateral (permissão admin)
2. Vá em **Planilha** (aba de integração)
3. Configure:
   - **ID da planilha Google** (encontrado na URL: `docs.google.com/spreadsheets/d/**ID**/edit`)
   - **Credencial Service Account** (JSON da conta de serviço do Google com acesso à planilha)
4. Clique em **Testar conexão** para confirmar que funciona
5. Clique em **Salvar**

> A credencial fica guardada no banco de dados de forma segura (mascarada na API). Nunca compartilhe o JSON da Service Account.

---

## 6. Verificar a conexão com o Sheets

1. Em **Configurações → Planilha**, clique em **Testar conexão**
2. O sistema lista as abas disponíveis na planilha
3. Se der erro: verifique se a Service Account tem permissão de leitura na planilha

---

## 7. Indicadores manuais (edição direto no sistema)

Alguns indicadores podem ser editados diretamente no sistema (sem depender da planilha):

1. Na aba do indicador, clique no valor para editar
2. Digite o novo valor
3. Clique em **Salvar**

> Indicadores editados pelo sistema (`source: system`) **não são sobrescritos** por uma re-importação do Sheets. São a fonte de verdade para aquele dado.

---

## 8. Situações comuns

| Situação | O que fazer |
|---|---|
| Dados desatualizados | Recarregue a página — os dados são buscados ao entrar em cada aba |
| KPIs do Resumo Executivo zerados | Verifique se `Previsao_2026` tem os dados do mês preenchidos na planilha |
| Aba não aparece | Verifique permissão `can_view_ctrl_<aba>` com o admin |
| Erro de conexão com Sheets | Verifique se a Service Account ainda tem acesso à planilha; reconfigurar em Configurações |
| Dados errados em uma aba | Corrija na planilha Google Sheets e recarregue a Controladoria |

---

## 9. Deploy (atualizar o layout ou código)

A Controladoria é um arquivo único (`controladoria/index.html`). Para atualizar o layout:

1. Edite o arquivo `controladoria/index.html` no repositório
2. Faça `git push` no servidor
3. O nginx serve automaticamente o novo arquivo — sem rebuild, sem reiniciar container

> Qualquer edição no `index.html` deve ser cuidadosa — é um arquivo de ~4.000 linhas com toda a aplicação.

---

## Veja também

- [06_acessos_manual.md](06_acessos_manual.md) — como dar acesso à Controladoria e às abas específicas
