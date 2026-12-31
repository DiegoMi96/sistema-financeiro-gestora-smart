# Auditoria — Banco de Dados

Data: 31/12/2026 | Escopo: modelos, índices, migrações, integridade referencial

---

## 🔴 BAN-01 — Sem sistema de migrations (Alembic ou similar)

**Situação atual:** As tabelas são criadas via `Base.metadata.create_all()` no startup. Não há histórico de migrations, rollback, nem controle de versão do schema.

**Risco real:**
1. Se uma coluna nova precisa ser adicionada em produção, ou é feita via `ALTER TABLE` manual (sem rastreamento) ou o container é reiniciado com o `create_all` que ignora tabelas existentes.
2. Sem rollback automatizado, um deploy ruim pode exigir restore manual do banco.
3. Equipe não sabe o estado exato do schema em produção vs. o código.

**Solução proposta (risco: MÉDIO — setup inicial, depois operação normal):**
```bash
# Instalar alembic
pip install alembic

# Inicializar
alembic init alembic

# Gerar migration inicial a partir dos models existentes
alembic revision --autogenerate -m "initial_schema"

# Aplicar
alembic upgrade head
```
Depois, toda mudança de schema vira um arquivo de migration versionado, revisável e reversível.

---

## 🟡 BAN-02 — Tabelas dormentes sem remoção formal

**Situação:** As tabelas `ai_analyses` e `operational_diagnoses` ficaram no banco após remoção do módulo de Diagnóstico IA (07/10/2026). A permissão `can_view_fat_diagnostico_ia` também ficou.

**Risco:** Baixo em si, mas tabelas dormentes confundem desenvolvedores futuros e ocupam espaço sem propósito.

**Sugestão:** Com Alembic instalado (BAN-01), criar migration para:
```sql
DROP TABLE IF EXISTS ai_analyses CASCADE;
DROP TABLE IF EXISTS operational_diagnoses CASCADE;
-- remover permissão do enum/lista
```
Fazer backup antes. Risco: BAIXO se feito com backup.

---

## 🟡 BAN-03 — `billing_adjustments.client_id` nullable=False (duplicado de FAT-01)

Ver [02_faturamento.md — FAT-01](02_faturamento.md) para detalhes e solução.

---

## 🔵 BAN-04 — Ausência de índices em colunas de busca frequente

**Colunas sem índice detectadas:**
- `billing_adjustments.id_smart` — buscado frequentemente
- `cobranca_envios.boleto_ref` — usado na lógica de idempotência
- `asaas_payments_sync.external_reference` — used em lookup por boleto
- `itau_boletos.nosso_numero` — chave do upsert

**Sugestão:** Adicionar índices simples:
```sql
CREATE INDEX IF NOT EXISTS ix_adj_id_smart ON billing_adjustments(id_smart);
CREATE INDEX IF NOT EXISTS ix_cob_boleto_ref ON cobranca_envios(boleto_ref);
CREATE INDEX IF NOT EXISTS ix_asaas_ext_ref ON asaas_payments_sync(external_reference);
```
Não quebra nada — apenas performance.

---

## ✅ Pontos positivos confirmados

- Índices compostos em `billing_lines` (`cycle_id+id_smart`, `cycle_id+status`) — correto
- Uso de `db.execute(text(...))` direto para agregações — evita carregar 692k linhas via ORM
- `billing_client_summaries` como cache pré-calculado de totais — correto
- `ON CONFLICT DO UPDATE` (upsert) no import de boletos Itaú — sem duplicatas
- Tipos corretos: `Numeric` para valores monetários (sem float)
- Soft-delete não utilizado — sem complexidade desnecessária
- `payment_records` para pagamentos manuais — trilha auditável
- `asaas_remessa_jobs/itens` para controle de execução em background
