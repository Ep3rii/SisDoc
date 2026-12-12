# Qualidade de código

As regras estão na constituição (`.specify/memory/constitution.md`, seção "Qualidade de código",
Q1 a Q13, desde a versão 2.1.0, de 09/12/2026). Este documento explica três coisas: como cada
regra é verificada, como a dívida anterior à política está registrada e em que ordem o código
existente será refatorado.

## 1. Como cada regra é verificada

O CI roda `npm run formatar:conferir` (Prettier) e `npm run lint` (ESLint) no Linux, antes dos
testes. Localmente, use `npm run formatar` para formatar e `npm run lint` para conferir.

| Regra | Verificação automática (`eslint.config.mjs`) | Na revisão do PR |
|-------|----------------------------------------------|------------------|
| Q1 Tamanho | `max-lines` 300 (sem linhas em branco e comentários), `max-lines-per-function` 60; em `tests/`, a regra local `sisdoc/max-linhas-funcao-apoio` (`eslint-regras/`) aplica as mesmas 60 linhas a toda função, menos os callbacks passados direto a `describe`/`it`/`test` e aos ganchos do vitest (teste em `tests/regra-funcao-apoio.test.ts`) | Se a divisão segue responsabilidades e não é só um corte para caber no limite |
| Q2 Responsabilidade única | `max-classes-per-file` 1 | Se o módulo tem um único motivo para mudar |
| Q3 Nomes buscáveis | `id-denylist` (helper, helpers, util, utils, temp, tmp, handle, foo, bar, obj) | Abreviações ambíguas e nomes de arquivo genéricos |
| Q4 Comentários | — | Se o comentário explica o porquê, sem repetir o código |
| Q5 Tipagem | `no-explicit-any`, `explicit-module-boundary-types` | Tipos das estruturas públicas |
| Q6 DRY | — | Se há duplicação real ou abstração prematura |
| Q7 TDD | — | Se o PR traz o teste que falhava antes da mudança |
| Q8 Pastas | — | Se o arquivo novo está no domínio ou camada certos |
| Q9 Injeção de dependência | — | Se banco, relógio, HTTP e logger chegam por construtor ou parâmetro |
| Q10 Aninhamento | `max-depth` 2, `max-nested-callbacks` 3, `no-else-return`, `no-lonely-if` | — |
| Q11 Erros com contexto | `preserve-caught-error` (erro relançado guarda a causa) | Se a mensagem diz o que veio, o que se esperava e onde, sem dado pessoal |
| Q12 Formatação | Prettier (`.prettierrc.json`) e ESLint no CI | — |
| Q13 Logs estruturados | `no-console` fora de CLIs e scripts; na API, `no-restricted-properties` (`process.stdout`/`process.stderr`) e `no-restricted-imports` (`Logger` do Nest) fora de `main.ts`, CLIs, `entrada-interativa.ts`, `saida-leitura.ts` e `infraestrutura/registro-eventos.ts`; formato da linha em `tests/registro-eventos.test.ts` | Evento em código estável (`snake_case`) e campos nomeados pelo `RegistroEventos`; nada de segredo, dado pessoal ou mensagem de erro do banco |

### Exceções declaradas

- **A palavra `data`** não entra na lista de nomes proibidos. Em português ela é data de
  calendário, e o domínio usa o termo o tempo todo (`data_admissao`, `dataEmSaoPaulo`).
- **Testes.** `describe` e `it` organizam os casos e não são funções de negócio. Por isso, nos
  testes não se aplicam o limite de callbacks aninhados nem o de tipos nas exportações. O limite
  de 300 linhas por arquivo continua valendo. O limite de 60 linhas por função vale para as
  funções de apoio pela regra local `sisdoc/max-linhas-funcao-apoio`; só ficam isentos os
  callbacks passados direto a `describe`, `suite`, `it`, `test`, `beforeAll`, `afterAll`,
  `beforeEach` e `afterEach` (inclusive com `.each`, `.for`, `.concurrent`, `.sequential`,
  `.skip`, `.only`, `.todo`, `.fails`, `.skipIf` e `.runIf`).
- **CLIs (`*.cli.ts`) e `scripts/`** podem usar `console`, porque o terminal é a interface
  deles com o operador.
- **A regra `consistent-type-imports` fica fora do projeto.** A API usa `emitDecoratorMetadata`,
  e a correção automática dessa regra transformaria em `import type` as classes que o NestJS
  injeta, quebrando a injeção de dependência.
- **Markdown** não passa pelo Prettier. A documentação é escrita e revisada como texto.

## 2. Dívida registrada

As violações que já existiam quando a política entrou estão em `eslint-suppressions.json`,
contadas por arquivo e por regra (recurso de supressão em lote do ESLint). Em 09/12/2026 eram
881 violações em 167 arquivos.

| Área | Violações | Arquivos | Acima de 300 linhas |
|------|-----------|----------|---------------------|
| `tests/` | 332 | 38 | 29 |
| `apps/api/src/documentos` | 162 | 23 | 6 |
| `apps/api/src/importacao` | 46 | 8 | 2 |
| `apps/web/src/dof` | 40 | 12 | 4 |
| `apps/api/src/setup` | 36 | 6 | 2 |
| `apps/web/src/dtc` | 31 | 5 | 2 |
| Demais áreas da web | 124 | 42 | 12 |
| Demais áreas da API | 57 | 17 | 3 |
| `packages/` | 51 | 14 | 4 |
| `scripts/` | 2 | 2 | 0 |

Como o arquivo funciona:

- **Violação nova falha no CI.** Isso vale também para um arquivo que já está na dívida e ganha
  mais uma violação da mesma regra.
- **O número de violações só diminui.** Depois de refatorar, rode `npm run lint:baixar-divida`
  para tirar do arquivo o que deixou de existir.
- **Nunca rode `eslint --suppress-all` nem `--suppress-rule` para encaixar código novo.** Esses
  comandos serviram para registrar a dívida de 09/12/2026 e, na R8, as violações que a checagem
  nova `sisdoc/max-linhas-funcao-apoio` encontrou no código de teste que já existia.
- **Formatação inicial.** Ela foi feita nos commits listados em `.git-blame-ignore-revs`. O
  GitHub já ignora esses commits no blame; localmente, use
  `git blame --ignore-revs-file .git-blame-ignore-revs`.

## 3. Fatias de refatoração do legado

Regras comuns a todas as fatias:

- Cada fatia é um PR próprio e **não muda comportamento**.
- A suíte completa passa antes e depois.
- Fatias que mexem na web passam também pela auditoria visual.
- Fatias que mexem em `packages/templates` mantêm o PDF idêntico, conforme o princípio V e
  `tests/modelos-oficiais.test.ts`.
- Cada fatia termina com `npm run lint:baixar-divida`, que precisa reduzir o arquivo de dívida.

| Fatia | Escopo | Observação |
|-------|--------|------------|
| R1 | `apps/api/src/documentos` (rascunhos.ts 1.118 linhas, dtcs.ts 1.055) | Maior concentração de dívida na regra de negócio. **Concluída na v0.14.2**: 162 → 0 violações; dívida total 881 → 719 |
| R2 | `apps/web/src/dof` e `apps/web/src/dtc` (use-editor-dof.ts, assistente-dtc.tsx) | Telas mais usadas; auditoria visual. **Concluída na v0.14.3**: 71 → 0 violações; dívida total 719 → 648 |
| R3 | Demais áreas da web (aplicacao/app.tsx 853 linhas, documentos, cadastro, revisao, transferencia, administracao, compartilhado) | Auditoria visual. **Concluída na v0.14.4**: 124 → 0 violações; dívida total 648 → 524 |
| R4 | `apps/api/src/setup`, `seguranca`, `sincronizacao`, `servidores` e arquivos soltos da API | recriar-banco.ts e instalador.ts mexem na Produção: teste do ensaio da troca obrigatório. **Concluída na v0.14.5**: 93 → 0 violações; dívida total 524 → 431 |
| R5 | `packages/calculo`, `packages/contratos`, `packages/templates` | Cálculo com os casos de `packages/calculo/casos`; PDF idêntico. **Concluída na v0.14.6**: 51 → 0 violações; dívida total 431 → 380 |
| R6 | Logs estruturados (Q13) em toda a API | Logger com campos nomeados, injetado; regra transversal. **Concluída na v0.14.7**: 11 pontos de log do serviço em JSON com campos nomeados; regra de lint contra saída direta |
| R7 | `tests/` (fundacao.test.ts 4.394 linhas e outros 28 acima de 300) | Divisão por assunto; mesma contagem de testes antes e depois. **Concluída na v0.14.8**: 334 → 0 violações; dívida total 380 → 46 (só `importacao`); mesmos 494 testes listados |
| R8 | Funções de apoio dos testes (`tests/`) | Checagem nova `sisdoc/max-linhas-funcao-apoio` e divisão das funções acima de 60 linhas; mesmo conjunto de testes, auditoria visual sem atualizar a linha de base. **Concluída na v0.14.9**: 81 → 0 funções acima de 60 linhas; dívida total 46 (só `importacao`); mesmos 494 testes listados, mais o teste da regra |
| R9 | `apps/api/src/importacao` | Refatorada dentro da política mesmo que a fatia 13 (spec da importação da base de 18 tabelas) venha a reescrevê-la. **Concluída na v0.14.10**: 46 → 0 violações; `eslint-suppressions.json` vazio (nenhuma dívida registrada no projeto) |
| R10 | Auditoria das regras sem checagem automática (Q2, Q4, Q6, Q8, Q9) em todo o código | Revisão de responsabilidade única, comentários, duplicação, pastas e injeção de dependência; correções em PR próprio. **Concluída na v0.14.11**: 63 achados aceitos e corrigidos em 6 áreas (8 descartados na triagem por mudarem comportamento ou não valerem a abstração) |

**Dívida corrigida na R8.** Até a R7, o limite de 60 linhas por função (Q1) não era verificado
em `tests/**`, porque o ESLint não separa os blocos `describe`/`it` das funções de apoio. Na R7, boa
parte dos testes virou funções de apoio, e várias passaram de 60 linhas. A R8 criou a regra local
`sisdoc/max-linhas-funcao-apoio`, que alcança essas funções e isenta só os callbacks passados direto
às funções de organização do vitest. Ao entrar, ela acusou 81 funções em 67 arquivos, registradas em
`eslint-suppressions.json` e zeradas pelos grupos da R8; a dívida de `tests/` voltou a zero na
v0.14.9. O teste da regra (`tests/regra-funcao-apoio.test.ts`) acrescenta 16 casos à suíte.

A ordem segue a concentração de dívida e o risco. Ela pode mudar se uma feature for mexer
antes em uma das áreas; nesse caso, a refatoração da área vai junto com a feature.
