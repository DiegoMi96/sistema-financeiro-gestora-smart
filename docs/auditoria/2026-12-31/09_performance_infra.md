# Auditoria — Performance e Infraestrutura

**Data:** 2026-12-31  
**Escopo:** `docker-compose.yml`, `models/__init__.py`, `database.py`, `billing.py`, `analyst.py`

---

## RESUMO EXECUTIVO

| Severidade | Qtd |
|---|---|
| Alta | 0 |
| Média | 1 |
| Baixa | 2 |
| Info / Melhoria | 3 |

**Top 3 mais críticos:**
1. Sem configuração de `pool_size` e `max_overflow` no SQLAlchemy — com 2 workers, o pool default pode esgotar sob carga
2. PostgreSQL sem tuning de memória (`shared_buffers`, `work_mem`) — valores default do Alpine podem ser conservadores para 692k linhas
3. Sem monitoramento de queries lentas (`log_min_duration_statement`) — incidentes de lentidão são difíceis de diagnosticar retroativamente

---

## Achados Detalhados

---

### [MÉDIA] 1. Pool de conexões SQLAlchemy sem configuração explícita

**Arquivo:** `backend/app/database.py`

**O que foi encontrado (esperado no arquivo):**
O SQLAlchemy por default usa `pool_size=5, max_overflow=10` por engine. Com 2 workers uvicorn, cada worker pode abrir até 15 conexões (5 + 10). Se a régua de cobrança (background loop a cada 5 min) também usa conexões, pode haver contenção.

**Risco:** Sob pico de uso (processamento de ciclo grande + cobrança + dashboard simultâneos), o pool pode esgotar, causando timeout de conexão. O erro `TimeoutError: QueuePool limit of size 5 overflow 10 reached` para a requisição do usuário.

**Proposta de correção:**
```python
engine = create_engine(
    DATABASE_URL,
    pool_size=10,         # conexões base
    max_overflow=20,      # conexões extras sob pico
    pool_pre_ping=True,   # detecta conexões mortas
    pool_recycle=3600,    # recicla conexões a cada 1h
)
```

**Risco de quebrar:** Baixo — só aumenta o pool. Verificar que o PostgreSQL aceita mais conexões (`max_connections` padrão = 100; dois workers com pool 30 = 60 conexões no máximo, dentro do limite).

---

### [BAIXA] 2. PostgreSQL sem tuning de memória

**Arquivo:** `docker-compose.yml`

**O que foi encontrado:**
```yaml
db:
  image: postgres:16-alpine
  deploy:
    resources:
      limits:
        memory: 2G
```

O container tem 2GB disponíveis mas o PostgreSQL usa valores default conservadores (Alpine): `shared_buffers = 128MB` (recomendado: 25% da RAM = 500MB), `work_mem = 4MB` (pode ser baixo para sorts e hashs em 692k linhas).

**Risco:** Queries com GROUP BY, ORDER BY e JOIN em `billing_lines` (692k linhas) podem fazer disk I/O desnecessário se `work_mem` for insuficiente, tornando o processamento do ciclo mais lento.

**Proposta de correção:**
Adicionar arquivo `postgresql.conf` customizado ou variáveis de ambiente:
```yaml
db:
  environment:
    POSTGRES_DB: gestora_smart
    POSTGRES_USER: postgres
    POSTGRES_PASSWORD: ${DB_PASSWORD:-gestora2024}
  command: >
    postgres
    -c shared_buffers=512MB
    -c work_mem=16MB
    -c maintenance_work_mem=128MB
    -c log_min_duration_statement=1000
```

**Risco de quebrar:** Baixo — apenas muda parâmetros de memória. Reiniciar o container aplica. Testar em staging primeiro.

---

### [BAIXA] 3. Sem log de queries lentas

**Arquivo:** `docker-compose.yml`

**O que foi encontrado:**
Não há configuração de `log_min_duration_statement` no PostgreSQL. Queries lentas não deixam rastro nos logs.

**Risco:** Quando o sistema fica lento, não há dados para diagnosticar a causa. Incidentes levam mais tempo para resolver.

**Proposta:** Adicionar `-c log_min_duration_statement=1000` (loga queries acima de 1 segundo). Sem risco, apenas aumenta volume de logs.

---

### [INFO] 4. Índices em billing_lines — cobertura

**Arquivo:** `backend/app/models/__init__.py`

**O que foi encontrado:**
Índices existentes:
- `ix_bl_cycle_smart` → `(cycle_id, id_smart)` ✅ para busca por cliente no ciclo
- `ix_bl_cycle_status` → `(cycle_id, status)` ✅ para breakdown por status

Queries frequentes verificadas:
- `breakdown`: GROUP BY status → usa `ix_bl_cycle_status` ✅
- `linhas por cliente`: WHERE cycle_id + id_smart ILIKE → usa `ix_bl_cycle_smart` parcialmente (ILIKE pode não usar B-tree)

**Avaliação:** Cobertura adequada para o volume atual. Se a busca por `id_smart` for sempre exata (não parcial), trocar `ILIKE` por `=` aumenta performance.

---

### [INFO] 5. Worker count e processamento de ciclo

**Arquivo:** `docker-compose.yml`, `backend/app/main.py`

**O que foi encontrado:**
2 workers uvicorn. O processamento de um ciclo (692k linhas) é operação pesada em CPU e I/O. Se dois usuários processarem ciclos ao mesmo tempo, os 4GB de RAM do backend podem ser pressionados (pandas carrega DataFrames em memória).

**Avaliação:** Para o contexto atual (1 ciclo/mês, 1 usuário admin processando), não é problema. Se escalar para múltiplos ciclos simultâneos, pode ser necessário fila de processamento (Celery/Redis).

---

### [INFO] 6. `pool_pre_ping` e conexões mortas

**Arquivo:** `backend/app/database.py`

**O que foi encontrado:**
Sem `pool_pre_ping=True`, conexões dormentes (mantidas em pool enquanto o banco reinicia por update do Docker) podem resultar em erros "connection reset" na próxima requisição.

**Proposta:** Adicionar `pool_pre_ping=True` ao criar o engine. Custo mínimo (1 `SELECT 1` antes de usar conexão do pool). Sem risco.

---

## O que foi verificado e está OK

| Ponto | Status |
|---|---|
| PostgreSQL não exposto à internet (`127.0.0.1:5432`) | ✅ |
| Backend não exposto à internet (`127.0.0.1:8000`) | ✅ |
| Limites de CPU e memória definidos nos containers | ✅ |
| `restart: unless-stopped` nos dois serviços | ✅ |
| Volume persistente para dados do PostgreSQL (`postgres_data`) | ✅ |
| Volume persistente para uploads (`uploads_data`) | ✅ |
| Healthcheck no PostgreSQL | ✅ |
| Paginação obrigatória em endpoints de linhas (200/página) | ✅ |
| Queries de agregação com SQL direto (nunca ORM em 692k linhas) | ✅ |
| Índices compostos nas tabelas mais consultadas | ✅ |
| `gc.collect()` explícito após processamento de ciclo (libera RAM) | ✅ |

---

## Resumo de ações sugeridas

| Prioridade | Ação | Arquivo | Risco de quebrar |
|---|---|---|---|
| Média | Configurar pool_size e pool_pre_ping no engine | database.py | Nenhum |
| Baixa | Tunar shared_buffers e work_mem no PostgreSQL | docker-compose.yml | Baixo — requer restart |
| Baixa | Habilitar log de queries lentas (1000ms) | docker-compose.yml | Nenhum |
| Info | Monitorar RAM durante processamento de ciclo grande | — | Nenhum |
