# Auditoria — Guardião + Controle de Estoque
**Data:** 2026-12-31
**Auditor:** Sistema automatizado (Claude Code)
**Status:** Concluída
**Escopo:** Read-only. Nenhum arquivo do sistema foi alterado.

---

## Resumo executivo

O Guardião e o Controle de Estoque compartilham o mesmo padrão de integração: Next.js full-stack com basePath, login unificado via JWT do sistema principal (FastAPI), e containers Docker isolados em `127.0.0.1`. A integração de autenticação nas rotas de API está correta nos dois sistemas — `requireMainAuth()` está presente em todas as rotas de dados auditadas e valida o token no servidor via `jwtVerify` (biblioteca `jose`), sem depender do localStorage do browser.

O achado mais sério é a presença de um **sistema de autenticação legado funcional no Guardião** (`/api/auth/login`, `/api/auth/me`, `jwt.ts`), que permite login independente do sistema principal e usa uma chave secreta com valor padrão hardcoded e público no código-fonte. Embora esse sistema legado atualmente não dê acesso às rotas de dados (que exigem o JWT do sistema principal), ele mantém uma superfície de ataque desnecessária e representa um risco que deve ser eliminado quando o banco do Guardião estiver configurado.

A ausência das variáveis `GUARDIAO_DATABASE_URL` e `ESTOQUE_DATABASE_URL` não causa falha silenciosa — os containers sobem, login funciona, e as telas de dados retornam 500 com mensagem legível. O único ponto de atenção é que a mensagem de erro do banco é exposta diretamente ao cliente em várias rotas, o que pode revelar detalhes internos da infraestrutura. As planilhas do Google Sheets usadas pelo Estoque para Saída e Cancelamento são configuradas como públicas ("qualquer pessoa com o link"), o que é uma decisão de design documentada, mas representa exposição de dados operacionais sem autenticação.

---

## Seção 1: Guardião

### Achados

#### Crítico

**[G-01] Sistema de autenticação legado ativo e com chave padrão hardcoded**

Arquivo: `guardiao/src/lib/jwt.ts`, linha 4

O arquivo `jwt.ts` define uma chave secreta com fallback público:
```
process.env.JWT_SECRET ?? "guardiao-secret-key-change-in-production"
```
Se `JWT_SECRET` não estiver definida no ambiente (não está no docker-compose), qualquer pessoa que conheça esse valor padrão — que está visível no código commitado — pode forjar tokens JWT válidos para o sistema legado do Guardião.

Este JWT legado é aceito por dois endpoints ainda ativos:

- `guardiao/src/app/api/auth/login/route.ts` — recebe `{email, password}` e autentica contra a tabela `users` do banco próprio do Guardião, retornando um token legado. Esta rota usa `signToken` de `jwt.ts`, não `requireMainAuth`.
- `guardiao/src/app/api/auth/me/route.ts` — aceita o token legado (`verifyToken` de `jwt.ts`), consulta a tabela `users` do Guardião e retorna dados do usuário. Esta rota também não usa `requireMainAuth`.

Consequência prática atual: enquanto `GUARDIAO_DATABASE_URL` estiver ausente, todas as queries falham com 500, neutralizando o risco em produção. Quando o banco for configurado (previsão com o Thalles), esses endpoints se tornam plenamente funcionais e permitem:
1. Login independente do sistema principal para qualquer usuário na tabela `users` do Guardião.
2. Obtenção de dados de usuários do Guardião (email, role, last_login) sem passar pelo controle de acesso do sistema principal.

As rotas de dados (dashboard, alertas, snapshots, clientes, etc.) NÃO são afetadas — todas usam `requireMainAuth` e rejeitam o token legado. O risco é de acesso à identidade (tabela `users` do Guardião), não aos dados de consumo.

Recomendação: remover `api/auth/login/route.ts`, `api/auth/me/route.ts` e `jwt.ts`. Ou, no mínimo, configurar `JWT_SECRET` com um valor aleatório forte no docker-compose e redirecionar `api/auth/me` para usar `requireMainAuth`.

---

#### Importante

**[G-02] Mensagens de erro do banco expostas ao cliente**

Arquivos: `guardiao/src/app/api/dashboard/route.ts` (linha 92), e demais rotas em `guardiao/src/app/api/**`

Padrão recorrente em quase todas as rotas de API do Guardião:
```ts
catch (err: any) {
  return NextResponse.json({ detail: err.message }, { status: 500 })
}
```
No `dashboard/route.ts`, o campo é `db_error: err.message`. Mensagens de erro do Postgres (porsager/postgres) podem revelar nomes de tabelas, nomes de colunas, tipos de dados e detalhes da query. Quando `GUARDIAO_DATABASE_URL` está ausente, a mensagem que chega ao browser é algo como "connection refused" ou "invalid URL", o que revela ao cliente que o banco não está configurado.

Recomendação: logar `err.message` no servidor (`console.error`) e retornar apenas uma mensagem genérica ao cliente ("Erro interno do servidor"). O campo `db_error` no dashboard pode ser removido.

---

**[G-03] Página vestigial `/dashboard/users` com endpoints CRUD de usuários**

Arquivo: `guardiao/src/app/dashboard/users/page.tsx`, `guardiao/src/app/api/users/route.ts`

A página `/guardiao/dashboard/users` permite criar, editar e deletar usuários na tabela `users` do banco próprio do Guardião. Os endpoints de API (`GET`, `POST`, `PATCH`, `DELETE /api/users`) exigem autenticação como admin do sistema principal — esse controle está correto.

O problema é que esses usuários do Guardião podem então usar o endpoint legado `/api/auth/login` (achado G-01) para obter um JWT independente. A página também cria usuários com senhas próprias que persistem no banco, paralelas ao controle de acesso do sistema principal.

A documentação (`docs/tecnica/04_guardiao.md`, linha 94) já reconhece isso como pendência: "Mantida funcionando mas vestigial. Decidir se remove, esconde ou repropõe."

Recomendação: desativar a rota `/api/users` (retornar 410 Gone ou 501 Not Implemented) e ocultar o item de menu. Se a gestão de roles do Guardião for necessária no futuro, implementar via sistema principal.

---

**[G-04] `GUARDIAO_DATABASE_URL` ausente — impacto e comportamento atual**

Arquivo: `guardiao/src/lib/db.ts`, linhas 15-19

Quando a variável não está definida, o módulo loga um aviso (`console.error`) mas não lança exceção — o container sobe normalmente. A primeira query real falha com erro de conexão do `postgres`, capturado pelos handlers de cada rota (que expõem o erro ao cliente, ver G-02).

Comportamento observado por rota:
- Login unificado: funciona normalmente (não usa o banco do Guardião)
- Dashboard e todas as telas de dados: retornam HTTP 500 com `{db_error: "..."}` ou `{detail: "..."}`
- Nenhuma tela de dados funciona, mas o sistema não "cai" — simplesmente retorna erro em cada chamada

Este comportamento é aceitável (fail-open na inicialização, fail-closed nas queries), mas sem mensagem amigável ao usuário explicando que o sistema está em configuração.

---

**[G-05] Duplo sistema de secrets — risco se valores divergirem**

Arquivo: `docker-compose.yml`, linhas 97 e 41

O `GESTORA_JWT_SECRET` do container Guardião é referenciado como `${SECRET_KEY}` — correto, nunca duplicado manualmente. Contudo, o `jwt.ts` legado usa `${JWT_SECRET}` (variável diferente, não presente no docker-compose), o que significa que qualquer chave nesse path usa o valor padrão hardcoded "guardiao-secret-key-change-in-production" indefinidamente, a menos que `JWT_SECRET` seja explicitamente adicionado ao docker-compose ou .env.

---

### Positivos do Guardião

- `requireMainAuth()` está presente e verificado em todas as ~26 rotas de dados auditadas (`dashboard`, `alerts`, `snapshots`, `clients`, `audit-log`, `validation-rules`, `skipped-lines`, `sms-logs`, `email-logs`, `analytics`, `import/sync`).
- As 3 rotas admin (`/api/admin/clear-db`, `/api/admin/setup-db`, `/api/admin/seed-admin`) exigem adicionalmente papel mapeado como "admin" — a rota `clear-db` é destrutiva e está corretamente protegida.
- `seed-admin` cria usuário com senha fraca (`admin123`), mas exige autenticação prévia como admin do sistema principal para ser chamada. Risco residual baixo.
- Containers corretamente expostos apenas em `127.0.0.1` (linha 109 do docker-compose).
- `GESTORA_JWT_SECRET` referencia `${SECRET_KEY}` via docker-compose — nunca duplicado à mão.
- Página de login (`guardiao/src/app/login/page.tsx`) redireciona para `/` imediatamente, sem formulário.

---

## Seção 2: Controle de Estoque

### Achados

#### Importante

**[E-01] Dados de Saída e Cancelamento em Google Sheets com acesso público**

Arquivo: `estoque/src/lib/googleSheets.ts`, linhas 7-10 e 36-44

O código documenta explicitamente que as planilhas de Saída e Cancelamento são configuradas como "qualquer pessoa com o link pode ver":

```ts
// As planilhas de backlog de cancelamento e controle de saída são públicas
// ("qualquer pessoa com o link"), então basta os endpoints de exportação em
// CSV do Google Sheets — sem credenciais.
```

As URLs de exportação (`docs.google.com/spreadsheets/d/{ID}/export?format=csv`) não exigem autenticação. Qualquer pessoa que obtenha o `SHEET_ID` pode baixar os dados completos de saídas e cancelamentos diretamente do Google, sem passar pelo sistema.

Os IDs de planilha não são segredos em si (a URL não é um mecanismo de segurança), mas o dado em si (movimentação de SIM cards, cancelamentos, multas contratuais) é operacional sensível.

Recomendação: avaliar com o Thalles se as planilhas devem ser migradas para acesso privado (via conta de serviço Google — o código já prevê isso na linha 11: "se algum dia precisarem ficar privadas de novo, troque por uma conta de serviço do Google"). Enquanto permanecerem públicas, registrar e rever periodicamente quem tem o link.

---

**[E-02] `ESTOQUE_DATABASE_URL` ausente — impacto nas operações de upload e estado**

Arquivo: `estoque/src/lib/db.ts`, linhas 13-17

Mesmo padrão do Guardião (G-04). Quando ausente:
- Upload de planilhas (`/api/upload`): falha ao tentar persistir o estado no banco (`setState`), retorna 500 ao cliente
- Nova compra (`/api/nova-compra`): falha com 500
- Leitura de estado (`getState`): retorna `ESTADO_VAZIO` se a query falhar, podendo aparecer para o usuário como "nenhum dado importado" em vez de erro explícito

Verificar: a função `getState()` em `store.ts` não tem try/catch — se a query falhar (banco ausente), lança exceção não capturada que pode resultar em 500 sem mensagem clara.

---

**[E-03] SHEET_IDs ausentes — comportamento ao usar telas de Saída e Cancelamento**

Arquivo: `estoque/src/lib/googleSheets.ts`, linhas 59-66 e 68-81

Quando `cancelamentoSheetId` e `saidaSheetId` não estão configurados (via banco ou variável de ambiente), as funções `fetchCancelamentoSnapshot` e `fetchSaidaSnapshot` lançam Error com mensagens claras:
- "Planilha do Cancelamento não configurada. Configure em Configurações."
- "Planilha da Saída não configurada. Configure em Configurações."

Essas exceções são capturadas pelo wrapper `safe()` e retornam `{ok: false, erro: "..."}` ao cliente. O comportamento é correto e user-friendly.

No entanto, sem `ESTOQUE_DATABASE_URL`, a função `resolverSheetId` chama `getConfiguracaoSheets()` que faz uma query ao banco — se o banco não estiver configurado, essa query falha antes mesmo de verificar as variáveis de ambiente como fallback. Ou seja, com banco ausente E sem variáveis de ambiente, a mensagem de erro será do banco, não "não configurada". Combinação de E-02 + E-03.

---

**[E-04] Validação de role no frontend é client-only para páginas**

Arquivo: `estoque/src/components/AuthGate.tsx`, `estoque/src/hooks/useMainUser.ts`

O `AuthGate` verifica autenticação no browser (localStorage) e redireciona para `/` se não autenticado. Não há verificação server-side no nível de página. As rotas de API têm verificação server-side correta via `requireMainAuth`.

Consequência: um usuário autenticado pelo sistema principal mas sem `can_view_estoque` pode navegar para URLs do Estoque diretamente — as páginas renderizam (componentes client), tentam chamar as APIs, recebem 401 (porque `requireMainAuth` verificará o role), e eventualmente o `AuthGate` redireciona. Não há fuga de dados, mas há um breve flash de UI.

O `permission-gate.tsx` em `estoque/src/components/` pode ser o mecanismo para proteger páginas individualmente, mas não foi auditado em detalhe nesta leitura.

---

#### Ponto de atenção operacional

**[E-05] Estoque usa `store.ts` com Postgres, não mais `state.json`, mas volume `estoque_data` ainda montado**

Arquivo: `docker-compose.yml`, linhas 143-145

O volume `estoque_data` (antigo `data/state.json`) ainda está montado no container, mas o código (`store.ts`) não lê mais desse arquivo — usa o banco Postgres. O volume está mantido como segurança/rollback conforme documentado no docker-compose. Não representa risco, mas pode ser removido após validação.

---

### Positivos do Controle de Estoque

- `requireMainAuth()` verificado em todas as rotas de API auditadas: `upload`, `saida/*`, `cancelamento/*`, `config/sheets`, `export`, `nova-compra`.
- O `requireMainAuth` do Estoque tem verificação adicional de role (`ROLES_PERMITIDOS`), mais restritivo que o do Guardião — só `admin`, `gestor` e `logistica` têm acesso.
- A role `logistica` foi adicionada corretamente ao `ROLES_PERMITIDOS` em 26/08/2026 após diagnóstico de acesso negado.
- Error handling para SHEET_IDs ausentes retorna mensagem clara e acionável ao usuário ("Configure em Configurações").
- Configuração de SHEET_IDs pode ser feita sem redeploy via tela de Configurações (armazenado no banco).
- O Estoque NÃO tem sistema de autenticação legado — o único auth é o `requireMainAuth` do sistema principal.
- Containers corretamente expostos apenas em `127.0.0.1`.

---

## Seção 3: docker-compose — avaliação geral

### Isolamento de containers

Todos os serviços usam `127.0.0.1:<porta>:<porta>` — nenhuma porta está exposta à internet diretamente. O Postgres em particular foi corrigido para `127.0.0.1:5432:5432` (comentário na linha 16-18 explica o risco Docker+ufw). O acesso externo ao banco é via túnel SSH.

### SECRET_KEY padrão

O docker-compose define:
```yaml
SECRET_KEY: ${SECRET_KEY:-TROQUE-EM-PRODUCAO-USE-OPENSSL-RAND-HEX-32}
```

Este valor padrão é literal e público no código-fonte. Se o `.env` do servidor de produção não definir `SECRET_KEY`, o sistema operará com uma chave conhecida — qualquer pessoa pode forjar JWTs válidos do sistema principal. Este risco vale para backend, guardião e estoque simultaneamente (todos referenciam `${SECRET_KEY}`).

Verificação recomendada: `ssh servidor "grep SECRET_KEY /caminho/.env"` — confirmar que o valor não é o padrão.

---

## Pontos positivos (consolidado)

1. Arquitetura de autenticação server-side correta nos dois sistemas: `requireMainAuth` lê o `Authorization` header no servidor, não depende do browser.
2. Nenhuma rota de dados foi encontrada sem proteção de autenticação.
3. Containers totalmente isolados em `127.0.0.1` — sem exposição de porta pública.
4. `GESTORA_JWT_SECRET` referenciado via `${SECRET_KEY}` no docker-compose, nunca duplicado.
5. Fail-safe no banco: container sobe normalmente sem o DATABASE_URL — queries falham individualmente, sem derrubar o processo.
6. Rotas admin destrutivas (`clear-db`, `setup-db`) corretamente protegidas por verificação de papel.
7. Estoque tem controle de acesso por role além da autenticação, mais restritivo que o Guardião.
8. SHEET_IDs do Estoque configuráveis sem redeploy via tela de Configurações.

---

## Pendências conhecidas (pré-existentes, não são novos achados desta auditoria)

- `GUARDIAO_DATABASE_URL` pendente (Thalles): sem isso nenhuma tela de dados do Guardião funciona.
- `ESTOQUE_DATABASE_URL` pendente: upload e nova compra não persistem sem banco.
- SHEET_IDs de Saída e Cancelamento do Estoque: configurar via tela após banco disponível.
- Decisão arquitetural sobre `/dashboard/users` do Guardião: remover, manter vestigial ou reaproveitá-la para outra finalidade.

---

## Prioridade de ação

| ID | Ação | Prioridade |
|---|---|---|
| G-01 | Remover `api/auth/login`, `api/auth/me` e `jwt.ts` do Guardião (ou neutralizar) | Alta — antes de configurar o banco |
| G-02 + E-02 | Sanitizar mensagens de erro do banco antes de retornar ao cliente | Média |
| G-03 | Desativar endpoint `/api/users` ou remover a página `/dashboard/users` | Média |
| E-01 | Avaliar migração das planilhas públicas para acesso privado via conta de serviço | Baixa (decisão de negócio) |
| docker | Verificar que `SECRET_KEY` está definida com valor aleatório em produção | Alta (verificação pontual) |
