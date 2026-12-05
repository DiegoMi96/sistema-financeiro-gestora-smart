# Cobrança v2 — checklist de construção (aprovado pelo Diego em 04/12/2026)

Referência visual: `prototipos/cobranca_v2.html` (protótipo aprovado, dados fictícios, fora do git).
Regra: **levar layout E estrutura do protótipo**. Nada de inventar tela nova; o que estiver no protótipo vai para o sistema.
Marcar `[x]` assim que cada item estiver feito E testado no ambiente de teste (gs_test). Publicar só fora da janela de envio.

## Decisões de negócio (não mudar sem o Diego)
- **Boleto de ciclo × avulsa:** Asaas com `[ Competência …` na descrição = boleto de ciclo; sem isso = **avulsa**
  (SMS "Referente a compra de N envios", Placas, equipamentos/Pedido SP_, Anuidade de Simcard, parcelas de pedido…).
  Itaú = sempre ciclo.
- **Conferência com o ciclo só vale para boleto de ciclo.** Avulsa nunca fica em "conferir" nem vira "boleto a mais".
- Situação do Itaú vem da planilha que o analista sobe no Painel (Resumo por banco); Asaas vem da API (sync).
- Nada sai sozinho: "Gerar e-mails" na Carteira só coloca na Fila (aguardando aprovação).
- Envio continua desligado + modo teste até o Diego ligar.

## PARTE 1 — Carteira + conferência + Gerar e-mails (feita e testada no gs_test em 04/12/2026)
- [x] Backend `GET /cobranca/carteira`: boletos Asaas + Itaú (abertos + pagos recentes), com tipo ciclo/avulsa,
      ciclo (MM/AAAA), banco, vencimento, valor, situação, nº boleto, PDF Itaú, e-mail/contato, WhatsApp autorizado,
      última comunicação (último envio) e próximo passo.
- [x] Modo "ciclo escolhido": todos os clientes do ciclo, inclusive **pago** e **sem boleto emitido**.
- [x] Conferência (`services/conferencia_ciclo.py`): avulsa do Asaas = ok automático (não entra na soma do ciclo).
- [x] Backend `POST /cobranca/carteira/gerar`: boletos escolhidos → itens na Fila (mensagem automática pela
      situação ou escolhida: lançamento, lembrete, vencimento, em atraso); travados (sem e-mail / sem PDF / conferir) com motivo.
- [x] Backend prévia do e-mail (layout real) para um cliente da seleção.
- [x] Front: cabeçalho novo (título com barra verde, pill "Envio desligado · modo teste", linha cinza de frescor),
      abas com ícones e contadores; aba **Carteira** como 1ª aba.
- [x] Front Carteira: 4 cards coloridos (Em Aberto, A Vencer, Vence Hoje, Vencidos) com 4 linhas clicáveis e balão "i";
      no ciclo escolhido: Faturado · Pago · A Vencer · Vencido.
- [x] Filtros numa linha: Ciclo, Situação (padrão Em aberto), Banco, Vencimento (+ período), Buscar; tags abaixo.
- [x] Tabela: ordenação ↑↓, "+" personalizar colunas (arrastar, marcar, restaurar padrão, salvo no navegador),
      paginação 10/25/50/100, Anterior/páginas/Próximo, Ir para página; coluna Contato com selos.
- [x] Seleção + barra "Gerar e-mails para a fila" + modal com opções de mensagem e prévia.
- [x] Coluna "Boleto" na lista de clientes do ciclo (commit eb2aa66, já pronto) sobe junto.

## PARTE 2 — Fila, Pendências e visual das outras abas
- [x] Fila de envios com coluna "O que falta" (+ botão que resolve) + cards (Prontos, Travados, Aprovados, Enviados hoje),
      filtros Etapa/Situação/Canal/Banco/Buscar, ordenação e paginação no servidor (`/envios` ganhou `origem`, `hoje`,
      `ordem`, `desc`), "Aprovar os N prontos", prévia com o HTML real do e-mail. **Uma linha por item** (o aviso de
      lançamento já é 1 por cliente com N boletos; as outras etapas continuam 1 por boleto — agrupar exigiria mudar a fila).
- [x] Aba **Pendências** (cards: sem e-mail, Itaú sem PDF, conferir com o ciclo, ciclo sem boleto, e-mails devolvidos,
      vencidos +7 dias, planilha do Itaú velha).
- [x] **E-mails devolvidos dentro de Pendências** (botão "Ver devolvidos" abre pop-up com cards + tabela + Liberar);
      aba Devolvidos sai.
- [x] Boletos Itaú, WhatsApp, Pausas, Configuração: cards neutros, filtros numa linha, tabelas com ordenação/paginação
      — mesma função de hoje (`v2ui.jsx`: Filtros, useOrdem, Pager). WhatsApp e Boletos ordenam dentro da página.
      **Régua ficou como está** (o Diego não quis mexer na Régua).
- [x] Configuração: todos os campos com a mesma borda/fonte (inclui `input` sem `type`).

## Detalhes que a Parte 2 precisa saber
- Itens gerados pela Carteira têm `manual = true` (API da fila devolve `manual`) — mostrar na Fila nova.
- CSS pronto em `frontend/src/pages/cobranca/cobranca.css` já tem `.rg-card`, `.pend-card`, `.cfg-*`, `.drop`, `.aviso-off`, `.neutro`.

## Pendências fora do código
- Sugestões de configuração ao Diego: "Avisar boletos emitidos a partir de" = 20/11/2026, janela 15 dias, decidir Lembrete.
- Conferência usa a emissão para achar o ciclo; ciclo 10/2026 tem data_fim 31/10 → Itaú emitido ~20/10 cai no ciclo 09 ("boleto a mais"). Perguntar ao Diego se a conferência deve usar a competência (como a Carteira).
- Sync do Asaas só atualiza vencimentos do mês atual e anterior: boleto aberto mais antigo pode estar desatualizado.

## Menu do Faturamento (04/12/2026, junto da Parte 2)
- [x] Seções PAINÉIS / FATURAMENTO / CONTAS A RECEBER / CADASTROS / ADMINISTRAÇÃO (campo `section` no item do
      `ModuleContext`, só no Faturamento; outros módulos seguem `NAV_SECTIONS`), barra verde no título, separador
      entre seções, ícone em quadrado cinza arredondado, menu 232px (05/12), itens peso 400 e ativo 600.
- Nomes (decididos pelo Diego; corrigido em 04/12 — a 1ª versão saiu invertida): /atencao → **Regras de Faturamento**; /ajustes → **Contestações de Cobrança**;
  Cobrança → **Comunicação de Cobrança**; Lançamento Asaas → **Importação de Boletos**. Rotas não mudaram.

## Padrão visual único das telas (04/12/2026, pedido do Diego: "todas as abas no mesmo tamanho de letra")
- Título: `.gs-page-title` (22px, negrito, **barra verde** à esquerda) em toda tela; subtítulo `.gs-page-sub` (13px cinza).
- Tabelas: regra global em `index.css` sob `.gs-main` (o `<main>` do Layout): cabeçalho 11px maiúsculas cinza, célula 13px.
  Selos/badges ficam em 12px. Não colocar `text-xs`/`text-sm`/`fontSize` solto em célula — herda os 13px.
- Ordenação e paginação: `components/ui/Tabela.jsx` → `<Setas ativo dir/>` (↑↓ cinza, ↑ ou ↓ verde na coluna ordenada) e
  `<Paginacao page pages setPage por setPor info/>` (Registros por página 10/25/50/100 · Anterior/páginas/Próximo · Ir para página),
  iguais aos da Comunicação de Cobrança. Já usados em Clientes, Contestações e Painel.
- Conferido no gs_test a 1440px: as 9 telas com título 22px+barra, th 11px, td 13px; colunas alinhadas; campos com a fonte da página.
- Decisão do Diego (04/12): na tela Contestações de Cobrança (/ajustes) o botão continua **"Novo Ajuste"** — não trocar para "Nova contestação".
- **Padrão compacto (05/12):** uma linha por registro. Nome do cliente em `.gs-nome` (1 linha, "…" e nome completo no
  passar do mouse, largura clamp 140–260px) + ID Smart em `.gs-id` (12px cinza). Selos 12px/600 com padding 2px 8px.
  Na Carteira a 1366px: linhas de 55px (antes 88–113px) e tabela cabe sem rolagem lateral. Removidas as larguras
  mínimas fixas antigas da coluna Cliente (190px e 230px) que empurravam a tabela.
- **Tudo 1px menor (05/12, pedido do Diego):** título 21px, subtítulo 12px, cabeçalho de tabela 10px, texto da tabela
  e nome do cliente 12px, ID Smart e selos 11px, paginação 11,5px. Vale para as 9 telas (regra global + cobranca.css).
- **Mesmo tratamento nas 9 telas (05/12):** célula de cliente `.gs-nome` + `.gs-id` também em Regras de Faturamento
  (coluna "ID Smart" separada saiu; o ID fica embaixo do nome), Clientes e Painel; números dos cards de topo 20px em
  todas (`.gs-value`, Contestações, Comissionamento, Comunicação); títulos de seção sem `text-base/text-sm` solto;
  cards de Regras numa linha só (6 colunas no desktop). Conferido a 1366px: nenhuma tabela estoura a largura,
  nenhum número estoura o card, colunas alinhadas com o cabeçalho.
- **Alinhamento único (05/12):** em toda tabela, a coluna Cliente/rótulo (1ª coluna) fica à esquerda e **todas as
  outras centralizadas** — cabeçalho e célula iguais. Comunicação: regra no fim do cobranca.css (`th.l`,
  `td:has(> .gs-nome)`). Regras, Clientes (Endereço), Painel (Semana e Resumo por banco), Configurações (exclusões)
  ajustados na própria tela. Exceção: campos de formulário (Configurações → Parâmetros de cálculo).
- **Cards do Faturamento (05/12):** mesmo formato dos cards do Painel (ícone 40px, rótulo, valor 20px, 1 linha de
  apoio `.gs-sub`); a quebra Ativo/Pré-ativo/Suspenso virou a linha de apoio (antes ocupava 3 linhas e deixava os
  4 cards altos e vazios). Regra do Diego: mudou uma coisa, ajusta o que depende dela.
- **Carteira abre no ciclo atual (05/12, pedido do Diego):** o filtro Ciclo vem preenchido com o ciclo mais recente
  aprovado/fechado (1º da lista que a API manda). Virou o padrão: não aparece como etiqueta; escolher outro ciclo ou
  "Todos" cria a etiqueta e o × / "limpar filtros" voltam para o ciclo atual. Atalhos que já mandam um ciclo
  (preset) não são sobrescritos. Quando aprovar o ciclo de dezembro, ele passa a ser o padrão sozinho.
- **Velocidade ao trocar de tela (05/12):** `frontend/src/prefetch.js`. Ao abrir um módulo, quando o navegador fica
  ocioso, baixa o código das telas do menu e pré-busca a Carteira (`carteiraQuery`, só para quem vê a Comunicação).
  Dados da Carteira ficam guardados 30 min (gcTime; antes 5 min) e continuam sendo conferidos a cada visita
  (staleTime 60s → mostra o que tem e atualiza em segundo plano). Teste no gs_test com recarga do zero: Comunicação
  abriu em ~50ms (antes esperava o download de ~650KB + ~0,6s do servidor); 1 chamada só à /cobranca/carteira.
  Próximo passo possível se ainda pesar: enxugar o JSON da /cobranca/carteira (3,5MB sem compressão).
- **Filtros sem "buraco" (05/12):** seletor de 2 opções (`.seg`, ex.: Boletos Itaú → Mostrar) ocupa o campo inteiro,
  com borda igual aos outros; todo campo da barra de filtros (lista, busca, data, seletor) com 35px de altura.
