# Auditoria — Módulo Comissionamento
**Data:** 2026-12-31
**Auditor:** Sistema automatizado
**Status:** Concluída

---

## Resumo executivo

O módulo é composto por dois sistemas distintos: o **Comissionamento dos Analistas** (FastAPI + PostgreSQL, router `analyst_commission.py`) e o **Comissionamento de Vendedores/Dealers** (aplicação HTML/JS estática em `/comissionamento/`, com persistência migrada para o banco via `routers/comissionamento.py`). Ambos estão em produção e funcionando com dados reais.

O Comissionamento dos Analistas apresenta lógica de cálculo sólida e bem documentada, com regras de negócio complexas corretamente implementadas (vencimento original do Asaas, janela de fim de semana, margem de 5%, congelamento no dia 28). O mecanismo de freeze protege contra regressões causadas pela sincronização do Asaas — uma lição diretamente extraída do incidente de outubro/2026. A segurança de acesso está correta: admin edita tudo, analista vê apenas o próprio dado.

Foram encontrados três problemas que merecem atenção: (1) uma inconsistência no congelamento que faz `boletos != pagos` em meses abertos e `boletos == pagos` em meses fechados, enganando os analistas ao conferir; (2) ausência de índice na coluna `original_due_date` da tabela `asaas_payments_sync`, que é o filtro principal da query mais pesada do módulo; e (3) uma janela de risco no dia de fechamento (dia 28) quando o vencimento do dia 25 cai em dia que empurra a janela exatamente até o dia 28.

O Comissionamento de Vendedores é uma aplicação JavaScript complexa com regras de negócio críticas vivendo no lado do cliente. Isso é um risco de auditabilidade (qualquer pessoa com acesso ao DevTools consegue ver as fórmulas e manipulá-las localmente), mas a persistência no banco já está protegida por permissões granulares (`can_view_com_*`). Dois bugs conhecidos e corrigidos durante o desenvolvimento (soma acumulativa nas fontes do Dealer, faixa de vigência da Ione comparando mês errado) demonstram que a lógica é frágil nessa área e merece testes formais antes de cada ciclo.

---

## Achados

### 🔴 Crítico

#### Freeze congela `boletos` como igual a `pagos` — discrepância com mês aberto

- **Arquivo:** `backend/app/services/analyst_commission_freeze.py:73-79`
- **Descrição:** A função `fechar_mes` chama `_boletos_detalhados`, que retorna **apenas os boletos pagos dentro da janela** (linha 465 do `analyst_commission.py`: `WHERE {pago_expr}`). No loop de agregação, qualquer linha do tipo `'recebido'` incrementa tanto `a["boletos"] += 1` quanto `a["pagos"] += 1`. O resultado é que, no congelamento, `boletos == pagos` sempre. Já no mês aberto (query principal, linhas 277-284), `boletos` conta **todos** os boletos elegíveis (pagos e não pagos) e `pagos` conta apenas os pagos. Brenda ou Carlo, ao abrir um mês fechado e comparar com a planilha de conferência, vão ver uma taxa de inadimplência aparente de 0% (pagos/boletos = 100%) que nunca existiu na realidade.
- **Impacto:** Dado incorreto exibido na tela após fechamento. Se `boletos` for usado como denominador em alguma análise futura, os números serão errados. A planilha de conferência exportada (`/export`) para meses fechados lista apenas os boletos pagos (porque vem de `AnalystCommissionLockBoleto` que só grava os pagos), então a conferência também fica incompleta.
- **Sugestão:** Em `fechar_mes`, separar `boletos_total` (todos os elegíveis, independente de pagamento) de `pagos`. Isso exige um segundo acumulador. Alternativa mais simples: ajustar `_boletos_detalhados` para retornar também os boletos não pagos com um flag `pago=False`, ou criar uma segunda query só para contar elegíveis. Para a planilha de conferência, adicionar as linhas não pagas com status visível.
- **Risco de mudança:** Requer refactoring em `fechar_mes` e potencialmente em `_boletos_detalhados`. Meses já congelados não são reabertos automaticamente — apenas novos fechamentos seriam corrigidos. Os números de `recebido`/`faturado` não são afetados, apenas os contadores de `boletos`.

---

#### Ausência de índice em `asaas_payments_sync.original_due_date`

- **Arquivo:** `backend/app/main.py:108-109` (definição de índices), `backend/app/models/extra.py:88`
- **Descrição:** A query principal do módulo filtra por `COALESCE(original_due_date, due_date) >= :ini AND COALESCE(original_due_date, due_date) < :fim`. Os índices existentes na tabela são `ix_aps_status_due` (status, due_date) e `ix_aps_credit_date` (credit_date). Nenhum cobre `original_due_date` isoladamente nem a expressão `COALESCE(original_due_date, due_date)`. Com sincronização acumulando ~3.000 boletos/mês e `MONTHS_BACK=2` (meses sincronizados), a tabela pode ter dezenas de milhares de linhas. O PostgreSQL não consegue usar índice em expressão com `COALESCE` sobre duas colunas sem um índice de expressão explícito.
- **Impacto:** Full sequential scan em `asaas_payments_sync` a cada acesso à tela de Comissionamento (meses abertos), a cada fechamento do dia 28 e a cada exportação de planilha. Com crescimento da base, a tela pode ficar lenta.
- **Sugestão:** Criar índice de expressão: `CREATE INDEX IF NOT EXISTS ix_aps_original_or_due ON asaas_payments_sync (COALESCE(original_due_date, due_date));` — adicionar em `main.py` junto dos outros índices da tabela. Alternativamente, criar índice simples em `original_due_date` e aceitar que o planner escolha o melhor.
- **Risco de mudança:** Nenhum — apenas DDL em produção. Pode ser executado online sem lock (PostgreSQL cria índices sem travar leitura por padrão com `CREATE INDEX CONCURRENTLY`).

---

### 🟡 Importante

#### Fechamento no dia 28 pode cortar pagamentos do vencimento 25 quando há fim de semana

- **Arquivo:** `backend/app/services/analyst_commission_freeze.py:34-38`
- **Descrição:** O fechamento ocorre a partir do dia 28 (`DIA_FECHAMENTO = 28`). A janela do vencimento 25 é calculada como: "do dia 25 até 1 dia depois do 1º dia útil". Se o dia 26 for sábado, o 1º dia útil seguinte é segunda (28), e a janela vai até terça (29). Nesse cenário, o freeze no dia 28 congela os dados **antes** de a janela do dia 25 fechar, perdendo pagamentos feitos na segunda (28) e terça (29) que deveriam entrar no recebido.
- **Impacto:** Comissão do vencimento 25 calculada a menor quando o dia 26 é sábado. O fechamento de um mês com esse padrão congela dados incompletos. Este cenário é raro mas previsível (acontece em qualquer mês onde o dia 26 é sábado).
- **Sugestão:** Verificar no `_mes_a_fechar` se a janela do vencimento 25 já encerrou antes de fechar. Implementar uma função que calcule a data mais tardia de todas as janelas do mês (`max(janela_fim para todos os dias em DIAS)`) e só fechar quando `hoje > max_janela_fim`. Alternativamente, mover o `DIA_FECHAMENTO` para 30 (a janela máxima do vencimento 25 nunca passa do dia 29 mesmo com fim de semana).
- **Risco de mudança:** Baixo — apenas a lógica de `_mes_a_fechar`. Meses já fechados não são afetados.

---

#### Subqueries correlacionadas em `_boletos_detalhados` — risco de lentidão com volume alto

- **Arquivo:** `backend/app/routers/analyst_commission.py:468-476`
- **Descrição:** A query de detalhe (usada pelo fechamento e pela exportação) contém subqueries correlacionadas: `(SELECT MIN(e2.gdate) FROM elig e2 WHERE e2.doc = bs.doc)`. Esta subquery é executada uma vez por linha de `base`, e `base` pode ter centenas de clientes. Embora o PostgreSQL otimize subqueries correlacionadas em alguns casos, isso pode ser um bottleneck com ~3.000 clientes/mês.
- **Impacto:** A exportação e o fechamento do dia 28 podem ser lentos. Com crescimento da base, o timeout de 2 minutos (padrão do ambiente) pode ser atingido.
- **Sugestão:** Substituir a subquery correlacionada por um `LEFT JOIN` com um CTE pré-calculado: `elig_min AS (SELECT doc, MIN(gdate) AS min_gdate FROM elig GROUP BY doc)`. Isso computa uma vez e faz join, em vez de repetir a subquery por linha.
- **Risco de mudança:** Médio — refactoring de query complexa. Testar contra os dados reais de um ciclo completo antes de publicar.

---

#### Tabela legada `analyst_commission_snapshot` sem dono no código

- **Arquivo:** `backend/app/models/__init__.py:773-778` (documentação inline)
- **Descrição:** O código registra a existência de uma tabela `analyst_commission_snapshot` no banco (criada "por algum mecanismo sem código correspondente no repo atual", descoberta em 12/11/2026). Essa tabela tem formato diferente do novo `analyst_commission_lock` e contém o fechamento de outubro/2026. Nenhum código no repo atual lê ou escreve nessa tabela — mas ela existe no banco de produção.
- **Impacto:** Se alguma migração futura ou script externo tentar usar essa tabela, pode ler dados inconsistentes. O nome similar (`snapshot` vs `lock`) pode causar confusão. A tabela pode acumular dados obsoletos indefinidamente.
- **Sugestão:** Investigar a origem da tabela `analyst_commission_snapshot` (logs do banco, histórico de migrations, scripts externos). Depois de confirmar que ninguém mais usa, dropar a tabela ou documentá-la formalmente. Não fazer nada sem entender a origem.
- **Risco de mudança:** Baixo se apenas investigação. Alto se tentar dropar sem confirmar a origem.

---

#### Comissionamento de vendedores — lógica de cálculo vive no JavaScript do cliente

- **Arquivo:** `/Users/diegomiranda/projetos/gestora-smart/comissionamento/index.html`, `vendedor.html`, `dealer.html`
- **Descrição:** Toda a lógica de cálculo de comissão (faixas da Ione, taxas do Hilario, bônus de célula, defasagem de 2 meses, etc.) está implementada em JavaScript no navegador. Qualquer pessoa com acesso à tela e ao DevTools pode: ver as regras de comissão de todos os parceiros, manipular variáveis de cálculo via console, e (se tiver permissão de escrita) gravar valores alterados no banco via `/comissionamento/estado`. O REGRAS_DE_NEGOCIO.md documenta vários bugs já corrigidos (soma acumulativa, faixa de vigência errada, mês de referência errado), todos de difícil detecção sem testes automatizados.
- **Impacto:** Sem testes automáticos sobre o JS, qualquer mudança futura pode introduzir regressão silenciosa (números errados sem mensagem de erro). O risco financeiro é real — a Ione teve um caso de R$1.820,00 calculado como R$1.020,00 que só foi descoberto porque o Diego tinha o número esperado de cabeça.
- **Sugestão:** Criar um conjunto de casos de teste com entradas e saídas esperadas para cada perfil (Vendedor, Dealer/Ione, Dealer/Hilario, Indicador, Projeto Especial). Podem ser testes simples em JavaScript (`console.assert`) ou uma planilha de conferência que o Diego valida antes de cada ciclo. A médio prazo, migrar o cálculo para o servidor (Python) para permitir testes unitários reais.
- **Risco de mudança:** Nenhum agora — apenas criação de testes, sem toque no código.

---

#### `GET /analyst-commission` acessível por qualquer usuário autenticado sem permissão específica

- **Arquivo:** `backend/app/routers/analyst_commission.py:162-164`
- **Descrição:** O endpoint `GET /analyst-commission` usa apenas `get_current_user` como dependência — não exige `can_edit_billing` nem nenhuma permissão granular. A lógica interna diferencia admin de analista e retorna 403 para quem não está em `analyst_salary`, mas um usuário autenticado com qualquer perfil (ex: Suporte Técnico) que não esteja na tabela de analistas recebe um 403 informativo, o que confirma indiretamente que o módulo existe e tem esse formato de acesso. Não é um vazamento de dados, mas o endpoint de exportação (linha 342) tem a mesma verificação frouxa.
- **Impacto:** Baixo — a verificação `is_analyst` previne acesso aos dados. Mas a ausência de uma permissão explícita significa que qualquer mudança futura no fluxo de autenticação pode não cobrir este endpoint.
- **Sugestão:** Adicionar `Depends(require_permission("can_edit_billing"))` como dependência do router (igual ao que `routers/comissionamento.py` faz com `can_view_comissao`), ou verificar `can_edit_billing` explicitamente no início de cada endpoint além das verificações já existentes. Isso daria consistência com os outros módulos.
- **Risco de mudança:** Baixo — pode quebrar acesso para analistas que não tenham `can_edit_billing` mas que são `is_analyst`. Verificar se os analistas (Brenda, Carlo) têm essa permissão antes de aplicar.

---

### 🟢 Melhoria

#### Herança de regra (`_rule_do_mes`) não protege contra regras muito antigas

- **Arquivo:** `backend/app/routers/analyst_commission.py:131-140`
- **Descrição:** A função `_rule_do_mes` herda a regra mais recente anterior sem limite de tempo. Se o Diego nunca criar uma regra para um analista novo, o sistema herda a mais antiga que existir no banco, possivelmente de um ano atrás. Isso pode passar despercebido (a tela mostra `herdada: true` mas o campo não é destacado visualmente).
- **Sugestão:** Adicionar um aviso mais visível na tela quando uma regra herdada tem mais de 3 meses de idade. No backend, o campo `herdada` já retorna, mas a data de origem não é incluída na resposta — incluir `herdada_de: {year, month}` para que o frontend possa alertar.
- **Risco de mudança:** Nenhum no backend existente — apenas adição de campo informativo.

#### Exportação de planilha carrega todas as linhas em memória

- **Arquivo:** `backend/app/routers/analyst_commission.py:401-408`
- **Descrição:** A exportação (`/export`) carrega todas as linhas de `AnalystCommissionLockBoleto` para um `AnalystCommissionLock` de uma vez (`db.query(AnalystCommissionLockBoleto).filter(...).all()`). Para um mês com 3.000 clientes e múltiplos boletos, isso pode ser centenas de milhares de linhas em RAM.
- **Sugestão:** Usar paginação com `yield_per` ou streaming direto para o openpyxl, em vez de carregar tudo em `linhas` e só depois iterar. O openpyxl já suporta `WriteOnlyWorkbook` para streaming.
- **Risco de mudança:** Baixo — refactoring interno sem mudança de interface.

#### Sem validação de período em `WindowIn` (janela pode ser de outro mês)

- **Arquivo:** `backend/app/routers/analyst_commission.py:563-564`
- **Descrição:** O endpoint `PUT /window` valida que `data_fim >= data_inicio`, mas não valida que as datas pertencem ao mês/ano especificado em `year/month`. Um admin poderia cadastrar uma janela com `year=2026, month=10, dia=10` mas `data_inicio=2027-03-10, data_fim=2027-03-11`, criando uma janela em um mês completamente diferente.
- **Sugestão:** Adicionar validação: `data_inicio.month == month and data_inicio.year == year` (ou aceitar ±1 mês para acomodar fins de semana que cruzam mês, mas documentar isso explicitamente).
- **Risco de mudança:** Nenhum — validação de entrada.

---

## Pontos positivos

1. **Freeze protege contra regressões de sincronização** — a lição do incidente de outubro/2026 foi aprendida e bem implementada. O lock de advisory (`pg_try_advisory_lock`) garante que dois workers não fecham o mesmo mês simultaneamente.

2. **Janelas configuráveis sem deploy** — o sistema antigo tinha `JANELAS_ESPECIAIS` hardcoded. A migração para `analyst_commission_window` editável pelo admin foi uma melhoria significativa de operabilidade.

3. **Rastreabilidade completa via AuditLog** — todas as escritas (config, salário, janela, fechamento manual) geram log com `user_id`, `action`, `entity` e `details`. Permite reconstruir qualquer mudança.

4. **Uso correto de `original_due_date`** — o campo `COALESCE(original_due_date, due_date)` para o Asaas e o tratamento separado do Itaú (que só tem o vencimento atual) está correto e bem documentado.

5. **Lógica de margem com tolerância numérica** — `recebido + 1e-9 >= meta * (1 - margem_pct / 100.0)` evita erros de ponto flutuante em valores exatamente na fronteira.

6. **Permissões granulares no Comissionamento de Vendedores** — o sistema de `_areas_da_chave` e `_pode_gravar_chave` garante que cada perfil (Diretor Comercial, Gestor de Operações, etc.) só vê e edita seus próprios dados, implementado de forma consistente.

7. **Isolamento do loop assíncrono** — `freeze_loop` captura exceções por iteração, garantindo que uma falha pontual no fechamento não derruba o worker inteiro.

---

## Pendências conhecidas

Registradas no código ou no REGRAS_DE_NEGOCIO.md e ainda não resolvidas:

1. **Faixas da Ione (Dealer `d2`) apenas definidas até Dez/2026** — falta o Diego especificar Jan/2027 em diante. Sem isso, a Ione fica sem faixa e a comissão dela calculará em zero a partir de janeiro.

2. **Motor de Regras de Comissão só cobre Dealer** — Indicador/Projeto Especial ainda usam regras fixas no código. Se um desses perfis precisar de regra customizada, exigirá deploy.

3. **Carteira por analista não implementada** — o cálculo atual usa a carteira toda (Asaas + Itaú, todos os clientes). A evolução para "percentuais diferenciados por analista" (carteira individual) ainda está pendente.

4. **Sem calendário de feriados** — a janela de fim de semana está implementada, mas feriados nacionais não são considerados. Um boleto vencendo na sexta com feriado na segunda (que seria o 1º dia útil) seria tratado como se segunda fosse dia útil. Documentado no código como limitação conhecida.

5. **500 clientes do ciclo de setembro sem `due_date` no arquivo de Vencimentos** — pendência de dados (não de código). O sistema já trata o caso, mas os vencimentos ficam sem a data de origem do ciclo.
