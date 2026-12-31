# Troubleshooting — Infraestrutura

> Para cada problema: identifique o sintoma, verifique a causa, aplique a solução.
> Em caso de dúvida, sempre comece pelos logs: `docker compose logs backend --tail=50`

---

## SISTEMA FORA DO AR

### Problema: 502 Bad Gateway

**Sintoma / Como reconhecer**
O nginx responde mas retorna 502. O frontend não carrega dados. O browser mostra "502 Bad Gateway".

**Causa mais provável**
O container do backend caiu ou está reiniciando.

**Como verificar**
```bash
docker compose ps
```
Verifique se o serviço `backend` aparece como `Up` ou `Exited`.

**Solução**
```bash
cd /opt/gestora-smart
docker compose up -d backend
# Aguarde ~10s e verifique os logs:
docker compose logs backend --tail=30
```

---

### Problema: Conexão recusada (ERR_CONNECTION_REFUSED)

**Sintoma / Como reconhecer**
O browser nem chega a receber resposta. Nenhuma página carrega.

**Causa mais provável**
O container do nginx caiu.

**Como verificar**
```bash
docker compose ps
```

**Solução**
```bash
cd /opt/gestora-smart
docker compose up -d nginx
# Se nginx e backend estiverem fora:
docker compose up -d
```

---

### Problema: Página carrega mas API retorna erro 500

**Sintoma / Como reconhecer**
A tela abre mas os dados não carregam. O console do browser mostra erros 500. O usuário vê uma mensagem de erro.

**Causa mais provável**
Erro interno no backend — exceção não tratada, banco de dados inacessível ou variável de ambiente faltando.

**Como verificar**
```bash
docker compose logs backend --tail=50
```
Procure por `ERROR`, `Exception` ou `Traceback`.

**Solução**
1. Leia o traceback nos logs para identificar o arquivo e a linha
2. Se for erro de banco: veja a seção BANCO DE DADOS abaixo
3. Se for variável de ambiente: veja a seção VARIÁVEIS abaixo
4. Se não conseguir identificar, reinicie o backend:
   ```bash
   docker compose restart backend
   ```

---

### Problema: Sistema lento / timeout nas requisições

**Sintoma / Como reconhecer**
Páginas demoram mais de 10s para carregar. Algumas requisições retornam 504 (Gateway Timeout).

**Causa mais provável**
Alta carga, query pesada no banco, container com pouca memória ou disco cheio.

**Como verificar**
```bash
# Uso de memória/CPU dos containers
docker stats --no-stream

# Espaço em disco
df -h

# Logs do backend para queries lentas
docker compose logs backend --tail=100 | grep -i "slow\|timeout\|long"
```

**Solução**
1. Se CPU/RAM altos: `docker compose restart backend`
2. Se disco acima de 90%: limpar logs antigos (`docker system prune`)
3. Se query específica: identifique pelo log e adicione índice ou otimize

---

## DEPLOY

### Problema: Git push não atualiza o sistema

**Sintoma / Como reconhecer**
O código está atualizado no GitHub mas o sistema ainda roda a versão antiga.

**Causa mais provável**
O deploy não é automático — exige pull e rebuild manual na máquina do servidor.

**Como verificar**
```bash
cd /opt/gestora-smart
git log --oneline -3
```
Compare com os commits do GitHub.

**Solução — Deploy completo**
```bash
cd /opt/gestora-smart
git pull
docker compose build backend
docker compose up -d backend
```

---

### Problema: Novo endpoint não aparece após deploy

**Sintoma / Como reconhecer**
O código foi atualizado e o deploy foi feito, mas o endpoint retorna 404.

**Causa mais provável**
O container foi reiniciado sem rebuild — a imagem Docker ainda é a antiga.

**Solução**
Sempre fazer build antes de subir:
```bash
docker compose build backend
docker compose up -d backend
```
Para forçar rebuild completo (sem cache):
```bash
docker compose build --no-cache backend
docker compose up -d backend
```

---

### Problema: Variável de ambiente não está sendo lida

**Sintoma / Como reconhecer**
O sistema usa um valor padrão em vez do configurado. Chave de API rejeitada.

**Causa mais provável**
O arquivo `.env` não existe, está incompleto ou o container foi iniciado antes de o arquivo ser atualizado.

**Como verificar**
```bash
# Ver variáveis carregadas no container
docker compose exec backend env | grep -i asaas
docker compose exec backend env | grep -i database

# Ver o arquivo .env
cat /opt/gestora-smart/.env
```

**Solução**
1. Edite o `.env` com o valor correto
2. Reinicie o backend para recarregar:
   ```bash
   docker compose up -d backend
   ```

---

## BANCO DE DADOS

### Problema: Erro "tabela não existe" após deploy

**Sintoma / Como reconhecer**
Log do backend mostra `relation "nome_da_tabela" does not exist`. Funcionalidade nova não funciona.

**Causa mais provável**
A migração Alembic não foi executada após o deploy.

**Solução**
```bash
cd /opt/gestora-smart
docker compose exec backend alembic upgrade head
```

> **Atenção:** nunca rodar `alembic downgrade` em produção sem confirmar com Diego.

---

### Problema: Banco lento / queries demorando

**Sintoma / Como reconhecer**
Logs mostram queries levando vários segundos. Endpoints de faturamento/dashboard retornam lento.

**Como verificar**
```bash
# Ver queries lentas no PostgreSQL (últimas queries >1s)
docker compose exec db psql -U gestora -d gestora_smart -c \
  "SELECT pid, now() - pg_stat_activity.query_start AS duration, query
   FROM pg_stat_activity
   WHERE (now() - pg_stat_activity.query_start) > interval '1 second'
   AND state = 'active';"
```

**Solução**
1. Identifique a query lenta
2. Verifique se falta índice (use `EXPLAIN ANALYZE` na query)
3. Se for consulta de `billing_lines`: **nunca usar ORM** — sempre `db.execute(text("SELECT ... GROUP BY ..."))` direto

---

### Problema: Conexão com banco recusada

**Sintoma / Como reconhecer**
Log do backend: `could not connect to server` ou `remaining connection slots are reserved`.

**Causa mais provável**
Pool de conexões esgotado ou o container do banco caiu.

**Como verificar**
```bash
docker compose ps
docker compose logs db --tail=30
```

**Solução**
```bash
# Reiniciar o banco (cuidado: interrompe operações em andamento)
docker compose restart db

# Depois reiniciar o backend para reconectar
docker compose restart backend
```

---

## SSL / CERTIFICADO

### Problema: Aviso de site não seguro (certificado expirado)

**Sintoma / Como reconhecer**
Browser mostra "Sua conexão não é particular" ou cadeado vermelho. Certificado vencido.

**Próximo vencimento:** 05/03/2027

**Causa mais provável**
Certificado Let's Encrypt expirou. Precisa de renovação.

**Solução**
```bash
# Na máquina do servidor (DigitalOcean):
certbot renew
```

> ⚠️ **ATENÇÃO CRÍTICA:** NÃO incluir domínios da Hostinger no certificado.
> Em 05/12/2026 o certificado expirou porque incluía domínios da Hostinger que não apontavam para este servidor. Inclua APENAS os domínios do sistema (`smt.gestorasmart.com.br` e similares). Domínios do Clube Smart ficam na Hostinger.

---

### Problema: Certificado renovado mas site ainda mostra erro

**Sintoma / Como reconhecer**
O `certbot renew` foi executado com sucesso mas o browser ainda mostra certificado inválido.

**Causa mais provável**
O nginx não recarregou o novo certificado.

**Solução**
```bash
# Recarregar configuração do nginx (sem derrubar conexões)
docker compose exec nginx nginx -s reload

# Se não funcionar, reiniciar o container:
docker compose restart nginx
```

---

## GOOGLE SHEETS / CONTROLADORIA

### Problema: Sincronização do Google Sheets falhou

**Sintoma / Como reconhecer**
Dados da Controladoria desatualizados. Endpoint `/sheets/sync` retorna erro. Log mostra `401 Unauthorized` ou `403 Forbidden`.

**Causa mais provável**
A credencial do Google (service account) expirou ou foi revogada.

**Como verificar**
```bash
docker compose logs backend --tail=50 | grep -i sheets
```

**Solução**
1. Acesse o sistema → Configurações → Integrações
2. Faça upload de um novo arquivo de credenciais do Google (JSON da service account)
3. Teste a sincronização novamente: `GET /sheets/sync`

---

### Problema: Dados da Controladoria desatualizados

**Sintoma / Como reconhecer**
O dashboard da Controladoria mostra mês antigo ou KPIs errados.

**Causa mais provável**
A sincronização automática não rodou ou falhou silenciosamente.

**Solução — Forçar sincronização manual**
1. Acesse o sistema → Configurações → Controladoria → Sincronizar agora
2. Ou via API: `POST /sheets/sync`
3. Verifique os logs após a sincronização:
   ```bash
   docker compose logs backend --tail=20 | grep -i sheets
   ```
