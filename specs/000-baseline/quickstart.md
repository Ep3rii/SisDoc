# Quickstart: validar a 000-baseline

Roteiros que provam a feature de ponta a ponta. Todos rodam em ambiente descartável
(worktree + PostgreSQL temporário); **nenhum** usa o banco ou a configuração da Produção.

## Pré-requisitos

- Node conforme `.nvmrc`; `npm ci`; `npm run build`.
- Worktree separado do checkout de Produção.

## 1. Estrutura do banco = dicionário (US1, SC-002)

```bash
npm test -- tests/esquema-baseline.test.ts
```

Esperado: cada tabela e coluna de [data-model.md](data-model.md) existe com tipo e
obrigatoriedade corretos; a busca por colunas de origem retorna 0 resultados.

## 2. Instalação nova e com usuários preservados (US1, US2, SC-001)

```bash
npm test -- tests/fundacao.test.ts
```

Esperado: `setup` interativo cria o banco vazio de servidores; com arquivo de usuários,
os usuários entram com as senhas originais e nenhum administrador extra é criado; uma
segunda instalação é recusada. Contrato:
[contracts/usuarios-e-instalacao.md](contracts/usuarios-e-instalacao.md).

## 3. Carga por arquivo (US4, SC-009)

```bash
npm test -- tests/importacao.test.ts
```

Esperado: pacote sintético dos seis arquivos (40 mil linhas por tabela) é validado e
gravado sem valor alterado; linhas inválidas são rejeitadas com motivo; recarga idêntica
não muda nada; desfazer volta ao estado anterior. Contrato:
[contracts/layout-carga.md](contracts/layout-carga.md).

## 4. Busca CPF → matrícula → vínculo (US3, SC-007)

```bash
npm test -- tests/fundacao.test.ts -t "busca"
```

Esperado: pelo CPF, lista as matrículas; pela matrícula, lista os vínculos; respostas
< 1 s com ~35 mil pessoas sintéticas (folga de tempo só no CI).

## 5. Cálculo e documentos (US5, SC-006)

```bash
npm test -- tests/calculo.test.ts tests/emissao.test.ts tests/dtc.test.ts
```

Esperado: casos GT-01, GT-REF e GT-02…GT-11 inalterados; DOF e DTCs emitidas para um
vínculo com cabeçalho Matrícula / Vínculo / Situação separados e rótulos de CPF corretos.

## 6. Pull da API (US6, SC-008)

```bash
npm test -- tests/sincronizacao.test.ts
```

Esperado (API simulada, intervalo reduzido): pull periódico só com mudanças vira carga
desfazível; 5 falhas suspendem e avisam; pull espera outra carga; recuperação única após
serviço parado. Contrato: [contracts/api-pull.md](contracts/api-pull.md).

## 7. Ensaio da troca da Produção (US2, SC-004, SC-005)

```bash
npm test -- tests/troca-producao.test.ts
```

Esperado: com um "banco antigo" sintético e 3 usuários, o roteiro faz backup verificado,
recria o banco, preserva os usuários e termina em ≤ 30 min; a reversão forçada após o
passo 5 devolve o banco antigo. Contrato: [contracts/troca-producao.md](contracts/troca-producao.md).

## 8. Suíte completa

```bash
npm test
```

Esperado: tudo verde em Windows e Linux (CI).

## Execução na Produção (fora do ambiente de teste)

Só após os itens 1 a 8 verdes, autorização explícita do responsável e aprovação formal
dos modelos novos: seguir [contracts/troca-producao.md](contracts/troca-producao.md).

## Resultado da execução (26/11/2026)

Execução do T070 no worktree `C:\SisDocSpec` (branch `000-baseline`, commit `f94aa826` com
as alterações ainda não commitadas da fase 9), Windows Server 2019, Node 24.21.0
(`.nvmrc` pede 24.20.0), `node_modules` já instalado (sem `npm ci` nesta rodada). Somente
PostgreSQL temporário (embedded-postgres) e, no item 7, `pg_dump`, `pg_restore`, `initdb` e
`pg_ctl` do PostgreSQL 16 em `C:\Program Files\PostgreSQL\16\bin` sobre clusters
descartáveis. Nenhum banco, configuração ou serviço da Produção foi usado.

O `npm run build` rodou uma vez, dentro do `npm test` do item 1. Os itens 2 a 7 foram
executados com `node scripts/executar-testes.cjs --exclude "tests/visual/**" <arquivos>`,
que é o que o `npm test -- <arquivos>` chama depois da compilação.

| Roteiro | Situação | Comando | Resultado |
| --- | --- | --- | --- |
| 1. Estrutura do banco | executado | `npm test -- tests/esquema-baseline.test.ts` | 6 de 6 testes verdes (3,2 s). |
| 2. Instalação nova e com usuários preservados | executado | `tests/fundacao.test.ts` | 25 de 25 testes verdes (125 s). |
| 3. Carga por arquivo | executado | `tests/importacao.test.ts` | 12 de 12 testes verdes (155 s). |
| 4. Busca CPF → matrícula → vínculo | executado com ajuste | `tests/fundacao.test.ts -t "setup de forma interativa\|busca"` | 2 testes verdes, 23 pulados pelo filtro (62 s). Máximos da busca HTTPS: nome 87,1 ms, CPF 11,3 ms, matrícula 36,7 ms. O comando deste roteiro (`-t "busca"`) falha sozinho: o teste da busca usa a configuração criada pelo teste do `npm run setup` interativo do mesmo arquivo e, sem ele, para em "SISDOC_CONFIG deve indicar o caminho absoluto da configuração externa". |
| 5. Cálculo e documentos | executado | `tests/calculo.test.ts tests/emissao.test.ts tests/dtc.test.ts` | 66 de 66 testes verdes (31 s). |
| 6. Pull da API | executado | `tests/sincronizacao.test.ts` | 11 de 11 testes verdes (6 s). |
| 7. Ensaio da troca da Produção | executado | `tests/troca-producao.test.ts` | 3 de 3 testes verdes em 6 de 7 rodadas (cerca de 19 s cada; banco sintético de 10,1 MB). Na primeira rodada, o cenário "reverte banco, instalação e Caddyfile quando o roteiro falha depois do passo 5" falhou uma vez; a causa não foi capturada e a falha não se repetiu nas 6 rodadas seguintes nem na suíte completa. |
| 8. Suíte completa | executado | `npm test` | 36 arquivos e 278 testes verdes, nenhum pulado (458 s), com o ensaio da troca incluído. Só Windows nesta rodada; o Linux fica a cargo do CI. |
| Execução na Produção (T065) | pulado | `npm run recriar-banco` | Fora do ambiente descartável. **Pendente**: depende da confirmação do responsável no momento da troca e segue [contracts/troca-producao.md](contracts/troca-producao.md). O registro da aprovação dos modelos (`npm run aprovar-modelo`) só acontece no banco novo, depois da troca. |

Pendências desta execução: corrigir o filtro do roteiro 4 (ou tornar o teste da busca
independente do teste do setup) e acompanhar a falha intermitente do roteiro 7.
