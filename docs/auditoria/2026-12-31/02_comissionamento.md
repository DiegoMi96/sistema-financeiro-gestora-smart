# Auditoria — Módulo Comissionamento (Parceiros)
**Data:** 2026-12-31  
**Escopo:** Protótipo estático HTML + backend FastAPI, regras de negócio, persistência  
**Arquivos lidos:** `comissionamento/REGRAS_DE_NEGOCIO.md`, `backend/app/routers/comissionamento.py`

---

## Resumo Executivo

O módulo de comissionamento de parceiros está estruturado em duas camadas: um front estático HTML (protótipo avançado que roda no navegador com lógica em JavaScript) e um backend FastAPI para persistência dos extratos calculados. A arquitetura foi deliberada — o motor de cálculo vive no front para agilidade de desenvolvimento, e o backend só armazena os resultados.

A principal fragilidade é a ausência de testes automatizados para o motor de cálculo JavaScript, que implementa regras de negócio complexas e específicas (faixas, bônus, projeto especial, categorias por operadora). Uma mudança de regra sem teste pode passar despercebida.

As permissões estão bem implementadas: cada painel tem verificação granular no backend (`can_view_com_*`), não apenas esconde o menu no frontend.

---

## Achados

### [MÉDIO] Motor de cálculo sem testes automatizados
**Arquivo:** `comissionamento/index.html` e arquivos estáticos em `comissionamento/`  
**Severidade:** MÉDIO  
**Detalhe:** As regras de cálculo de comissão (faixas, bônus por satisfação, projeto especial, distinção Vivo/Tim/Claro por operadora) vivem em JavaScript no navegador. Não há testes unitários. Uma mudança em um parâmetro pode silenciosamente quebrar o cálculo de outro perfil.  
**Solução proposta:** Extrair as funções de cálculo para um arquivo JS separado e criar testes com Jest ou Vitest cobrindo os cenários documentados em `REGRAS_DE_NEGOCIO.md`. Prioridade baixa enquanto as regras são estáveis; sobe para alta a cada nova rodada de regras.  
**Risco da solução:** Nenhum — testes não alteram comportamento.

---

### [MÉDIO] Dados de entrada dependem de importação manual (planilha)
**Arquivo:** `comissionamento/index.html` (aba Importar)  
**Severidade:** MÉDIO  
**Detalhe:** O motor precisa de planilhas importadas manualmente no navegador. Se a planilha tiver formato diferente do esperado, o cálculo falha silenciosamente ou apresenta valores incorretos. O backend recebe o resultado calculado, não a planilha bruta — não há como auditar de onde vieram os números.  
**Solução proposta:** Adicionar validação de schema da planilha no momento da importação (no front), com mensagens de erro claras por coluna ausente ou formato inesperado. Já existe algo, mas pode ser mais defensivo.

---

### [BAIXO] Sincronização front → backend pode estar desatualizada se o usuário fechar sem salvar
**Arquivo:** `backend/app/routers/comissionamento.py:12-15`  
**Severidade:** BAIXO  
**Detalhe:** O frontend grava o extrato no backend via `POST /comissionamento/extratos` assim que calcula. Se o usuário fechar o navegador sem processar a planilha, o backend fica com o extrato anterior. Isso é documentado e esperado ("resolve o 'some no F5'"), mas não há indicação visual clara de quando o extrato salvo difere do último cálculo.  
**Solução proposta:** Exibir um timestamp "Salvo em HH:MM" no topo da tela quando o extrato for gravado.

---

### [BAIXO] Pendências de ativação (Ronald, Projeto Especial 23/07)
**Referência:** memória `comissionamento_projeto_especial_validacao_out2026.md`  
**Severidade:** BAIXO  
**Detalhe:** Segundo registros anteriores: validação de Imperio/Loja fechados vs planilha pendente; ativação de 23/07 e perfil Ronald ainda pendentes.  
**Ação:** Confirmar estado atual com o Diego antes de qualquer release novo do comissionamento.

---

## Arquitetura do Módulo

```
comissionamento/            → arquivos estáticos servidos pelo nginx
    index.html              → SPA com motor de cálculo em JavaScript
    js/                     → lógica de cálculo por painel
    css/

backend/app/
    routers/comissionamento.py  → persistência (extratos, ciclos, estados)
    models/comissionamento.py   → ComissaoExtrato, ComissaoCiclo, CadastroParceiro, etc.
```

**Fluxo:** usuário importa planilha → JS calcula → result salvo no backend → F5 restaura o estado do backend.

---

## Permissões Implementadas

| Painel | Permissão |
|--------|-----------|
| Consolidado | `can_view_com_consolidado` |
| Executivo | `can_view_com_executivo` |
| Vendedor | `can_view_com_vendedor` |
| Dealer | `can_view_com_dealer` |
| Indicadores | `can_view_com_indicadores` |
| Projeto Especial | `can_view_com_projeto_especial` |
| Gestor de Operações | `can_view_com_gestor_operacoes` |
| Diretor Comercial | `can_view_com_diretor_comercial` |
| Diretor Adm. | `can_view_com_diretor_adm` |
| Cadastro | `can_view_com_cadastro` |

Cada permissão é verificada no backend — um usuário com `can_view_comissao` mas sem `can_view_com_executivo` recebe 403 ao tentar buscar dados do painel executivo.

---

## Pontos Positivos

- Regras de negócio documentadas em `REGRAS_DE_NEGOCIO.md` (896 linhas)
- Permissões granulares por painel, verificadas no backend
- Sanitização de entrada em `_limpa_nome` (mesma usada no cadastro público)
- Persistência do extrato no backend (resolve problema do F5)
- Backend imutável em produção enquanto as regras evoluem no front estático

---

## Pendências Conhecidas

- Validação de Imperio/Loja fechados vs planilha (out/2026)
- Ativação do perfil Ronald
- Faixas de satisfação GO (memória `comissionamento_pendencias_dez2026.md`)
- Nova mudança de regra a definir (dez/2026)
