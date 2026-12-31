# Auditoria — Módulo de Faturamento

Data: 31/12/2026 | Escopo: billing_engine, ciclos, ajustes, exportações, PDF

---

## 🔴 FAT-01 — Bug confirmado: `client_id` nullable=False em billing_adjustments

**Arquivo:** `backend/app/models/__init__.py:201`

```python
client_id = Column(Integer, ForeignKey("clients.id"), nullable=False)
```

**Problema:** O campo `client_id` em `billing_adjustments` é NOT NULL, mas o faturamento identifica clientes por `id_smart` (não por `client_id`). Durante o processamento do motor, ajustes são criados sem `client_id`, causando `NotNullViolation` ao tentar criar ajuste manual pela tela.

**Impacto:** Funcionalidade de ajuste manual quebrada. Já documentado no CLAUDE.md como bug conhecido.

**Solução proposta (risco: MÉDIO — migração de banco + restart):**
```python
# models/__init__.py
client_id = Column(Integer, ForeignKey("clients.id"), nullable=True)  # era nullable=False
```
Requer migration:
```sql
ALTER TABLE billing_adjustments ALTER COLUMN client_id DROP NOT NULL;
```
Depois de rodar a migration, fazer restart do backend. Nenhuma lógica de negócio muda — `client_id` já era ignorado na prática.

---

## 🟡 FAT-02 — PDF por cliente: endpoint não implementado

**Arquivo:** `backend/app/services/pdf_generator.py` (stub), `backend/app/routers/billing.py` (sem o endpoint)

**Problema:** O CLAUDE.md indica que `pdf_generator.py` foi implementado com ReportLab, mas o endpoint `GET /billing/cycles/{id}/clients/{id_smart}/pdf` não existe no `billing.py`. Clientes não conseguem obter PDF individual.

**Impacto:** Feature prometida ausente. Sem risco de dados, mas bloqueia fluxo operacional.

**Solução proposta:** Criar o endpoint no `billing.py` que chama `pdf_generator.gerar_pdf(cycle_id, id_smart, db)` e retorna `StreamingResponse`. Baixo risco — apenas adição de rota.

---

## 🟡 FAT-03 — Discrepância residual ~R$27k (Ciclo 11)

**Situação:** Diferença entre o sistema e o Excel manual do Diego. A causa principal foi identificada (normalização "Aguardando→Ativo"), mas a diferença residual não foi totalmente explicada.

**Risco:** Se o ciclo 11 foi fechado e cobrado, o impacto já aconteceu. Para ciclos futuros, a discrepância pode não se repetir se a base de dados de entrada estiver correta.

**Sugestão:** Antes do próximo ciclo, comparar linha a linha uma amostra de 20 clientes entre o Excel antigo e o sistema para confirmar que a lógica está convergindo.

---

## 🔵 FAT-04 — `confirm()` nativo do browser usado para confirmação de exclusão

**Arquivo:** `frontend/src/pages/billing/BillingPage.jsx:167`

```javascript
if (confirm(`Excluir o ciclo com falha...`)) {
```

**Problema:** `window.confirm()` não pode ser estilizado, bloqueia a thread do browser e é bloqueado por alguns pop-up blockers. Inconsistente com o restante da UI que usa modais React.

**Solução proposta:** Substituir por modal de confirmação React (padrão já usado em outras partes do sistema). Risco zero — apenas UX.

---

## 🔵 FAT-05 — Sem tratamento de erro de rede em `isLoading`

**Arquivo:** `frontend/src/pages/billing/BillingPage.jsx:34`

```javascript
const { data: cycles = [], isLoading } = useQuery({...})
```

Não há handler para `isError` — se a API falhar, a tela mostra uma lista vazia sem mensagem de erro.

**Solução proposta:** Adicionar `isError` e renderizar um alerta quando a consulta falhar. Risco zero.

---

## ✅ Pontos positivos confirmados

- Motor de cálculo com batch de 5.000 linhas — sem risco de timeout
- Fluxo de aprovação com estados `RASCUNHO → REVISAO → APROVADO → FECHADO` bem definido
- Exportação Excel usa summaries pré-calculadas (evita carregar 692k linhas)
- Índices compostos em `billing_lines` — queries performáticas
- `CNPJ_EXCLUIDOS` hardcoded no motor — proteção contra faturar empresas erradas
- Reprocessar ciclo apaga ajustes antigos — sem duplicidade de descontos
- Idempotência no processamento da remessa Asaas (`externalReference`)
- Validação de data início/fim no frontend antes de enviar
