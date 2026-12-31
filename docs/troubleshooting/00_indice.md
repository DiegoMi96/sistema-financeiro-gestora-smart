# Guia de Troubleshooting — Gestora Smart

> **Data:** 31/12/2026
>
> **Propósito:** Lista de problemas conhecidos e como resolver. Consulte este guia quando algo der errado. Cada arquivo cobre um módulo específico com sintoma → causa → solução passo a passo.
>
> **Em caso de conflito com a documentação técnica, o código prevalece.** Atualize este guia quando um problema novo for resolvido.

---

## Primeiros Passos em Qualquer Problema

Antes de ir ao guia específico do módulo, verifique:

1. **O backend está rodando?**
   ```bash
   docker compose ps
   ```
   Se `backend` aparecer como `Exited`, reinicie: `docker compose up -d backend`

2. **O problema é só para você ou para todos?**
   - Só para você → pode ser cache do browser, sessão expirada ou permissão
   - Para todos → é problema de servidor ou de código

3. **Veja os logs:**
   ```bash
   docker compose logs backend --tail=50
   ```
   Procure por `ERROR`, `Exception` ou `Traceback`.

4. **Limpeza rápida:**
   - Faça logout e login novamente
   - Limpe o cache do browser (`Ctrl+Shift+R`)
   - Tente em aba anônima

---

## Sumário

| Arquivo | O que cobre |
|---|---|
| [01_faturamento.md](01_faturamento.md) | Ciclo travado, arquivo recusado, valor errado, ajuste com erro, exportação falha |
| [02_cobranca.md](02_cobranca.md) | E-mail não sai, WhatsApp pausado, disjuntor ativado, e-mail devolvido, fila vazia |
| [03_infraestrutura.md](03_infraestrutura.md) | Sistema fora do ar, 502, deploy, banco de dados, SSL, Google Sheets |

---

## Contatos de Suporte

| Área | Responsável | Quando acionar |
|---|---|---|
| Infraestrutura (servidor, deploy, banco, SSL) | **Diego** | Sistema fora do ar, erro 500, certificado expirado, deploy com problema |
| Sistemas Externos — Guardião / Estoque | **Thalles** | Guardião não carrega, Estoque com erro, integração com Sheets do estoque |
| Cobrança / Régua / Umbler | **Diego** | Disjuntor WhatsApp ativado, SMTP bloqueado, Umbler com erro |
| Regras de negócio / Faturamento | **Miranda** | Dúvida sobre cálculo, ajuste com valor errado, ciclo com inconsistência |

---

## Problemas Rápidos Mais Comuns

| Sintoma | Solução rápida |
|---|---|
| "Token inválido" / sessão caiu | Faça logout e login novamente |
| Dados desatualizados na tela | Pressione `F5` ou `Ctrl+R` para recarregar |
| Dados da Controladoria velhos | Menu → Configurações → Sincronizar Google Sheets |
| Comissionamento mostrando valor antigo | A tela atualiza ao entrar (staleTime = 0); se persistir, recarregue |
| Importação do Itaú falha silenciosamente | Verifique o formato do arquivo (13 colunas, sem coluna Descrição) |
| Dezembro não aparece no dropdown de ciclo Itaú | O ciclo de dezembro vence em janeiro — baixe o extrato de JANEIRO no portal Itaú |
| WhatsApp parado | Disjuntor ativado — acesse Configurações → WhatsApp → Ver motivo → Religar (somente admin) |
