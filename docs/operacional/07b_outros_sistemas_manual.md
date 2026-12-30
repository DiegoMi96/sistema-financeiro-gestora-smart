# Manual Operacional — Guardião e Controle de Estoque

> Para: Equipe de TI / Administradores  
> Perfil necessário: **Admin**

---

## Sistema Guardião

### O que é

O Guardião é um sistema do Thalles (Next.js + Neon) integrado ao login do Gestora Smart. Aparece como um card na tela inicial no lugar do card SMT.

### Como acessar

1. Faça login no sistema principal: `smt.gestorasmart.com.br`
2. Na tela de boas-vindas, clique no card **Guardião**
3. O sistema abre com autenticação já feita (login unificado via `mainAuth.ts`)

### Rotas protegidas

26 rotas do Guardião que antes eram abertas agora exigem autenticação via o sistema principal. Nenhuma dessas rotas é acessível sem login.

### Pendências técnicas

- **DATABASE_URL real**: a conexão com o banco Neon do Guardião precisa da variável de ambiente real configurada no servidor. Verificar com Thalles se já foi configurada.

---

## Sistema de Controle de Estoque

### O que é

O Controle de Estoque é outro sistema do Thalles (Next.js 16, sem banco próprio), integrado em **20/08/2026**. Usa **Google Sheets** como fonte de dados.

### Como acessar

1. Faça login no sistema principal
2. Na tela de boas-vindas, clique no card **Controle de Estoque**
3. O sistema carrega os dados diretamente dos Sheets configurados

### Configuração dos Sheets

O sistema lê dados de planilhas do Google Sheets. As IDs das planilhas são configuradas via variáveis de ambiente:

| Variável | Planilha |
|---|---|
| `SHEET_ID_ENTRADA` | Planilha de entradas de estoque |
| `SHEET_ID_SAIDA` | *Pendente — não configurada ainda* |
| `SHEET_ID_CANCELAMENTO` | *Pendente — não configurada ainda* |

> As planilhas de Saída e Cancelamento ainda precisam ser criadas/configuradas pelo Thalles.

### Segurança

As páginas foram reescritas de **Server Components** para **Client Components** para proteger os dados das planilhas — sem isso, os IDs dos Sheets ficariam expostos no HTML público.

O sistema usa um **volume Docker próprio** para armazenar dados locais.

---

## Integração de Login (ambos os sistemas)

Tanto o Guardião quanto o Controle de Estoque usam o login unificado:

- Autenticação via o sistema principal (Gestora Smart)
- Token JWT compartilhado
- Sem necessidade de login separado

Se um usuário não consegue entrar em um desses sistemas:
1. Verificar se o usuário tem acesso no **Gestão de Acessos** do sistema principal
2. Verificar se o serviço Docker do sistema em questão está rodando: `docker compose ps`
3. Verificar os logs: `docker compose logs guardiao` ou `docker compose logs estoque`

---

## Perguntas Frequentes

**Por que o Guardião aparece em vez do card SMT?**  
O card SMT foi substituído pelo Guardião em 2026. O SMT continua rodando na máquina Windows local via robôs — a tela do sistema principal não o gerencia diretamente.

**Os robôs do SMT ainda funcionam?**  
Os robôs rodam na máquina Windows local (não no servidor da DigitalOcean). O diagnóstico do status deles é feito diretamente na máquina Windows. Consulte o checklist de diagnóstico se os robôs pararem.

**O Estoque tem histórico de movimentações?**  
Sim, o histórico fica nas planilhas do Google Sheets. Para ver o histórico, acesse as planilhas diretamente enquanto as IDs de Saída e Cancelamento não estiverem configuradas no sistema.
