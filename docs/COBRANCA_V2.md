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
- [ ] Fila de envios agrupada por cliente com coluna "O que falta" + cards (Prontos, Travados, Aprovados, Enviados hoje).
- [ ] Aba **Pendências** (cards: sem e-mail, Itaú sem PDF, conferir com o ciclo, ciclo sem boleto, e-mails devolvidos,
      vencidos +7 dias, planilha do Itaú velha).
- [ ] **E-mails devolvidos dentro de Pendências** (botão "Ver devolvidos" abre pop-up com cards + tabela + Liberar);
      aba Devolvidos sai.
- [ ] Régua, Boletos Itaú, WhatsApp, Pausas, Configuração: cards neutros (sem cor), busca na linha dos filtros,
      tabelas com ordenação/paginação — **mesma função de hoje**, só layout.
- [ ] Configuração: todos os campos com a mesma borda/fonte (hora, número, senha).

## Detalhes que a Parte 2 precisa saber
- Aba "E-mails devolvidos" ainda existe na Parte 1 (sai na Parte 2, vai para dentro de Pendências).
- Itens gerados pela Carteira têm `manual = true` (API da fila devolve `manual`) — mostrar na Fila nova.
- CSS pronto em `frontend/src/pages/cobranca/cobranca.css` já tem `.rg-card`, `.pend-card`, `.cfg-*`, `.drop`, `.aviso-off`, `.neutro`.

## Pendências fora do código
- Sugestões de configuração ao Diego: "Avisar boletos emitidos a partir de" = 20/11/2026, janela 15 dias, decidir Lembrete.
- Conferência usa a emissão para achar o ciclo; ciclo 10/2026 tem data_fim 31/10 → Itaú emitido ~20/10 cai no ciclo 09 ("boleto a mais"). Perguntar ao Diego se a conferência deve usar a competência (como a Carteira).
- Sync do Asaas só atualiza vencimentos do mês atual e anterior: boleto aberto mais antigo pode estar desatualizado.

## Menu do Faturamento (04/12/2026, junto da Parte 2)
- [x] Seções PAINÉIS / FATURAMENTO / CONTAS A RECEBER / CADASTROS / ADMINISTRAÇÃO (campo `section` no item do
      `ModuleContext`, só no Faturamento; outros módulos seguem `NAV_SECTIONS`), barra verde no título, separador
      entre seções, ícone em quadrado cinza arredondado, menu 240px (nome longo quebra linha).
- Nomes (decididos pelo Diego): Ajustes → **Regras de Faturamento**; Atenção → **Contestações de Cobrança**;
  Cobrança → **Comunicação de Cobrança**; Lançamento Asaas → **Importação de Boletos – Asaas**. Rotas não mudaram.
