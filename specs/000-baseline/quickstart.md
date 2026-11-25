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
