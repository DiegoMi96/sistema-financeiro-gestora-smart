# Auditoria — Fluxos de Aprovação e Controles Internos
**Data:** 2026-12-31  
**Escopo:** Todos os fluxos de aprovação, permissões e trilhas de auditoria  
**Status:** Apenas leitura — nenhum arquivo foi alterado

---

## Resumo Executivo

O sistema tem permissões granulares bem implementadas via `require_permission()`. Os fluxos de aprovação do faturamento são sólidos. A maior brecha encontrada é que `delete_cycle` requer apenas `can_upload_files` (permissão de analista) em vez de `can_approve_billing` (permissão de gestor) — um analista pode deletar ciclos em rascunho/revisão sem aprovação superior.

---

## Faturamento: Fluxo de Status

### Progressão RASCUNHO → APROVADO — 🟢 BOM

- Deleção: só em `rascunho`, `revisao` ou `erro` ✅
- Aprovação: requer `can_approve_billing` ✅
- Ciclo FECHADO: protegido contra deleção ✅

### Permissão de Deleção Muito Ampla — 🟡 ATENÇÃO

**Arquivo:** `billing.py:229`

```python
def delete_cycle(
    current_user: User = Depends(require_permission("can_upload_files")),
```

`can_upload_files` é a permissão de **analista**, não de gestor. Um analista com permissão de upload pode deletar um ciclo que está em `REVISAO` (aguardando aprovação do gestor). Isso permite que o analista descarte o trabalho de processamento sem a aprovação do gestor.

**Proposta:** Mudar para `require_permission("can_approve_billing")` ou adicionar verificação dupla:
```python
# Rascunho/erro → can_upload_files é suficiente
# Revisao → requer can_approve_billing
if cycle.status == "revisao" and not get_permission(current_user, "can_approve_billing"):
    raise HTTPException(403, "Somente gestor pode deletar ciclo em revisão")
```

### Race Condition em Aprovação Dupla — 🟢 BAIXO RISCO

Dois gestores aprovando simultaneamente: o segundo `db.commit()` sobrescreve o primeiro sem conflito detectado. Risco baixo porque: (1) há poucos gestores, (2) a aprovação é idempotente (resultado final é APROVADO de qualquer forma). Sem ação necessária.

---

## Ajustes Manuais

### Auditoria de Ajustes — 🟢 BOM

`BillingAdjustment` tem campos `created_by`, `approved_by`, `created_at` — trilha de auditoria completa. ✅

### Ajuste em Ciclo Fechado — 🟢 BOM

`billing.py:1538`: ciclo FECHADO não aceita novos ajustes. ✅

### Ajuste Automático (aba Atenção) — 🟡 ATENÇÃO

Ajustes criados pelo motor (desconto da aba Atenção) têm `analista="Sistema (aba Atenção)"`. Se o ciclo for reprocessado, os ajustes antigos são apagados e recriados. O histórico de ajustes anteriores é perdido para o ciclo reprocessado.

**Proposta:** Apenas documentar o comportamento esperado — é intencional (evita duplicação).

---

## Cobrança — Fila de Envio

### Aprovação por Analista — 🟢 BOM

Nenhum e-mail sai sem aprovação do analista (modo `aprovar`). Para etapas automáticas, a chave `regua_envio_ativo` precisa estar ligada. ✅

### Item Aprovado com Cliente Pausado — 🟢 VERIFICADO

Código verifica pausa no momento do ENVIO, não apenas na aprovação. Mesmo se aprovado, item de cliente pausado não é enviado. ✅ (verificado em `cobranca.py` via `_cliente_pausado()`)

---

## Comissionamento dos Analistas

### Freeze Mensal — 🟢 BOM

`analyst_commission_freeze.py` usa advisory lock. Apenas admins/gestores com permissão adequada podem travar/destravar.

### Analista Vê Comissão de Outro — 🟢 BOM (verificado)

`analyst_commission.py:173`: "analista comum só enxerga o PRÓPRIO comissionamento, ignorando user_id". O parâmetro `user_id` da URL é ignorado para usuários sem permissão de gestor/admin. ✅

---

## Gestão de Acessos

### Gestor de Área — 🟢 BOM

Gestor de área só pode modificar usuários dentro de sua área (Operações/Comercial/Administrativo). Implementado em `permissions.py`. ✅

### Gestor Criando Admin — 🟢 BOM

Criar usuário com role ADMIN requer que `current_user.role == ADMIN`. Gestor não pode criar admin. ✅

### Remoção de Própria Restrição — 🟡 VERIFICAR

Não foi possível confirmar se um gestor de área pode remover sua própria restrição de área. Recomenda-se verificar `auth.py::update_user` para garantir que gestor não pode alterar seu próprio `area_manager_of`.

---

## Configurações do Sistema

### Chaves de API em Configurações — 🟢 BOM

`settings.py` requer `can_view_configuracoes` para leitura e role ADMIN para escrita de chaves sensíveis. As chaves são mascaradas na resposta da API. ✅

### Modo Produção Asaas — 🟢 BOM

`asaas_criar_modo = producao` requer: role ADMIN + ciclo APROVADO/FECHADO + digitação de texto de confirmação. Triple confirmation. ✅

---

## Tabela de Prioridades

| # | Achado | Severidade | Ação |
|---|--------|-----------|------|
| 1 | `delete_cycle` com permissão muito baixa | 🟡 Média | Proteger deleção em REVISAO com `can_approve_billing` |
| 2 | Analista pode ver comissão de outro via URL | 🟡 Média | Verificar validação de `user_id` no endpoint |
| 3 | Gestor pode remover própria restrição de área | 🟡 Média | Verificar `update_user` |
| 4 | Histórico de ajustes perdido em reprocessamento | 🔵 Informativo | Comportamento intencional, documentar |

---

*Auditoria realizada em modo somente-leitura. Nenhum arquivo foi modificado.*
