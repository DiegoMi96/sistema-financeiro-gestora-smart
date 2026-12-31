# Auditoria — Módulo de Comissionamento

**Data:** 2026-12-31  
**Escopo:** `analyst_commission.py`, `AnalystCommissionPage.jsx`, `comissionamento/` (HTML estático de dealers/diretores)

---

## RESUMO EXECUTIVO

| Severidade | Qtd |
|---|---|
| Alta | 0 |
| Média | 1 |
| Baixa | 2 |
| Info / Melhoria | 2 |

**Top 3 mais críticos:**
1. Comissão dos analistas usa recebido da **carteira toda** (não por analista) — limitação de negócio documentada, mas causa dados incorretos se houver múltiplos analistas com carteiras diferentes
2. Comissionamento de dealers/diretores em arquivos HTML estáticos sem autenticação integrada (rodam em servidor separado ou são arquivos locais?)
3. Sem rate limiting no endpoint de configuração de janelas — um admin pode salvar configurações conflitantes rápido

---

## Achados Detalhados

---

### [MÉDIA] 1. Recebido compartilhado entre todos os analistas (sem carteira por analista)

**Arquivo:** `backend/app/routers/analyst_commission.py:22`

**O que foi encontrado:**
```python
# Só o admin edita; cada analista vê apenas o próprio comissionamento.
# O recebido é da carteira toda (ainda não há carteira por analista).
```

**Risco:** Se houver dois analistas com salários diferentes e metas diferentes, ambos consultam o MESMO valor de "recebido" (total do banco). Isso significa que a comissão de um analista pode ser afetada pelo desempenho de um colega, ou vice-versa. Não é um bug técnico, é uma limitação de negócio documentada.

**Proposta:** Implementar tabela de carteira por analista (vinculação cliente-analista) quando o negócio crescer. Por enquanto, apenas 1 analista ativo na prática.

---

### [BAIXA] 2. Feriados não contam na janela de pagamento

**Arquivo:** `backend/app/routers/analyst_commission.py:14`

**O que foi encontrado:**
```
VENCIMENTO EM FIM DE SEMANA: a janela vai até 1 dia depois do primeiro dia útil.
Feriados não entram (o sistema não tem calendário de feriados).
```

**Risco:** Se um vencimento cair em uma sexta-feira antes de feriado na segunda, boletos pagos na terça (primeiro dia útil real) ficam fora da janela de "pago em dia". Isso pode prejudicar a comissão dos analistas em meses com feriados nessas datas.

**Proposta:** O CLAUDE.md documenta isso como pendência. Implementar calendário de feriados nacionais (calculados matematicamente para Carnaval, Semana Santa, Corpus Christi — já feito na régua de cobrança em `cobranca.py`) e reutilizar. Baixo risco de quebrar.

---

### [BAIXA] 3. Arquivos HTML estáticos do comissionamento de dealers sem autenticação clara

**Arquivo:** `comissionamento/dealer.html`, `diretor_adm.html`, `diretor_comercial.html`, etc.

**O que foi encontrado:**
Os arquivos HTML de comissionamento de dealers e diretores existem como arquivos estáticos separados no repositório. Não há código de autenticação visível neles.

**Risco:** Se esses arquivos forem servidos publicamente (por nginx), qualquer pessoa com a URL pode ver os dados de comissionamento dos vendedores.

**Para verificar:** Como esses arquivos são servidos? Por nginx com autenticação básica? Acesso local? Necessidade de confirmar com o Diego a configuração de acesso.

**Proposta:** Se servidos por nginx, adicionar autenticação básica ou restringir por IP. Se já protegidos, documentar como.

---

### [INFO] 4. `staleTime: 0` + `refetchOnMount: 'always'` em toda a aba de comissionamento

**Arquivo:** `frontend/src/pages/billing/AnalystCommissionPage.jsx`

**O que foi encontrado (conforme CLAUDE.md):**
```
a consulta ['analyst-commission', …] usa staleTime: 0 + refetchOnMount: 'always'
```

**Avaliação:** Correção correta para o bug de dados desatualizados. Sem problema técnico. Mas significa que cada abertura da aba faz uma query pesada ao banco (cálculo de comissões envolve JOIN de múltiplas tabelas). Se o usuário navegar muito entre abas, pode gerar carga desnecessária.

**Proposta (otimização futura):** Adicionar `staleTime: 60000` (1 min) depois que a lógica de invalidação por upload Itaú estiver madura. Por enquanto, `staleTime: 0` é o correto.

---

### [INFO] 5. Janelas especiais editáveis (boa decisão de design)

**O que foi encontrado:**
O sistema evoluiu de um dict hardcoded `JANELAS_ESPECIAIS` para uma tabela `analyst_commission_window` editável pelo admin, sem deploy. Isso é uma boa decisão — reduz acoplamento entre configuração de negócio e código.

**Avaliação:** Sem problema. Registrar como boa prática.

---

## O que foi verificado e está OK

| Ponto | Status |
|---|---|
| Autenticação em todos os endpoints (`get_current_user`) | ✅ |
| Analista só vê o próprio comissionamento | ✅ |
| SQL com bind params (sem injection) | ✅ |
| Margem de meta configurável sem deploy (`system_settings`) | ✅ |
| Invalidação de cache do comissionamento após upload Itaú | ✅ |
| Vencimento original Asaas (`original_due_date`) com fallback para atual | ✅ |
| Janelas de fim de semana com lógica de dia útil | ✅ |
| Divisão por zero protegida (`NULLIF` nas queries SQL) | ✅ |

---

## Resumo de ações sugeridas

| Prioridade | Ação | Arquivo | Risco de quebrar |
|---|---|---|---|
| Média | Confirmar com Diego como arquivos HTML de dealers são servidos | comissionamento/ | N/A |
| Baixa | Implementar feriados nacionais na janela de pagamento | analyst_commission.py | Baixo |
| Info | Planejar carteira por analista quando volume crescer | — | Feature nova |
