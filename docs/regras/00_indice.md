# Regras de Negócio — Gestora Smart

**Data:** 31/12/2026

## Propósito

Este é o **livro de regras** do sistema — decisões tomadas, critérios definidos e fórmulas usadas. Não é manual de uso (isso está em `docs/operacional/`) nem documentação técnica (isso está em `docs/tecnica/`).

Aqui você encontra o **porquê** e o **como** das regras de negócio: por que o ciclo de dezembro aparece em janeiro, como é calculada a comissão, quando um ajuste remove 100% do componente, quem pode fazer o quê e por quê.

> **Nota importante:** Em caso de conflito entre este documento e o código, **o código prevalece**. Atualize este documento quando uma regra mudar.

---

## Sumário

| Arquivo | Módulo | O que cobre |
|---|---|---|
| [01_faturamento_regras.md](01_faturamento_regras.md) | Faturamento | Ciclo, proporcionais, status, fórmulas, Clube Smart, ajustes, aba Atenção |
| [02_cobranca_regras.md](02_cobranca_regras.md) | Cobrança | Régua, janela de envio, disjuntor, WhatsApp, prioridade de etapas, e-mails devolvidos |
| [03_comissionamento_regras.md](03_comissionamento_regras.md) | Comissionamento | Janela de pagamento, fim de semana, 95% de margem, cálculo por vencimento |
| [04_acessos_regras.md](04_acessos_regras.md) | Gestão de Acessos | Hierarquia de perfis, gestor de área, permissões individuais, auditoria |

---

## Como usar este documento

- **Antes de implementar uma mudança:** consulte as regras do módulo afetado para entender o que existe e por quê.
- **Ao tomar uma decisão de negócio:** documente aqui o que foi decidido, quando e por quem.
- **Em caso de dúvida sobre um comportamento:** este documento explica a lógica esperada; o código é a fonte final de verdade.
