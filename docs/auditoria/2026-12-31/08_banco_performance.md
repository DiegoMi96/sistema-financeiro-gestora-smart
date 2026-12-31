# Auditoria — Banco de Dados e Performance
**Data:** 2026-12-31  
**Escopo:** Modelos, routers, configuração de pool, padrões de query, segurança de dados  
**Status:** Apenas leitura — nenhum arquivo foi alterado

---

## Resumo Executivo

O banco de dados está funcionalmente sólido para o volume atual (~692k linhas por ciclo, ~3.000 boletos mensais). Os índices críticos do faturamento estão bem definidos. Os advisory locks estão implementados corretamente nos processos concorrentes.

**Risco mais alto encontrado:** Ausência de Alembic — schema é criado por `create_all` em cada boot. Isso significa que colunas adicionadas em deploy não chegam ao banco de produção sem script manual.

---

## Achados por Categoria

### 1. Migrations — CRÍTICO

**Achado:** O sistema não usa Alembic nem nenhum outro sistema de migração. `app/main.py:58` chama `Base.metadata.create_all(bind=engine, checkfirst=True)`. Não existe diretório `backend/alembic/versions/`.

**Risco:** Quando uma nova coluna é adicionada ao modelo SQLAlchemy (ex.: `original_due_date` em `AsaasPaymentSync`, adicionada em 22/10/2026), ela só existe no banco de produção se alguém executou um `ALTER TABLE` manual. Se o deploy ocorrer sem o ALTER, a coluna simplesmente não existe em produção e o código quebra com `column does not exist`.

**Evidência:** O próprio CLAUDE.md documenta colunas adicionadas ao longo do tempo (ex.: `asaas_payments_sync.original_due_date`, `billing_cycles.data_inicio/data_fim`, `cobranca_envios.modo_teste/reservado_em/manual`) — cada uma exigiu intervenção manual no banco.

**Proposta de resolução (sem quebrar nada):**
```bash
# Inicializar Alembic no projeto (uma vez)
cd backend
pip install alembic
alembic init alembic
# Configurar alembic.ini com DATABASE_URL do .env
# alembic revision --autogenerate -m "estado_atual_2026_12_31"
# alembic upgrade head  (no ambiente de produção, antes do próximo deploy)
```
A partir daí, todo PR com mudança de modelo inclui `alembic revision --autogenerate`.

---

### 2. Connection Pool — ATENÇÃO

**Configuração atual** (`app/database.py`):
```python
pool_size=10,
max_overflow=20,
pool_pre_ping=True
```
Máximo: **30 conexões simultâneas**.

**Risco:** O sistema tem 2 workers Gunicorn + loop de cobrança rodando a cada 5 min + sync do Asaas a cada 20 min + geração de fila + envio SMTP. Em pico (aprovação do ciclo + sync + cobrança simultâneos), pode atingir o limite. Não há `pool_timeout` configurado (padrão SQLAlchemy = 30s), então conexão bloqueada pode travar o request por até 30s.

**Proposta:** Adicionar `pool_timeout=10` e monitorar com `SELECT count(*) FROM pg_stat_activity`. Sem urgência — situação atual é viável para o volume atual.

---

### 3. Falta de `db.rollback()` no `get_db()` — ATENÇÃO

**Código atual** (`app/database.py`):
```python
def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
```

**Risco:** Se um endpoint lançar exceção após `db.add()` mas antes de `db.commit()`, a sessão fecha sem rollback explícito. O SQLAlchemy/PostgreSQL faz rollback implícito ao fechar, mas em modo autoflush pode ter flushado parcialmente. O padrão recomendado é:
```python
def get_db():
    db = SessionLocal()
    try:
        yield db
    except Exception:
        db.rollback()
        raise
    finally:
        db.close()
```

**Impacto real:** Baixo no estado atual (autocommit=False, autoflush=True). Mas é uma armadilha se o código futuro usar `autocommit=True` em alguma operação.

---

### 4. Queries sem LIMIT em tabelas que crescem — ATENÇÃO

**Ocorrências de `.all()` sem paginação em tabelas grandes:**

| Arquivo | Linha | Query | Risco |
|---------|-------|-------|-------|
| `billing.py` | 1978 | `db.query(BillingClientSummary).filter(cycle_id).all()` | Até 2.547 rows/ciclo — aceitável hoje |
| `billing.py` | 2628 | `.order_by(BillingClientSummary.id_smart).all()` | Idem |
| `billing.py` | 1277 | `BillingAdjustment...all()` | Cresce com o tempo; sem LIMIT |
| `billing.py` | 1791 | `.all()` em context não paginado | Verificar uso real |
| `cobranca_envios` | cobranca.py | `LIMIT 500` em emails inválidos | OK — tem LIMIT |

**Mais crítico:** `BillingAdjustment...all()` (linha 1277) é chamada no endpoint de listagem de ajustes. Com o tempo, um ciclo pode acumular centenas de ajustes. Recomendar paginação.

---

### 5. PDF de Boleto Itaú Armazenado no Banco — ATENÇÃO

**Modelo:** `CobrancaBoletoItau.pdf = Column(LargeBinary, nullable=False)`

Cada PDF de boleto fica em `cobranca_boletos_itau`. PDFs de boleto Itaú costumam ter 50–200 KB. Com 3.000 boletos/mês, isso é ~150–600 MB/mês adicionados ao banco.

**Risco:** O banco cresce significativamente com o tempo; backups ficam maiores; queries em outras tabelas ficam mais lentas à medida que o tablespace cresce. Além disso, qualquer SELECT `*` nessa tabela retorna os binários.

**Proposta (sem urgência imediata, planejamento futuro):** Mover para DigitalOcean Spaces (S3-compatible) e guardar apenas a URL no banco. Hoje a tabela ainda é pequena.

---

### 6. `SELECT *` em CTEs — NIT

**Ocorrência:** `analyst.py:1240` e `analyst.py:2020`:
```sql
combined AS (SELECT * FROM asaas_venc UNION ALL SELECT * FROM itau_venc)
```
Dentro de CTEs com colunas bem definidas nas subqueries, o `SELECT *` é aceitável e não gera risco de performance. Apenas semântico: se as subqueries mudarem de estrutura, o `*` pode retornar colunas inesperadas.

---

### 7. Índices — Estado Atual (BOM)

Os índices principais estão bem definidos:

**`billing_lines` (tabela crítica, ~692k rows):**
- `ix_bl_cycle_smart(cycle_id, id_smart)` — chave de busca principal ✅
- `ix_bl_cycle_status(cycle_id, status)` — para breakdown por status ✅

**`billing_client_summaries`:**
- `ix_summary_cycle(cycle_id)` ✅

**`itau_boletos`:**
- `cpf_cnpj`, `data_vencimento`, `status`, `upload_ref` ✅
- `nosso_numero` unique ✅

**`asaas_payments_sync`:**
- `asaas_id` unique, `customer_id`, `due_date`, `status` ✅

**`cobranca_envios`:**
- `etapa`, `status`, `id_smart` (separados) ✅
- **GAP:** Sem índice composto `(etapa, status)` nem `(id_smart, status)`. O `gerar_fila` e o loop de envio provavelmente fazem queries com ambas as colunas.

**Proposta de índice adicional:**
```sql
CREATE INDEX IF NOT EXISTS ix_cenv_etapa_status ON cobranca_envios (etapa, status);
CREATE INDEX IF NOT EXISTS ix_cenv_smart_status ON cobranca_envios (id_smart, status);
```

---

### 8. Advisory Locks — BOM

O sistema usa `pg_try_advisory_lock` corretamente nos processos concorrentes:
- Sync do Asaas (`asaas_sync.py`) ✅
- Loop da régua de cobrança (`cobranca.py`) ✅
- Freeze do comissionamento (`analyst_commission_freeze.py`) ✅
- Retenção do comissionamento (`comissionamento_retention.py`) ✅

Padrão correto: `try_advisory_lock` (não bloqueia), com `advisory_unlock` no finally.

---

### 9. Soft Delete — PARCIAL

`User.is_active` e `OrgMember.is_active` existem, mas:
- Não há middleware/global filter que exclua automaticamente inativos das queries
- Código precisa filtrar manualmente `.filter(User.is_active == True)`
- Se um desenvolvedor esquecer o filtro, usuários desativados aparecem nas listagens

**Sem urgência** — uso interno, mas documentar a convenção.

---

### 10. `Base.metadata.create_all` — Detalhe Operacional

**Risco adicional:** O `create_all` em cada boot pode causar problema se o banco de produção tiver tipos Enum que divergem do código. O `main.py:31` já trata um caso específico (`create_all` para enums de contestação), o que mostra que esse risco é real e já ocorreu.

---

### 11. Dados Sensíveis em Texto Puro — INFORMATIVO

CPF/CNPJ, e-mails e telefones são armazenados como texto puro. Para o contexto atual (sistema interno B2B, sem dados de PF além dos sócios), isso é aceitável. Se o sistema vier a armazenar dados de CPF de pessoas físicas de forma mais ampla, criptografia em repouso deveria ser considerada.

`hashed_password` em `User` está correto — a senha nunca é armazenada em texto puro.

---

### 12. Backup — Não Visível no Código

Não há script de backup visível no repositório. A estratégia de backup (se existe) está no DigitalOcean (Managed Database Backup ou snapshot do Droplet). Recomendação: documentar o processo de restore e testar periodicamente.

---

## Resumo de Prioridades

| # | Achado | Severidade | Esforço |
|---|--------|-----------|---------|
| 1 | Sem Alembic — colunas novas não chegam ao banco automaticamente | 🔴 Alta | Médio |
| 2 | PDF de boleto no banco — crescimento ilimitado | 🟡 Média | Alto |
| 3 | `BillingAdjustment.all()` sem LIMIT | 🟡 Média | Baixo |
| 4 | Índices compostos em `cobranca_envios` | 🟡 Média | Baixo |
| 5 | `get_db()` sem rollback explícito | 🟡 Média | Mínimo |
| 6 | Pool sem timeout configurado | 🟢 Baixa | Mínimo |
| 7 | Soft delete sem filtro global | 🟢 Baixa | Baixo |
| 8 | Backup não documentado no repo | 🟢 Informativo | Baixo |

---

*Auditoria realizada em modo somente-leitura. Nenhum arquivo foi modificado.*
