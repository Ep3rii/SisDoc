---

description: "Lista de tarefas da 002-telas-operador"
---

# Tasks: Telas do SisDoc para a eficiência do operador

**Input**: documentos de `specs/002-telas-operador/` — [plan.md](plan.md), [spec.md](spec.md),
[research.md](research.md), [data-model.md](data-model.md), [contracts/](contracts/),
[quickstart.md](quickstart.md). Auditoria de origem:
[docs/auditoria/auditoria-visual-2026-11-27.md](../../docs/auditoria/auditoria-visual-2026-11-27.md).

**Tests**: obrigatórios, em TDD. A spec define teste independente por história, critérios
mensuráveis (SC-001 a SC-010) e verificação automática da matriz real (SC-007) e da LGPD no
navegador (SC-005). Em cada fase, as tarefas de teste vêm **antes** da implementação, citam o
arquivo de teste real (existente ou *(NOVO)*), dizem o que o teste prova e **devem falhar** antes
da implementação correspondente. Quem executa roda o teste, confirma a falha pelo motivo
esperado e só então implementa.

**Organization**: as fases seguem as **fatias de entrega** do [plan.md](plan.md) ("Fatias de
entrega", 1 a 13), na ordem do plano. As fatias 1 e 2 (correções imediatas e regras de negócio
sem banco) bloqueiam as demais e formam a Fase 2 (Foundational). A partir da Fase 3, **Fase N =
fatia N**. Quando uma fatia atende várias histórias, o título da fase traz a história principal
e cada tarefa leva a etiqueta da história que ela serve.

| Fase | Fatia | História principal | Outras histórias |
| --- | --- | --- | --- |
| 1 | — (setup) | — | — |
| 2 | 1 e 2 | (Foundational) | US1 cenas 1–2, US3 cena 7 |
| 3 | 3 (muda o `esquema.sql`) | US3 | US4 |
| 4 | 4 | Transversal (pré-requisito de US1) | US1, US3, US4, US6, US7, US8 |
| 5 | 5 | US4 | US1, US3 |
| 6 | 6 | US1 | US5 |
| 7 | 7 | US1 | — |
| 8 | 8 | US5 | — |
| 9 | 9 | US6 | US8 |
| 10 | 10 | US2 | — |
| 11 | 11 | US3 | — |
| 12 | 12 | US4 | — |
| 13 | 13 (depende de outra spec) | US7 | — |
| 14 | — (polish) | — | — |

**Regras para todas as tarefas**:

- Trabalhar no worktree `C:\SisDocSpec`, branch `002-telas-operador` (ou um branch por fatia
  criado a partir dele). **Nunca** tocar o checkout de Produção `C:\SisDoc`, o banco ou a
  configuração da Produção, exceto nas tarefas de implantação marcadas, executadas pelo
  responsável ou com a autorização dele.
- Nenhum teste usa banco, configuração ou dados reais. Só dados fictícios e clusters
  descartáveis do embedded-postgres (`tests/apoio/`).
- Nenhum CPF, nome ou dado pessoal em URL, título, armazenamento do navegador, log, auditoria
  (`detalhes`) ou mensagem de commit.
- O banco **não muda** em nenhuma fatia, exceto na 3 (SC-010). `tests/esquema-baseline.test.ts`
  fica verde em todo PR.
- O PDF, os templates (`packages/templates`) e o snapshot da emissão não mudam (princípio V):
  `tests/modelos-oficiais.test.ts` e `tests/nome-pdf.test.ts` ficam verdes em todo PR.
- Execução dos testes: `node scripts/executar-testes.cjs --exclude "tests/visual/**" <arquivos>`
  depois de `npm run build`; auditoria visual por `npm run test:visual`.
- Fim de cada fase: `npm run typecheck`, as suítes tocadas e `npm test` verdes; cenários visuais
  das telas alteradas incluídos ou atualizados em `tests/visual/cenarios.ts` e baseline regerado
  só para mudança visual intencional (SC-006).

## Format: `[ID] [P?] [Story] Description`

- **[P]**: pode rodar em paralelo (arquivos diferentes, sem dependência de tarefa incompleta)
- **[Story]**: história da spec (US1…US8); ausente em Setup, Foundational e Polish

---

## Phase 1: Setup

**Purpose**: linha de base verde, artefatos alinhados com as decisões e auxiliar comum de
documentos sintéticos.

- [ ] T001 Confirmar o worktree `C:\SisDocSpec` no branch `002-telas-operador` atualizado com `main`; rodar `npm ci`, `npm run build`, `npm test` e `npm run test:visual` e anotar no PR da fatia 1 a linha de base (número de arquivos e testes verdes, cenários visuais aprovados). Nenhuma alteração de código nesta tarefa
- [ ] T002 [P] Alinhar os artefatos da feature à decisão de 27/11/2026 (Produção pelo `npm run recriar-banco`, **sem** script de atualização): em `specs/002-telas-operador/contracts/bloqueio-banco.md`, trocar a seção "Como seria aplicada" (que ainda descreve o script de atualização `apps/api/src/setup/atualizar-funcoes-002.sql`, que não existe e não será criado) pela aplicação via `esquema.sql` + `recriar-banco` + `npm run aprovar-modelo`, e, no item 3 dessa seção, trocar "um teste novo aplica o script num banco criado pelo `esquema.sql` anterior" pelo ensaio `tests/troca-producao.test.ts` com o esquema novo (T057, T068); em `specs/002-telas-operador/quickstart.md`, corrigir a seção 10 ("teste do script de atualização") e a seção "Produção" (que fala em "script idempotente"); em `specs/002-telas-operador/data-model.md`, trocar "única exceção possível… só entra com decisão" por "exceção decidida em 27/11/2026 (fatia 3)". Não mudar nenhuma regra
- [ ] T003 [P] Criar `tests/apoio/documentos-sinteticos.ts` *(NOVO)*: auxiliar que, num cluster descartável já instalado pelos auxiliares atuais (`tests/apoio/ambiente-servico.ts`, `tests/apoio/fonte-sintetica.ts`), cria usuários fictícios `analistaA`, `analistaB`, `coordenador1`, `coordenador2` e `admin` e devolve funções para montar DOF e DTC em cada situação de [data-model.md](data-model.md) §2.1 (rascunho, encaminhada, devolvida, conferida pelo autor, conferida por coordenador, emitida, cancelada), reaproveitando os passos que hoje estão locais em `tests/emissao.test.ts` (`prepararConferida`) e `tests/dtc.test.ts`. Sem dado pessoal real; CPFs de `tests/apoio/dados-sinteticos.ts`

---

## Phase 2: Foundational (fatias 1 e 2 — bloqueiam todas as histórias)

**Purpose**: fatia 1 (correções imediatas: nada de pessoas sem termo, botões desabilitados
legíveis, fixtures com a matriz real) e fatia 2 (regras de negócio sem banco: matriz única de
permissões, admin só consulta, emissão direta, registro da conferência, motivo dispensado na
criação). Todas as telas seguintes decidem os botões pela matriz única e pelas flags `acoes` da
API; por isso esta fase vem antes de qualquer história.

**⚠️ CRITICAL**: nenhuma fase de história começa antes desta. Cada fatia é **um PR próprio**,
implantado pelo procedimento normal (sem banco).

### 2A — Fatia 1: correções imediatas (FR-005, FR-032, FR-035 nas fixtures, SC-005 parcial)

#### Testes da fatia 1 (escrever primeiro; devem falhar)

- [X] T004 Em `tests/fundacao.test.ts` (adaptar o trecho que hoje lista vínculos sem termo, citado em plan.md como `:1557-1566`), provar que `GET /api/v1/servidores` **sem** `q` — inclusive `?limite=50` e `?cursor={uuid}` — responde 400 "Informe o termo de busca." **sem** a chave `itens` no corpo; que sem sessão responde 401 (a guarda roda antes da validação); e que, com termo, cada item traz `cpfMascarado` no formato `***.000.001-**` e **não** traz `cpf` ([contracts/servidores-busca.md](contracts/servidores-busca.md); FR-005, FR-006 parte, SC-005). Deve falhar hoje (a API lista 50 vínculos e devolve `cpf`)
- [X] T005 [P] Em `tests/contratos.test.ts`, provar que `buscarServidoresQuerySchema` recusa consulta sem `q` (e com só `limite` ou `cursor`) com a mensagem "Informe o termo de busca.", mantém as regras atuais (nome ≥ 3, CPF válido, matrícula ≤ 15, 11 dígitos sem tipo) e que `paginaBuscaServidoresSchema` exige `cpfMascarado` com a regex `^\*\*\*\.\d{3}\.\d{3}-\*\*$` e recusa `cpf` ([contracts/servidores-busca.md](contracts/servidores-busca.md))
- [X] T006 [P] Em `tests/referencias-transferencia.test.ts` (trecho citado em plan.md como `:299-333`), trocar a expectativa da listagem sem termo pela recusa 400 sem `itens` (FR-005)
- [X] T007 [P] Em `tests/interface-busca-servidor.test.ts`, acrescentar: (a) ao abrir o Início, o navegador **não** faz nenhuma requisição a `/api/v1/servidores` e a tela mostra "Busque por nome, CPF ou matrícula" (US1 cena 2); (b) depois de buscar, o termo continua no campo (US1 cena 1); (c) "Voltar aos resultados" volta à mesma lista, guardada em memória; (d) os resultados exibem `cpfMascarado`, inclusive na seleção de servidor da DTC (`apps/web/src/dtc/busca-servidor.tsx`)
- [X] T008 [P] Em `tests/interface-ajustes-visuais.test.ts` (adaptar `:74-75`), provar que `button.secundario`, `button.perigo` e o seletor composto de `apps/web/src/compartilhado/estilos.css:155` desabilitados têm aparência de desabilitados (cor e cursor distintos do habilitado) e que o motivo do bloqueio aparece em texto ao lado do botão (FR-032); e que datas, CPF, matrícula e número de documento não quebram linha (`white-space: nowrap`); e que a marca no cabeçalho é "SisDoc" (FR-033)
- [X] T009 [P] Em `tests/interface-rascunhos.test.ts` (adaptar `:691`), provar que o botão "Emitir PDF · após conferir" não existe mais na DOF e que "Copiar como rascunho" em Histórico abre direto o rascunho criado (o `documentoId` devolvido por `POST /documentos/:id/copia`) ([contracts/emitidos-busca.md](contracts/emitidos-busca.md), seção "copia"; US6 cena 2 parte; FR-026 parte)
- [X] T010 [P] Em `tests/interface-dtc.test.ts`, provar que a lista de DTCs não tem a aba Encaminhadas (até a fatia 3), que "Nova DTC" não depende de um tipo escondido no filtro e que servidor sem vínculo mostra mensagem própria em vez de lista vazia ([contracts/dtc-encaminhamento-e-devolucao.md](contracts/dtc-encaminhamento-e-devolucao.md) §5)
- [X] T011 [P] Em `tests/interface-cargas.test.ts`, provar que o erro ao carregar Cargas mostra "Tentar de novo" e que o clique repete a requisição (FR-030 parte)
- [X] T012 [P] Em `tests/interface-usuarios.test.ts`, provar que os campos de senha do acesso (`apps/web/src/autenticacao/acesso.tsx`) aceitam colar e usam `autoComplete` `current-password` no login e `new-password` na troca
- [X] T013 [P] Em `tests/visual/fixtures.ts` (`:167-169`) e `tests/visual/cenarios.ts` (`:14-18`, `:33`), montar `podeCopiar`, `podeCancelar` e `podeExcluir` com `perfilPermiteAcao` real de `apps/api/dist/seguranca/permissoes.js` (como `tests/permissoes.test.ts:2`) e acrescentar em `tests/visual/auditoria.test.ts` a verificação de que nenhum cenário do coordenador mostra "Cancelar" (R12; FR-035, SC-007). Deve falhar com a fixture atual, que dá "Cancelar" ao coordenador

#### Implementação da fatia 1

- [X] T014 Em `packages/contratos/src/servidores.ts`, tornar `q` obrigatório em `buscarServidoresQuerySchema` ("Informe o termo de busca.") e trocar `cpf` por `cpfMascarado` em `paginaBuscaServidoresSchema` ([contracts/servidores-busca.md](contracts/servidores-busca.md)); faz passar T005
- [X] T015 Em `apps/api/src/servidores/servidores.ts`, remover o parâmetro `$6` e o ramo `$6::boolean OR` que lista todos os vínculos (`:79-80`) e devolver `cpfMascarado` (`***.ddd.ddd-**`); ajustar `apps/api/src/servidores/servidores.controller.ts` se a validação não devolver 400 sem `itens` ([contracts/servidores-busca.md](contracts/servidores-busca.md); FR-005); faz passar T004 e T006
- [X] T016 [P] Em `apps/web/src/compartilhado/estilos.css`, acrescentar a regra `:disabled` para `button.secundario`, `button.perigo` e o seletor composto de `:155`, depois de `:165`, com as cores de `:16`, e uma classe `nowrap` para datas, CPF, matrícula e número (R12; FR-032)
- [X] T017 Em `apps/web/src/infraestrutura/cadastro.api.ts` (`:19`, `q` obrigatório) e `apps/web/src/cadastro/servidores.tsx` (`:28-48`, `:53`): não buscar sem termo, mostrar "Busque por nome, CPF ou matrícula", esconder "Atualizar resultados" e a paginação sem termo, remover "Vínculos em ordem de matrícula, 50 por página"; em `apps/web/src/cadastro/busca-global.tsx`, manter o termo no campo e guardar os resultados em memória para "Voltar aos resultados"; em `apps/web/src/dtc/busca-servidor.tsx`, ler `cpfMascarado` (US1 cenas 1 e 2); faz passar T007
- [X] T018 Aplicar o motivo do bloqueio em texto ao lado dos botões desabilitados e a classe `nowrap` nas telas de lista e documento (`apps/web/src/documentos/lista-documentos.tsx`, `apps/web/src/documentos/historico.tsx`, `apps/web/src/dtc/documento.tsx`, `apps/web/src/dof/calculo-dof.tsx`), remover "Emitir PDF · após conferir" (`apps/web/src/dof/calculo-dof.tsx:241`) e corrigir a grafia "SisDOC" → "SisDoc" (`apps/web/src/aplicacao/app.tsx:199`) (FR-032, FR-033); faz passar T008 e parte de T009
  - Nota (revisão da fatia 1): FR-032 ampliado a todos os botões desabilitados por regra de negócio, com o componente `apps/web/src/compartilhado/motivo-bloqueio.tsx` (texto ao lado, ligado por `aria-describedby`; nada durante operação em andamento; quando um aviso visível na mesma seção já explica o bloqueio, o botão aponta para ele em vez de repetir). Também cobertos: "Preparar tabela anual" e "Calcular DOF" (inclusive admissão ausente na fonte), blocos e processo do rascunho encaminhado (aviso de leitura), botões bloqueados por alterações em outra aba (apontam para o aviso da seção) e os pulls não configurados (apontam para o aviso). Ficaram de fora a paginação (primeira/próxima/anterior), subir/descer bloco nas pontas e "Limpar" do filtro, que se explicam pela posição ou pelo campo vazio. Testes em `tests/interface-ajustes-visuais.test.ts` e `tests/interface-rascunhos.test.ts`.
- [X] T019 Em `apps/web/src/documentos/historico.tsx`, fazer "Copiar como rascunho" abrir o rascunho criado (`#/` da DOF ou DTC com o `documentoId` da resposta); faz passar T009
- [X] T020 Em `apps/web/src/documentos/lista-documentos.tsx` e `apps/web/src/cadastro/detalhe.tsx`: tirar a aba Encaminhadas da lista de DTCs (`:18`, só para DTC), fazer "Nova DTC" abrir sem tipo escondido no filtro e mostrar a mensagem de "sem vínculo"; faz passar T010
- [X] T021 [P] Em `apps/web/src/transferencia/importacao.tsx`, acrescentar "Tentar de novo" ao erro de Cargas; faz passar T011
- [X] T022 [P] Em `apps/web/src/autenticacao/acesso.tsx` (`:16-19`), remover o bloqueio de colar e soltar (`onPaste`/`onDrop`) e manter `autoComplete` correto; faz passar T012
- [X] T023 Rodar `npm run test:visual`, revisar as capturas (nenhum "Cancelar" para o coordenador; botões desabilitados legíveis; Início sem lista) e regerar `tests/visual/baseline.json`; faz passar T013
- [ ] T024 Implantação da fatia 1: PR próprio com API e web juntas (risco "`q` obrigatório quebrar o Início", plan.md "Riscos"), CI verde em Windows e Linux, merge em `main` e atualização da Produção pelo procedimento normal ([docs/INSTALACAO.md](../../docs/INSTALACAO.md) §8, `npm run build` e reinício), feita pelo responsável. Pronto quando: `GET /servidores` sem `q` responde 400 sem dados; o Início não pede pessoas; as capturas não mostram "Cancelar" ao coordenador

**Checkpoint 2A**: nenhuma lista de pessoas sem termo (FR-005); fixtures com a matriz real.

### 2B — Fatia 2: regras de negócio sem banco (FR-011, FR-015a parte, FR-015b, FR-035, SC-007)

#### Testes da fatia 2 (escrever primeiro; devem falhar)

- [X] T025 Em `tests/permissoes.test.ts`, importar a matriz de `@sisdoc/contratos` (`packages/contratos/dist`) e provar que ela é exatamente a coluna "depois" de [data-model.md](data-model.md) §3 com os valores da **fatia 2** ([contracts/permissoes-e-emissao.md](contracts/permissoes-e-emissao.md) §1): `emitir` = [coordenador]; `editar_rascunho`, `conferir` e `cancelar_rascunho` = [analista, coordenador]; `receber_encaminhamento` = [coordenador]; admin sem nenhuma ação de escrita de documento e com `cancelar_emitido`, `administrar_documentos` e as de administração; e que `apps/api/src/seguranca/permissoes.ts` reexporta o mesmo objeto (FR-015a, FR-035). Deve falhar (o arquivo de contratos não existe)
- [X] T026 [P] Em `tests/contratos.test.ts`, provar: `criarRascunhoDofSchema` aceita corpo sem `motivo` e com `blocos` e `processo` opcionais; `atualizarRascunhoDofSchema` exige `motivo` declarado (não herdado por `.extend`) ([contracts/rascunho-dof-gravacao.md](contracts/rascunho-dof-gravacao.md) §1); `emitirDofSchema` aceita `provaRelatorio` e `revisaoConfirmada: true` opcionais e `emitirDtcSchema` aceita `revisaoConfirmada` ([contracts/permissoes-e-emissao.md](contracts/permissoes-e-emissao.md) §3–§4); `situacaoEmissaoSchema` exige `autorNome`, `conferencia` (`autor | coordenador | sem_conferencia`), `conferidoPorNome` e `conferidoEm` e não tem mais `houveConferencia` (§6); os itens de `listaDocumentosSchema` exigem `acoes` com `editar`, `conferir`, `devolver`, `emitir` e `retirarEncaminhamento` ([contracts/listas-documentos.md](contracts/listas-documentos.md) §1)
- [X] T027 Em `tests/emissao.test.ts`, inverter o caso "admin edita, confere e emite DOF de outro autor" (`:728-798`) para 403 em editar, conferir e emitir, **mantendo** os casos de consulta, cancelamento e exclusão (`:799-891` continua), e tirar o ramo do admin de `prepararConferida`; acrescentar, com títulos contendo "conferência" (filtro `-t "confer"` do quickstart roteiro 3): (a) coordenador emite o próprio rascunho direto (`POST /documentos/:id/emitir` com `provaRelatorio` e `revisaoConfirmada: true`) → `conferencia = 'sem_conferencia'` ("Emitida sem conferência"), `conferidoPorNome` e `conferidoEm` nulos, snapshot com `assinaturas.conferente` = `assinaturas.autor` = emitente, auditoria `dof_emitida` com `detalhes.direta = true`; (b) analista encaminha, coordenador confere e emite → `conferencia = 'coordenador'`, `conferidoPorNome` e `conferidoEm` preenchidos; (c) autor emitindo direto com encaminhamento aberto → 409 "Retire o encaminhamento antes de emitir." (P6); (d) mesma `Idempotency-Key` na emissão direta devolve a mesma emissão, com `revisao + 1` nos dois retornos; (e) rascunho sem `provaRelatorio` ou sem `revisaoConfirmada` → 400 "Revise a prévia e confirme antes de emitir."; (f) analista confere a própria DOF em ato próprio (`POST /documentos/:id/conferir`) e um coordenador a emite depois → `conferencia = 'autor'` ("Conferida pelo autor em dd/mm/aaaa"), `conferidoEm` da conferência e emitente ≠ autor (absorve a P9); (g) analista chamando `emitir` → 403 pela matriz; (h) regra do "mesmo ato" ([data-model.md](data-model.md) §2.4): na emissão direta, `documento.conferido_em >= emissao.emitido_em`, e na conferência anterior, `conferido_em < emitido_em`; o teste também lê os padrões das colunas no catálogo (`information_schema.columns.column_default`) e falha se `documentos.emissao.emitido_em` deixar de usar `now()` ou `conferencia_dof.conferido_em`/`conferencia_dtc.conferido_em` deixarem de usar `clock_timestamp()` ([contracts/permissoes-e-emissao.md](contracts/permissoes-e-emissao.md) §2, §3, §6, §7, §8; FR-015b)
- [X] T028 [P] Em `tests/dtc.test.ts`, inverter os trechos do admin que editam, conferem, devolvem ou emitem (citados em plan.md: `:556-586`, `:783-956`, `:991-1104`) para 403, mantendo a consulta do admin (200); acrescentar: coordenador emite a própria DTC direto (`POST /dtc/:id/emitir` com `revisaoConfirmada: true`, conferência com a `provaFonte` e o `registrarAjustes` de `POST /dtc/:id/conferir`) com `conferencia = 'sem_conferencia'` e `dtc_emitida` com `detalhes.direta = true`; analista confere a própria DTC (200) e, emitida depois por um coordenador, a emissão traz `conferencia = 'autor'`; analista que não é o autor conferindo DTC → 404; `POST /dtc` sem motivo continua gravando "Criação do rascunho de DTC." e `PATCH /dtc/:id` sem motivo → 400; `GET /notificacoes/declaracoes` devolve zero nas filas para o admin ([contracts/permissoes-e-emissao.md](contracts/permissoes-e-emissao.md) §4–§5; [contracts/pendencias.md](contracts/pendencias.md) §4; FR-015a)
- [X] T029 [P] Em `tests/encaminhamento-dof.test.ts`, provar: `POST /documentos` sem `motivo` cria a DOF e o `ajuste_campo` decifrado mostra "Criação do rascunho de DOF." com usuário e data; com `motivo`, grava o informado; com `blocos` e `processo`, grava tudo na criação; `PATCH /documentos/:id`, `/blocos` e `/processo` sem motivo → 400 ([contracts/rascunho-dof-gravacao.md](contracts/rascunho-dof-gravacao.md) §1; FR-011, D4); `POST /documentos/:id/conferir` pelo analista autor → 200, com `conferencia_dof.conferido_por` = autor (decisão de 27/11/2026; substitui o 409 previsto antes); pelo analista que não é o autor, inclusive em rascunho que ele só pode ler → 404 "Rascunho não encontrado para conferência." (R14); DOF conferida pelo autor sem encaminhamento aparece em `GET /documentos/conferidos` para os coordenadores (R14); admin → 403 em encaminhar, recolher, devolver, `devolver-conferido`, `GET /documentos/encaminhados` e `GET /documentos/coordenadores` ([contracts/permissoes-e-emissao.md](contracts/permissoes-e-emissao.md) §5)
- [X] T030 [P] Em `tests/fundacao.test.ts` (trechos do admin citados em plan.md como `:2509-4032`), inverter os casos em que o admin escreve em documento para 403, um a um pela tabela de [contracts/permissoes-e-emissao.md](contracts/permissoes-e-emissao.md) §5 (inclui `PATCH /documentos/:id`, `/blocos`, `/processo`, `POST /confirmar-inicio`, `PATCH /dtc/:id`), e, ao lado de cada 403, um caso de leitura do admin que continua 200 (plan.md "Riscos": não tirar a consulta junto com a escrita); confirmações de início antigas feitas por admin continuam legíveis (`apps/api/src/documentos/consulta-dof.ts:118`)
- [X] T031 [P] Em `tests/interface-rascunhos.test.ts` e `tests/interface-dtc.test.ts`, provar: o admin abre DOF e DTC só para leitura, sem Editar, Conferir, Emitir, Devolver nem Encaminhar (US3 cena 7, SC-007); o coordenador vê "Emitir agora" no próprio rascunho, e o analista não (matriz da fatia 2); o analista vê "Conferir" no próprio documento, DOF e DTC, e não em documento de outro autor; "Emitir agora" abre um diálogo próprio com o resumo do documento (tipo, servidor, matrícula e vínculo, situação) e o rótulo da ação, nunca `window.confirm`, e Esc fecha sem emitir (FR-031, FR-034); a criação da DOF não tem campo de motivo; a emissão mostra, conforme `conferencia`, "Conferida por X em dd/mm/aaaa", "Conferida pelo autor em dd/mm/aaaa" ou "Emitida sem conferência" ([contracts/permissoes-e-emissao.md](contracts/permissoes-e-emissao.md) §6)
- [X] T032 [P] Em `tests/visual/fixtures.ts` e `tests/visual/cenarios.ts`, trocar a fonte da matriz para `@sisdoc/contratos` e montar as flags `acoes` de cada item da lista com a mesma regra da API ([contracts/listas-documentos.md](contracts/listas-documentos.md) §1); acrescentar cenário do admin abrindo uma DOF (só leitura) (FR-035, SC-007)

#### Implementação da fatia 2

- [X] T033 Criar `packages/contratos/src/permissoes.ts` *(NOVO)* com `matrizPermissoes`, `Acao`, `ACOES`, `papeisPermitidos(acao)` e `perfilPermiteAcao(papel, acao)` nos valores da fatia 2 ([contracts/permissoes-e-emissao.md](contracts/permissoes-e-emissao.md) §1), exportar em `packages/contratos/src/index.ts` e fazer `apps/api/src/seguranca/permissoes.ts` reexportar desse arquivo; faz passar T025
- [X] T034 [P] Atualizar os contratos: `packages/contratos/src/rascunho-dof.ts` (`criarRascunhoDofSchema` com `motivo`, `blocos` e `processo` opcionais, `:110-114`; `atualizarRascunhoDofSchema` com `motivo` obrigatório explícito, `:115-119`); `packages/contratos/src/emissao.ts` (`emitirDofSchema` `:15-18` com `provaRelatorio` e `revisaoConfirmada`; `situacaoEmissaoSchema` `:85-100` com os 4 campos derivados); `packages/contratos/src/dtc.ts` (`emitirDtcSchema` `:299-302` com `revisaoConfirmada`); `packages/contratos/src/lista-documentos.ts` (`acoes` por item) ([contracts/rascunho-dof-gravacao.md](contracts/rascunho-dof-gravacao.md) §1; [contracts/permissoes-e-emissao.md](contracts/permissoes-e-emissao.md) §3, §4, §6; [contracts/listas-documentos.md](contracts/listas-documentos.md) §1); faz passar T026
- [X] T035 Separar leitura de alteração em `linha()` de `apps/api/src/documentos/consulta-dof.ts` (`:155-200`) e `apps/api/src/documentos/consulta-dtc.ts`: com `bloquear: 'alteracao'`, o admin não tem acesso de terceiros; remover os bypasses do admin de `apps/api/src/documentos/rascunhos.ts` (`:136`, `:179`, `:761`, `:790`, `:812-813`, `:912`), `apps/api/src/documentos/lista-documentos.ts` (`:65`, `:80`) e `apps/api/src/documentos/interacoes.ts` (`:37`, `:55`), e fazer `GET /notificacoes/declaracoes` devolver zero nas filas para o admin ([contracts/permissoes-e-emissao.md](contracts/permissoes-e-emissao.md) §2; R1; FR-015a); faz passar T030 e parte de T028/T029
- [X] T036 Em `apps/api/src/documentos/rascunhos.ts` e `apps/api/src/documentos/escrita-dof.ts`: criação da DOF sem motivo (texto fixo cifrado "Criação do rascunho de DOF." em `ajuste_campo`, motivo informado gravado quando vier; decisão de "primeiro salvamento" do servidor, nunca do cliente), com `blocos` e `processo` gravados na mesma transação da criação; o analista confere só a própria DOF: o autor continua aceito (sem o 409 previsto antes) e, para o analista, a conferência exige `criado_por` = sessão, mesmo em rascunho que ele possa ler (outro autor → 404); `GET /documentos/conferidos` inclui, para coordenadores, a DOF conferida pelo autor sem encaminhamento (`:171-177`) ([contracts/rascunho-dof-gravacao.md](contracts/rascunho-dof-gravacao.md) §1; R5, R14; FR-011); faz passar T029
- [X] T037 Em `apps/api/src/documentos/emissao-dof.ts` e `apps/api/src/documentos/emissoes.controller.ts`: emissão direta da DOF — em `rascunho`, exigir `provaRelatorio` (a da pré-conferência, `GET /documentos/:id/preconferencia`) e `revisaoConfirmada`; numa transação gravar `conferencia_dof` com `conferido_por` = emitente, passar a `conferido`, gravar `emissao` e `emissao_aprovacao` e passar a `emitido`; 409 com encaminhamento aberto; idempotência pela `Idempotency-Key` com `revisao + 1` na resposta e no snapshot; auditoria `dof_emitida` com `detalhes.direta = true`; os inserts não informam `conferido_em` nem `emitido_em` (ficam os padrões das colunas, base da regra do "mesmo ato", §6); snapshot **sem mudança** ([contracts/permissoes-e-emissao.md](contracts/permissoes-e-emissao.md) §3, §7; R2; P5, P6)
- [X] T038 Em `apps/api/src/documentos/emissoes.ts`, acrescentar a `situacaoEmissao` (resposta de emitir e `GET /emissoes/:id`) `autorNome`, `conferencia`, `conferidoPorNome` e `conferidoEm`, derivados na leitura de `documento.criado_por`, `conferido_por`, `conferido_em`, `emissao.emitido_por`, `emitido_em` e `seguranca.usuario` pela regra literal (`coordenador` se `conferido_por ≠ criado_por`; senão `sem_conferencia` se `conferido_em >= emitido_em`; senão `autor`); nada gravado de novo (princípio III) ([contracts/permissoes-e-emissao.md](contracts/permissoes-e-emissao.md) §6; FR-015b); com T037 faz passar T027
- [X] T039 Em `apps/api/src/documentos/dtcs.ts` e `apps/api/src/documentos/dtcs.controller.ts`: emissão direta da DTC (conferência com a `provaFonte` e o `registrarAjustes` de `:363-404`, depois emissão, numa transação; `dtc_emitida` com `detalhes.direta`), admin 403 em toda escrita, analista confere só a própria DTC (outro autor → 404), inserts sem `conferido_em` nem `emitido_em` explícitos ([contracts/permissoes-e-emissao.md](contracts/permissoes-e-emissao.md) §2, §4, §5); faz passar T028
- [X] T040 Em `apps/api/src/documentos/lista-documentos.ts` (`GET /documentos/lista`) e `apps/api/src/documentos/dtcs.ts` (`GET /dtc`, `:188-215`), devolver `acoes` por item = matriz (`perfilPermiteAcao`) **e** regra de linha; para o admin, todas `false` e `somenteLeitura = true` ([contracts/listas-documentos.md](contracts/listas-documentos.md) §1–§2)
- [X] T041 Na web, decidir os botões pela matriz única e pelas flags `acoes`, sem papéis fixos no código: `apps/web/src/aplicacao/app.tsx` (`:191-194`), `apps/web/src/documentos/lista-documentos.tsx` (`:52`, `:133`, `:146`, `:181`, `:214`, `:221`), `apps/web/src/dtc/documento.tsx` (`:62`, `:102`), `apps/web/src/dof/conferidos-dof.tsx` (`:14`, `:149`); o admin vê os documentos só para leitura ([contracts/permissoes-e-emissao.md](contracts/permissoes-e-emissao.md) §1; FR-035)
- [X] T042 Na web, "Emitir agora" para quem a matriz e as flags permitem (coordenador no próprio documento, nesta fatia): DOF em `apps/web/src/dof/preconferencia-dof.tsx` e `apps/web/src/infraestrutura/dof.api.ts` (`GET /documentos/:id/preconferencia` → `POST /documentos/:id/emitir` com `provaRelatorio` e `revisaoConfirmada`), DTC em `apps/web/src/dtc/documento.tsx` e `apps/web/src/infraestrutura/dtc.api.ts`; "Emitir agora" confirmado num diálogo próprio com o resumo do documento, sobre `<dialog>`/`showModal` no padrão de `apps/web/src/administracao/usuarios.tsx:51-65` (o `<DialogoConfirmacao>` só nasce na fatia 4, e T083 troca este diálogo por ele) (FR-031); "Conferir" no próprio documento para o analista, pelas flags `acoes.conferir`; linha por `conferencia` ("Conferida por X em dd/mm/aaaa", "Conferida pelo autor em dd/mm/aaaa" ou "Emitida sem conferência") em `apps/web/src/documentos/emissao.tsx`; criação da DOF sem campo de motivo em `apps/web/src/dof/calculo-dof.tsx` e `apps/web/src/dof/use-editor-dof.ts`; faz passar T031
- [X] T043 Rodar `npm run test:visual` com T032, revisar as capturas (admin só leitura; "Emitir agora" do coordenador) e regerar `tests/visual/baseline.json`
- [ ] T044 Implantação da fatia 2: PR próprio, CI verde em Windows e Linux, merge e atualização da Produção pelo procedimento normal ([docs/INSTALACAO.md](../../docs/INSTALACAO.md) §8), feita pelo responsável. Pronto quando: nenhuma rota de escrita de documento aceita o admin; a tela do admin não mostra Conferir, Emitir nem Devolver; toda emissão nova mostra a conferência literal (pelo autor, por coordenador ou sem conferência); o analista confere a própria DOF; a DOF nasce sem motivo, com o registro "criação do rascunho"

**Notas de execução da fatia 2 (28/11/2026)** — divergências entre o texto das tarefas e o código ou a
decisão vigente, resolvidas pela decisão vigente:

- T025: a identidade do objeto reexportado é comparada com o `@sisdoc/contratos` que a API compilada carrega
  (`createRequire` a partir de `apps/api/dist`), porque o vitest carrega `packages/contratos/dist` como outro módulo.
- T027: `prepararConferida` perdeu o ramo do admin; o início ajustado passa a ser confirmado pelo próprio autor,
  e os casos de exclusão e de ajustes de cadastro emitem pelo coordenador. `POST /documentos/:id/conferir`
  continua respondendo 201 (código atual) e `POST /dtc/:id/conferir` continua com 200 (`@HttpCode(200)`); o contrato §5
  foi corrigido para registrar esses códigos, sem mudar as rotas.
- T030: os trechos do admin citados (`fundacao.test.ts:2509-4032`) já não tinham escrita do admin no código
  atual; os 403 de `PATCH /documentos/:id`, `/blocos`, `/processo`, `POST /confirmar-inicio` e `PATCH /dtc/:id`
  foram acrescentados, cada um com a leitura do admin ao lado, e a confirmação antiga feita por admin continua legível.
- T035: `GET /documentos/:id/previa-conferida` e `/dados-previa-conferida` passaram de `conferir` para
  `consultar_documentos` (a regra de linha continua no serviço), para não tirar do admin a consulta da DOF conferida
  (plan.md "Riscos"). Na lista, o admin continua vendo tudo, sempre com `somenteLeitura = true` e todas as `acoes`
  falsas. A confirmação do início passou a ser só do autor ("Somente o autor do rascunho confirma o ajuste do início.").
- T036/R14: `linha()` ganhou `permitirConferidoPeloAutor` (leitura da prévia conferida e emissão pelo coordenador);
  `devolver-conferido` não foi ampliado, porque o banco só aceita o coordenador autor ou destinatário até a fatia 3.
- T037/T039: na emissão direta, toda recusa possível (pendências, processo, fonte, aprovação, encaminhamento) é
  verificada antes de gravar a conferência do emitente; uma recusa depois dela desfaz a transação inteira, para que
  nenhum documento fique conferido sem emissão. A emissão direta da DTC aceita só o rascunho do próprio emitente.
- T040: `GET /dtc` também devolve `acoes` por item (`paginaDtcSchema`), como pede o contrato §2.
- T042: o diálogo de "Emitir agora" é um componente único, `apps/web/src/compartilhado/dialogo-emitir-agora.tsx`,
  usado pela DOF e pela DTC (T083 o troca pelo `<DialogoConfirmacao>`). Na DOF aberta pela ficha do servidor
  (documento novo, sem item de lista), "Emitir agora" não é oferecido nesta fatia.
- Revisão da fatia 2 (28/11/2026): as recusas do passo de conferência na emissão direta falam de emitir
  ("antes de emitir", "impedem a emissão"); a matriz congela também cada lista de perfis; a cópia de emitidos e
  `podeCopiar` deixaram o desvio fixo do admin e usam `historico_terceiros` (e `criar_rascunho`, que a guarda já
  exige); as flags de Conferir e Devolver da DOF negam quando ausentes; o diálogo de "Emitir agora" abre com o foco em
  "Cancelar" e a tela de sucesso (DOF e DTC) leva o foco ao título; com "Emitir agora" oferecido, a verificação da
  DOF não diz que "não autoriza emissão"; "Conferindo..." só aparece na conferência; na DTC, "Conferir" vem antes de
  "Emitir agora"; o texto da conferência decide pela indicação, com a data opcional; a navegação da Administração usa
  a matriz (`gerenciar_usuarios`, `administrar_importacao`, `administrar_sincronizacao`, `consultar_auditoria`); a
  guarda do admin na auditoria visual inclui painéis ocultos e o `<summary>` "Emitir em lote". A premissa de relógio
  da regra do "mesmo ato" ficou registrada em research R2 (sem mudança de banco nesta fatia).
- T037/T039: uma recusa depois de gravar a conferência na emissão direta (DOF e DTC) lança
  `FalhaComDesfazimento` (resultado-transacao.ts): a transação é desfeita e o operador recebe 409 com a mensagem
  da recusa, não um erro interno (coberto em tests/resultado-transacao.test.ts).
- T031/T043: o admin abre a DOF só para leitura; os controles de edição de blocos, processo e início continuam
  visíveis, porém desabilitados. Nas capturas, os editores de DTC e a emissão em lote deixaram de ter o admin
  (ele não edita nem emite), e entraram `dof-admin-leitura` e `dof-emitir-agora`; a auditoria visual passou a
  recusar Conferir, Emitir, Devolver, Encaminhar e Editar rascunho em qualquer captura do admin.

**Checkpoint**: matriz única em vigor na API, na web e nas fixtures; emissão direta e registro
da conferência funcionando; histórias podem começar.

---

## Phase 3: User Story 3 — Analista emite; DTC com encaminhamento (fatia 3; muda o `esquema.sql`) (P1)

**Goal**: o analista emite o próprio documento (US3 cena 6, FR-015a resto) e a DTC ganha
encaminhamento ao coordenador (US4 cena 3, FR-013 parte), pelo pacote decidido em 27/11/2026
([contracts/bloqueio-banco.md](contracts/bloqueio-banco.md), com os dois itens opcionais).
**Exceção explícita ao SC-010**: a Produção recebe o esquema novo pelo `npm run recriar-banco`,
**antes da primeira carga real** de servidores.

**Independent Test**: num cluster descartável, analista autor emite direto ("Emitida sem
conferência"), analista não autor recebe 404 e o banco recusa com `23514`; DTC encaminhada a um
coordenador aparece em "Encaminhadas", pode ser retirada, e a alteração de cargo com
encaminhamento aberto é recusada; o ensaio `tests/troca-producao.test.ts` passa com o esquema
novo.

### Tests for User Story 3 (fatia 3) ⚠️ escrever primeiro; devem falhar

- [X] T045 [US3] Em `tests/fundacao.test.ts`, caso "protege os estados do documento, períodos e registros imutáveis" (`:847-1016`), acrescentar os testes de gatilho da emissão: a trigger `emissao_aprovacao_valida` (`esquema.sql:2686`) roda no `INSERT` em `documentos.emissao_aprovacao` e confere o `emitido_por` da `documentos.emissao` ligada; pelo papel do aplicativo, o `INSERT` em `emissao_aprovacao` para uma emissão cujo emitente é o **analista autor** do documento é aceito; com analista **não autor** falha com `23514`; com emitente **admin** falha com `23514` (D1); emissões antigas não são revalidadas (a trigger só roda no `INSERT`) ([contracts/bloqueio-banco.md](contracts/bloqueio-banco.md) item 1; research.md R3). Deve falhar com o `esquema.sql` atual (`:756-758`)
- [X] T046 [US4] No mesmo caso de `tests/fundacao.test.ts`, acrescentar: `INSERT` em `documentos.encaminhamento_dof` para documento DTC em rascunho é aceito; para documento sem tipo é recusado; admin não encaminha nem encerra encaminhamento; `INSERT`, `UPDATE` e `DELETE` em `documentos.documento_cargo_comissionado` com encaminhamento aberto são recusados pela trigger `cargo_encaminhado` ([contracts/bloqueio-banco.md](contracts/bloqueio-banco.md) itens 2 e 3; R4). Deve falhar hoje (`:778` recusa DTC; não há trigger em cargos)
- [X] T047 [US3] No mesmo caso de `tests/fundacao.test.ts`, acrescentar os itens opcionais: qualquer coordenador ativo devolve uma DOF conferida (`validar_devolucao_conferido_dof`, `:613-620`), como na DTC; o admin é recusado em `validar_conferencia_dof` (`:548`), `validar_conferencia_dtc` (`:588`), `validar_devolucao_conferido_dof` (`:615`) e `validar_devolucao_conferido_dtc` (`:648`) ([contracts/bloqueio-banco.md](contracts/bloqueio-banco.md), "Opcional"; R14)
- [X] T048 [P] [US4] Em `tests/esquema-baseline.test.ts`, acrescentar um caso que confere a existência da trigger `cargo_encaminhado` em `documentos.documento_cargo_comissionado` e manter os casos atuais verdes (nenhuma tabela, coluna, tipo ou obrigatoriedade muda; plan.md "Restrições de modelagem")
- [X] T049 [P] [US3] Em `tests/permissoes.test.ts`, mudar a expectativa de `emitir` para [analista, coordenador] ([contracts/permissoes-e-emissao.md](contracts/permissoes-e-emissao.md) §1, coluna "Fatia 3")
- [X] T050 [US3] Em `tests/emissao.test.ts` (`:393-395`), trocar a recusa do analista por: analista autor emite o próprio rascunho direto (200, `conferencia = 'sem_conferencia'`, "Emitida sem conferência", emitente = autor); analista autor que conferiu antes (`POST /documentos/:id/conferir`) e emite depois → 200, `conferencia = 'autor'` ("Conferida pelo autor em dd/mm/aaaa"); analista não autor → 404 "Documento não encontrado." (US3 cena 6; [contracts/permissoes-e-emissao.md](contracts/permissoes-e-emissao.md) §2, §8; quickstart roteiro 3, última linha)
- [X] T051 [US3] Em `tests/dtc.test.ts` (`:582-584`), a mesma troca para a DTC: analista autor emite direto (200, `conferencia = 'sem_conferencia'`) ou depois de conferir a própria DTC (200, `conferencia = 'autor'`); não autor → 404
- [X] T052 [US4] Em `tests/dtc.test.ts`, acrescentar o encaminhamento da DTC ([contracts/dtc-encaminhamento-e-devolucao.md](contracts/dtc-encaminhamento-e-devolucao.md) §4): `POST /dtc/:id/encaminhar` só pelo autor, em rascunho, destinatário coordenador ativo diferente do autor, um encaminhamento ativo por documento, auditoria `dtc_encaminhada` com `detalhes.destinatarioId`; `POST /dtc/:id/recolher` pelo autor ou quem encaminhou, com motivo (`dtc_encaminhamento_recolhido`); `POST /dtc/:id/devolver-encaminhamento` só pelo destinatário (`dtc_encaminhamento_devolvido`); `conferir` e `emitir` aceitam o destinatário; autor emitindo com encaminhamento aberto → 409 "Retire o encaminhamento antes de emitir."; `PATCH /dtc/:id` com encaminhamento aberto → 409 "Documento encaminhado: retire o encaminhamento para alterar."; admin → 403 em todas; `GET /documentos/encaminhados` e as contagens passam a incluir DTC
- [X] T053 [P] [US4] Em `tests/contratos.test.ts`, provar que `encaminharDocumentoSchema` e `recolherDocumentoSchema` existem e que `encaminharRascunhoDofSchema` e `recolherRascunhoDofSchema` continuam como alias ([contracts/dtc-encaminhamento-e-devolucao.md](contracts/dtc-encaminhamento-e-devolucao.md) §4, "Contratos")
- [X] T054 [P] [US3] Em `tests/encaminhamento-dof.test.ts`, acrescentar: qualquer coordenador ativo devolve a DOF conferida pelo autor sem encaminhamento (item opcional; R14) e os casos atuais continuam verdes com os nomes neutros
- [X] T055 [P] [US3] Em `tests/interface-rascunhos.test.ts`, provar que "Emitir agora" aparece para o analista no próprio rascunho só porque a matriz mudou (sem mudança de tela) e não aparece em documento de outro autor (plan.md "Fatias de entrega": a web segue a matriz e as flags)
- [X] T056 [P] [US4] Em `tests/interface-dtc.test.ts`, provar que a lista de DTCs volta a ter a aba Encaminhadas e que a DTC oferece "Enviar para conferência" (escolha do coordenador) e "Retirar encaminhamento" ao autor (FR-013 para a DTC; US4 cena 3)
- [X] T057 [P] [US3] Confirmar que `tests/troca-producao.test.ts` roda (exige PostgreSQL 16 completo em `SISDOC_PG_BIN`) e acrescentar ao cenário "roteiro completo" a verificação de que o banco recriado tem a trigger `cargo_encaminhado` e a função `documentos.validar_emissao_aprovacao` com a regra do analista autor (por `pg_get_functiondef`), para que o ensaio prove que o `recriar-banco` entrega o esquema novo. Deve falhar antes de T058–T060

### Implementation for User Story 3 (fatia 3)

- [X] T058 [US3] Em `apps/api/src/esquema/esquema.sql`, trocar o corpo de `documentos.validar_emissao_aprovacao()` (`:741-766`): o `SELECT ... INTO dados` passa a trazer `d.criado_por AS autor`, e a condição do emitente vira `u.ativo AND (u.papel = 'coordenador' OR (u.papel = 'analista' AND u.id = dados.autor))`, sem o admin ([contracts/bloqueio-banco.md](contracts/bloqueio-banco.md) item 1; research.md R3); faz passar T045
- [X] T059 [US4] Em `apps/api/src/esquema/esquema.sql`, trocar `documentos.validar_encaminhamento_dof()` (`:771-818`): `tipo_documento IS NULL` recusa (no lugar de `IS DISTINCT FROM 'DOF'`, `:778`) e o admin sai de `:782-786` e `:794-804`; criar a trigger `cargo_encaminhado` `BEFORE INSERT OR UPDATE OR DELETE ON documentos.documento_cargo_comissionado ... EXECUTE FUNCTION documentos.proteger_filho_encaminhado()`, com o GRANT/propriedade iguais às de bloco (`:2469`) e período (`:2770`) ([contracts/bloqueio-banco.md](contracts/bloqueio-banco.md) itens 2 e 3; R4); faz passar T046 e T048
- [X] T060 [US3] Em `apps/api/src/esquema/esquema.sql`, aplicar os itens opcionais: `validar_devolucao_conferido_dof` (`:613-620`) aceita qualquer coordenador ativo; tirar o admin de `validar_conferencia_dof` (`:548`), `validar_conferencia_dtc` (`:588`), `validar_devolucao_conferido_dof` (`:615`) e `validar_devolucao_conferido_dtc` (`:648`) ([contracts/bloqueio-banco.md](contracts/bloqueio-banco.md), "Opcional"); faz passar T047
- [X] T061 [US3] Conferir `specs/000-baseline/data-model.md` contra o `esquema.sql` novo: o dicionário não muda (nenhuma tabela, coluna, tipo, tamanho ou obrigatoriedade) e a seção "Esquemas mantidos" descreve `documentos` só como "estrutura mantida", sem as funções alteradas; se algum trecho citar regra de emissão, encaminhamento, conferência ou devolução que mudou, atualizá-lo no mesmo PR (constituição, restrição de modelagem); senão, registrar no PR "dicionário sem alteração". `tests/esquema-baseline.test.ts` verde
- [X] T062 [US3] Em `packages/contratos/src/permissoes.ts`, `emitir` = [analista, coordenador]; em `apps/api/src/documentos/emissao-dof.ts` e `apps/api/src/documentos/dtcs.ts`, a regra de linha do analista: emite só o próprio documento (outro autor → 404) ([contracts/permissoes-e-emissao.md](contracts/permissoes-e-emissao.md) §1, §2); faz passar T049, T050 e T051
- [X] T063 [P] [US4] Em `packages/contratos/src/rascunho-dof.ts`, reexportar `encaminharRascunhoDofSchema` e `recolherRascunhoDofSchema` (`:53-61`) com os nomes neutros `encaminharDocumentoSchema` e `recolherDocumentoSchema`, mantendo os antigos como alias; faz passar T053
- [X] T064 [US4] Em `apps/api/src/documentos/dtcs.ts` e `apps/api/src/documentos/dtcs.controller.ts`, implementar `POST /dtc/:id/encaminhar`, `/recolher` e `/devolver-encaminhamento` reaproveitando `documentos.encaminhamento_dof` e as regras da DOF (`apps/api/src/documentos/rascunhos.ts:805-940`); `conferir` e `emitir` aceitam o destinatário; `PATCH /dtc/:id` recusa com encaminhamento aberto ([contracts/dtc-encaminhamento-e-devolucao.md](contracts/dtc-encaminhamento-e-devolucao.md) §4)
- [X] T065 [US4] Tirar o filtro `d.tipo = 'DOF'` de `GET /documentos/encaminhados` (`apps/api/src/documentos/rascunhos.ts`), de `apps/api/src/documentos/lista-documentos.ts` (`:32-35`) e de `apps/api/src/documentos/interacoes.ts` (`:26-37`) ([contracts/dtc-encaminhamento-e-devolucao.md](contracts/dtc-encaminhamento-e-devolucao.md) §4, "Listas e contadores"); com T064 faz passar T052 e T054
- [X] T066 [US4] Na web: devolver a aba Encaminhadas da DTC em `apps/web/src/documentos/lista-documentos.tsx`; "Enviar para conferência" (com escolha do coordenador, reaproveitando `apps/web/src/dof/encaminhamento-dof.tsx`) e "Retirar encaminhamento" em `apps/web/src/dtc/documento.tsx`; chamadas em `apps/web/src/infraestrutura/dtc.api.ts`; faz passar T056. "Emitir agora" do analista aparece pela matriz, sem mudança de tela (T055)
- [X] T067 [US4] Acrescentar o cenário visual "DTC encaminhada" em `tests/visual/cenarios.ts` e `tests/visual/fixtures.ts`, rodar `npm run test:visual` e regerar `tests/visual/baseline.json`
- [X] T068 [US3] Rodar o ensaio `tests/troca-producao.test.ts` com o esquema novo num ambiente descartável (com `SISDOC_PG_BIN` apontando para um PostgreSQL 16 completo) e confirmar verde: backup restaurável, banco novo vazio, usuários com as senhas de antes e esquema novo presente (T057); anotar tempos no PR, sem dado pessoal
- [X] T069 [US3] Acrescentar em `docs/OPERACAO.md`, seção "Troca do banco da Produção (`npm run recriar-banco`)", um parágrafo da troca da fatia 3 da 002: motivo (analista emite; DTC encaminhada), pré-condição de que a Produção ainda **não tem servidores nem documentos** (nenhuma carga real), o que se perde (auditoria e registro das aprovações de modelo) e o passo de refazer as aprovações; aviso aos operadores sobre o que muda nas telas
- [X] T070 [US3] PR da fatia 3 com o `esquema.sql`, a API, a web e os testes; CI verde em Windows e Linux; **o ensaio `tests/troca-producao.test.ts` com o esquema novo verde é obrigatório para o merge** (T057, T068): no CI, se o runner tiver PostgreSQL 16 completo, ou numa execução local com o resultado anotado no PR (comando, data, tempos, sem dado pessoal); sem ensaio verde, não há merge; merge em `main`. **Não** implantar pelo procedimento normal: esta fatia só vai à Produção pelas tarefas T071 a T074

#### Implantação da fatia 3 (Produção pelo `recriar-banco`; precede a primeira carga real)

- [X] T071 [US3] **(a) Autorização**: obter do responsável, **no momento da troca**, autorização explícita para recriar o banco da Produção, confirmando com ele que o banco ainda não recebeu nenhuma carga real (sem servidores nem documentos). Se já houver carga, **parar** e pedir nova decisão (plan.md "Riscos": o `recriar-banco` esvazia o banco). Registrar data, hora e quem autorizou
- [X] T072 [US3] **(b) Troca**: com a autorização de T071, executar `npm run recriar-banco` no checkout de Produção `C:\SisDoc`, com o `main` que contém a fatia 3, seguindo `docs/OPERACAO.md`, seção "Troca do banco da Produção" (antes, durante, depois e reversão; backup verificado; usuários preservados). **Esta tarefa precede a primeira carga real de servidores na Produção**: nenhuma importação real (arquivo ou pull) roda antes dela
- [ ] T073 [US3] **(c) Aprovações de modelo**: o responsável refaz, no banco recriado, o registro das aprovações formais com `npm run aprovar-modelo -- DOF`, `npm run aprovar-modelo -- DTC_IPAM`, `npm run aprovar-modelo -- DTC_COMISSIONADO` e `npm run aprovar-modelo -- DTC_INSS`, citando a decisão de 25/11/2026 (`docs/decisoes/emissao-pdf-e-modelos.md#aprovacao-formal`); depois, `npm run verificar-instalacao` não mostra tipo pendente
- [X] T074 [US3] **(d) Registro**: registrar o resultado em `specs/002-telas-operador/implantacao-fatia3.md` *(NOVO)*: autorização (T071), commit implantado, duração da indisponibilidade, health, login dos usuários, 0 servidores, presença da trigger `cargo_encaminhado`, as 4 aprovações refeitas, local do backup; sem dado pessoal. Pronto quando: o analista emite o próprio documento com "sem conferência" (US3 cena 6) e a DTC vai à fila do coordenador escolhido e pode ser retirada (US4 cena 3)

**Notas de execução da fatia 3 (29/11/2026)** — divergências entre o texto das tarefas e o código ou a
decisão vigente, e decisões tomadas onde a spec não cobria (sempre a opção com menos permissão):

- T045–T047: os testes de gatilho ficaram num `describe` próprio ("gatilhos da fatia 3") dentro do mesmo bloco
  de `tests/fundacao.test.ts`, logo depois do caso "protege os estados do documento", cada um numa transação
  desfeita, para que uma falha aponte o gatilho. Rodam com o papel proprietário, porque os gatilhos não
  dependem do papel; o caminho pelo papel do aplicativo fica coberto pelos testes de API (`emissao.test.ts`,
  `dtc.test.ts`). "Documento sem tipo" é provado com `documento_id` inexistente (a trigger roda antes da FK).
- T059: as mensagens do banco mudaram com a regra ("Encaminhamento requer documento em rascunho.",
  "Encaminhamento exige o autor do documento.", "Destinatário deve ser coordenador ativo.", "... pelo autor ou
  pelo destinatário."); nenhum código ou teste dependia das antigas. Nenhuma tabela, coluna, tipo ou
  obrigatoriedade mudou; T061: `specs/000-baseline/data-model.md` descreve `documentos` só como "estrutura
  mantida" e não cita as regras alteradas — **dicionário sem alteração**.
- T050/T051/T062: fora do escopo de linha, a emissão (DOF e DTC) responde 404 "Documento não encontrado." (antes
  "DOF/DTC conferida não encontrada para emissão.", que nenhum teste fixava). O caso antigo de
  `emissao.test.ts` ("emite DOF com mais de 41 anos") que esperava 403 do analista autor de uma DOF encaminhada e
  conferida passou a esperar 404 do analista que não é o autor: pelo contrato §2 o autor analista emite o próprio
  documento conferido por um coordenador.
- T052/T064 — decisões não cobertas pela spec (menos permissão): com encaminhamento aberto, a DTC só é
  conferida, devolvida (inclusive a conferida) ou emitida pelo **destinatário**; outro coordenador recebe 404; o
  autor recebe 409 "Retire o encaminhamento antes de conferir." / "... de emitir." (na DTC conferida com
  encaminhamento aberto, em que não há o que retirar: "A DTC encaminhada e conferida é emitida pelo coordenador
  destinatário."). **Revisto em 29/11/2026** (spec, Clarifications): conferida pelo destinatário, o autor também
  emite a DTC, como na DOF; a mensagem acima saiu do código e a assimetria abaixo deixou de existir. A devolução da DTC conferida encerra o encaminhamento com o mesmo motivo, como a DOF. As
  rotas novas da DTC respondem 200 (`@HttpCode(200)`, como as demais da DTC) e devolvem o `DocumentoDtc`.
  **Assimetria registrada** (resolvida em 29/11/2026, PR #7): na DOF, o autor coordenador ainda emite a DOF
  conferida pelo destinatário com o encaminhamento aberto (regra da fatia 2, não alterada aqui).
- Contratos: `documentoDtcSchema` ganhou `encaminhamento` (mesma forma do da DOF, `encaminhamentoDocumentoSchema`),
  necessário para a tela mostrar "Retirar encaminhamento"; os itens de `GET /documentos/encaminhados` ganharam
  `tipo`, porque a fila passou a misturar DOF e DTC (o teste de contrato da fila ganhou `tipo: 'DOF'`).
- T054/R14: `devolver-conferido` da DOF passou a alcançar, para qualquer coordenador ativo, a DOF conferida pelo
  próprio autor sem encaminhamento aberto (`linha()` com `permitirConferidoPeloAutor`); a flag `devolver` da
  lista segue a mesma regra.
- T066: o encaminhamento virou um componente único, `apps/web/src/compartilhado/encaminhamento-documento.tsx`;
  `EncaminhamentoDof` é só a DOF com os textos de antes (mesmos rótulos e ids). Na DTC, "Enviar para
  conferência" abre a escolha do coordenador e o mesmo rótulo confirma o envio; a retirada pede "Motivo da
  retirada". A tela decide quem é o autor pelas flags do item (`retirarEncaminhamento`, ou `emitir` sem
  `devolver`), sem papel fixo. O destinatário ganhou "Devolver ao autor" (rota `devolver-encaminhamento`). O
  endereço `#/dtcs/encaminhadas` voltou a abrir a aba.
- T067: além do cenário `dtc-encaminhada` (autor analista e coordenador destinatário), a lista `dtcs-encaminhadas`
  voltou às capturas, e a guarda do admin na auditoria visual passou a recusar também "Enviar para conferência" e
  "Retirar encaminhamento".
- TDD: os testes "antes" rodaram com o `src` da origin/main (mudanças de código guardadas em `git stash` e build
  refeito); o teste de instalação da fundação roda `npm run setup`, que recompila o `src` do worktree.
- T057/T068: ensaio `tests/troca-producao.test.ts` verde com o esquema novo em 29/11/2026, com os binários de
  `C:\Program Files\PostgreSQL\16\bin` e cluster temporário próprio (porta livre, pasta temporária; serviços
  simulados): roteiro 4,3 s (indisponibilidade 0,7 s); reversão após o passo 5: 4,2 s (0,7 s); após o passo 7:
  4,7 s (1,2 s); volume sintético 0 MB.
- T070–T074 (PR, CI, troca da Produção, aprovações e registro) ficam com o responsável.

**Situação em 29/11/2026**: T070 (PR #6, CI verde, merge 9f9c6b49), T071 (autorização), T072 (troca feita
pelo responsável num terminal do servidor; log com os 9 passos) e T074 ([implantacao-fatia3.md](implantacao-fatia3.md))
concluídas. **T073 pendente**: as 4 aprovações de modelo ficam com o responsável. Decisão de 29/11 (spec,
Clarifications): com o encaminhamento aberto, o autor também emite a DOF ou a DTC conferida pelo destinatário.

**Checkpoint**: analista emite; DTC encaminhada; Produção no esquema novo, antes de qualquer
carga real.

---

## Phase 4: Transversal (pré-requisito de US1) — Textos, rótulos, estados e componentes (fatia 4)

**Goal**: glossário da auditoria (seção 6), nome da DOF igual ao do modelo aprovado (D7),
componentes únicos de estado, diálogo e paginação, as 7 confirmações irreversíveis e o
diálogo de "Emitir agora" (fatia 2) no diálogo próprio e os diálogos de usuários com a descrição
dos perfis tirada da matriz (FR-028, FR-030, FR-031, FR-033, FR-034; US8 cena 1). Sem mudança
na API. Os componentes transversais levam a etiqueta da história cuja tela os usa primeiro ou
que a tarefa altera.

**Independent Test**: nenhuma ação irreversível usa `window.confirm`; toda lista vazia,
carregando ou com erro mostra o componente único; as capturas mostram os textos do glossário
e o nome "Declaração de Ocorrências Funcionais";
editar usuário abre diálogo com a matrícula só para leitura.

### Tests for fatia 4 ⚠️ escrever primeiro; devem falhar

- [X] T075 [P] [US6] Criar `tests/interface-componentes.test.ts` *(NOVO)*, no padrão de `tests/interface-rascunhos.test.ts` (Vite preview + rotas simuladas): `<DialogoConfirmacao>` aberto por "Copiar como rascunho" em Histórico mostra título, resumo do objeto e rótulo da ação; Esc fecha; o foco volta ao botão de origem; nenhuma tecla única dispara a ação (FR-031, FR-034); o "Emitir agora" da DOF e da DTC (diálogo local de T042) passa a usar o mesmo `<DialogoConfirmacao>`, com o resumo do documento; e uma busca no código-fonte compilado (`apps/web/src`) prova que não sobra `window.confirm` nas 7 ações irreversíveis (research.md R12: `emissao-em-lote.tsx:91`, `historico.tsx:69`, `dtc/documento.tsx:106`, `dtc/editor.tsx:69`, `importacao.tsx:116, 205`, `sincronizacao.tsx:81`)
- [X] T076 [P] [US1] Em `tests/interface-busca-servidor.test.ts`, provar que os resultados usam `<EstadoConteudo>` (carregando com `role="status"`, erro com `role="alert"` e "Tentar de novo", vazio com frase e próxima ação) no lugar do conteúdo, e que `<Paginacao>` mostra "‹ Anterior · 51–100 · Próxima ›" e volta à página anterior pela pilha de cursores de `usePaginacaoCursor` (FR-030; R12)
- [X] T077 [P] [US8] Em `tests/interface-usuarios.test.ts`, provar: criar, editar e redefinir senha em diálogos; no diálogo de edição a matrícula aparece em destaque e só para leitura; desativar pede confirmação no `<DialogoConfirmacao>`; a descrição de cada perfil vem da matriz (texto de [data-model.md](data-model.md) §3, "Descrição dos perfis"); etiquetas "Inativo" e "Troca de senha pendente" (US8 cena 1; FR-028)
- [X] T078 [P] [US3] Em `tests/interface-rascunhos.test.ts`, provar os textos do glossário nas listas de DOF (situações no feminino: Rascunho, Encaminhada, Devolvida, Conferida, Emitida, Cancelada; "para conferir"), a legenda das siglas, os avisos unificados por situação, o estado "Emissão indisponível: modelo aguardando aprovação" antes da revisão e "PDF falhou; nova tentativa automática" na linha do documento emitido (FR-018, FR-033; auditoria seção 6; caso-limite "PDF que falhou", plan.md "Cobertura transversal")
- [X] T078a [US3] No mesmo `tests/interface-rascunhos.test.ts` (depois de T078, mesmo arquivo), provar que as telas que nomeiam a DOF por extenso usam "Declaração de Ocorrências Funcionais", igual ao modelo aprovado (D7, FR-033): o identificador do documento no editor (hoje `apps/web/src/dof/calculo-dof.tsx:25`), o cabeçalho da lista de DOFs, o diálogo de "Emitir agora" e "Documentos do servidor" na ficha; que o texto vem de uma constante única; e que nenhuma tela usa outro nome por extenso (por exemplo, "Ocupação Funcional"). A sigla "DOF" continua onde a tela é curta. Deve falhar nas telas que ainda usam só a sigla; o PDF não muda (T089)
- [X] T079 [P] [US4] Em `tests/interface-dtc.test.ts`, provar os rótulos de `ROTULOS_DTC` revisados pelo glossário e que a emissão e o descarte de alterações da DTC usam `<DialogoConfirmacao>` (FR-031, FR-033)
- [X] T080 [P] [US7] Em `tests/interface-cargas.test.ts`, provar os rótulos de `ROTULOS_COLUNAS_CARGA` do glossário ("importação", "atualização automática", "não gravada") e que gravar e desfazer carga e "Atualizar agora" usam `<DialogoConfirmacao>` com resumo (FR-031, FR-033)
- [X] T081 [P] [US1] Em `tests/interface-ajustes-visuais.test.ts`, provar a frase "Dados de dd/mm hh:mm" nas telas que mostram dados do cadastro e a faixa global só para sessão expirada ou sistema fora do ar (FR-030)

### Implementation for fatia 4

- [X] T082 [US1] Criar `apps/web/src/compartilhado/estado-conteudo.tsx` *(NOVO)* (`<EstadoConteudo>`) e `apps/web/src/compartilhado/paginacao.tsx` *(NOVO)* (`usePaginacaoCursor()` com pilha `[undefined, c1, c2, …]` e `<Paginacao>`), e aplicá-los nos resultados da busca (`apps/web/src/cadastro/servidores.tsx`) (R12; FR-030); faz passar T076
- [X] T083 [US6] Criar `apps/web/src/compartilhado/dialogo-confirmacao.tsx` *(NOVO)* com provedor e `confirmar({ titulo, resumo, rotuloAcao, perigo, motivo? }) => Promise`, sobre `<dialog>`/`showModal`, no padrão de `apps/web/src/administracao/usuarios.tsx:51-65, 233-238`, montado em `apps/web/src/aplicacao/app.tsx`; usar em `apps/web/src/documentos/historico.tsx:69` e trocar por ele o diálogo local de "Emitir agora" criado em T042 (`apps/web/src/dof/preconferencia-dof.tsx`, `apps/web/src/dtc/documento.tsx`), mantendo o resumo do documento (FR-031). A confirmação de saída (`app.tsx:57-58`) continua nativa (R12)
- [X] T084 [P] [US3] Trocar o `window.confirm` de `apps/web/src/documentos/emissao-em-lote.tsx:91` pelo `<DialogoConfirmacao>`; aplicar `<EstadoConteudo>`, `<Paginacao>`, situações no feminino, legenda das siglas e avisos unificados por situação (com o estado "modelo sem aprovação" de `apps/web/src/compartilhado/aviso-aprovacao-modelo.tsx` e "PDF falhou; nova tentativa automática") em `apps/web/src/documentos/lista-documentos.tsx` e `apps/web/src/dof/conferidos-dof.tsx`; faz passar T078
- [X] T084a [US3] Criar `apps/web/src/compartilhado/glossario.ts` *(NOVO)* com a constante `NOME_DOF = 'Declaração de Ocorrências Funcionais'` e usá-la em `apps/web/src/dof/calculo-dof.tsx:25`, no cabeçalho de `apps/web/src/documentos/lista-documentos.tsx` (depois de T084, mesmo arquivo), no diálogo de "Emitir agora" (`apps/web/src/dof/preconferencia-dof.tsx`) e em `apps/web/src/cadastro/documentos-servidor.tsx` (D7, FR-033); o subtítulo do menu usa a mesma constante na fatia 6 (T116); faz passar T078a
- [X] T085 [P] [US4] Trocar os `window.confirm` de `apps/web/src/dtc/documento.tsx:106` e `apps/web/src/dtc/editor.tsx:69` pelo `<DialogoConfirmacao>` e revisar `ROTULOS_DTC` (`packages/contratos/src/dtc.ts` e usos em `apps/web/src/dtc/`) pelo glossário; faz passar T079
- [X] T086 [P] [US7] Trocar os `window.confirm` de `apps/web/src/transferencia/importacao.tsx:116, 205` e `apps/web/src/transferencia/sincronizacao.tsx:81` pelo `<DialogoConfirmacao>` com os totais no resumo e revisar `ROTULOS_COLUNAS_CARGA` (`packages/contratos/src/rotulos-carga.ts`) pelo glossário; faz passar T080
- [X] T087 [P] [US8] Em `apps/web/src/administracao/usuarios.tsx`, criar, editar e redefinir senha em diálogos, com a descrição dos perfis gerada da matriz de `packages/contratos/src/permissoes.ts`, matrícula só leitura, confirmação ao desativar e etiquetas "Inativo" e "Troca de senha pendente" (FR-028); faz passar T077
- [X] T088 [US1] Aplicar "Dados de dd/mm hh:mm" (`apps/web/src/cadastro/detalhe.tsx`) e restringir a faixa global de `apps/web/src/aplicacao/app.tsx` a sessão expirada e sistema fora do ar; substituir os estados locais restantes de carregando/vazio/erro por `<EstadoConteudo>` nas demais telas (`apps/web/src/cadastro/`, `apps/web/src/documentos/`, `apps/web/src/administracao/auditoria.tsx`) (FR-030); faz passar T081; com T083 a T086, faz passar T075
- [X] T089 [US3] Confirmar que o PDF não mudou: `tests/modelos-oficiais.test.ts` e `tests/nome-pdf.test.ts` verdes sem alteração (princípio V; SC-010); conferir que os testes de texto exato afetados pelo glossário já foram reescritos em T075–T081 (antes da implementação; nenhuma expectativa ajustada depois para "passar") e que os papéis `status` e `alert` continuam (`tests/visual/cenarios.ts:7-11`)
- [X] T090 [US8] Rodar `npm run test:visual`, revisar as capturas com os textos do glossário e os diálogos novos e regerar `tests/visual/baseline.json`
- [ ] T091 [US8] Implantação da fatia 4: PR próprio, CI verde em Windows e Linux, merge e atualização da Produção pelo procedimento normal ([docs/INSTALACAO.md](../../docs/INSTALACAO.md) §8), feita pelo responsável. Pronto quando: nenhum `window.confirm` em ação irreversível; todo estado de lista usa o componente único; capturas com o glossário

**Notas de execução da fatia 4 (29/11/2026)** — divergências entre o texto das tarefas e o código ou a
decisão vigente, e decisões tomadas onde a spec não cobria (sempre a opção mais conservadora):

- TDD: os testes novos e os antigos de texto exato afetados pelo glossário foram escritos ou reescritos antes da
  implementação e rodaram contra o `src` da origin/main (`f4-antes-*.log`: 18 falhas no primeiro grupo, com
  `interface-usuarios` sem carregar porque `administracao/perfis.ts` não existia, e 13 no segundo). Na primeira
  execução depois da implementação apareceram três expectativas antigas que o glossário ou FR-030 também mudam e
  que tinham escapado da busca: "Nova DTC Comissionado/INSS" (`interface-ajustes-visuais.test.ts`), "Tentar de novo"
  no lugar de "Tentar carregar documentos novamente" e a espera da área de paginação (`state: 'attached'`, porque a
  lista vazia não mostra paginação) em `interface-rascunhos.test.ts`; foram reescritas pelo texto da spec, não pelo
  comportamento obtido. Dois erros dos próprios testes novos foram corrigidos (rota com consulta em T078a; ordem da
  fixture em T080), e "Vigência da tabela" (tabela de vencimentos, termo do domínio) saiu da verificação de termos
  de sistema de `ROTULOS_COLUNAS_CARGA`.
- T075/T083: `<DialogoConfirmacao>` = `ProvedorConfirmacao` (montado em `app.tsx`) + `useConfirmacao()`;
  `confirmar({ titulo, resumo, rotuloAcao, perigo?, descricao?, motivo? })` resolve `true`/`false` (com `motivo`, o
  texto digitado ou `null`). Foco inicial em "Cancelar"; Esc recusa; o foco volta ao controle de origem; um pedido
  novo recusa o anterior; se a tela que pediu sair (Voltar/Avançar, troca de tela, sessão expirada), o pedido aberto
  é recusado, para que a ação nunca rode sobre uma tela que já não está à vista. O diálogo local da fatia 2 (`dialogo-emitir-agora.tsx`) saiu; o "Emitir agora" da DOF e da
  DTC usa o diálogo único com o mesmo resumo (Documento, Servidor, Matrícula e vínculo, Situação). "Copiar como
  rascunho" confirma com "Criar rascunho". Além das 7 confirmações de R12, a emissão da DOF conferida ("Emitir DOF")
  e da DTC conferida ("Emitir DTC IPAM/Comissionado/INSS", antes "Emitir PDF", que já usava `window.confirm`) confirmam no diálogo (FR-031: "Isso vale para
  emitir"); o teste antigo da conferência literal passou a confirmar no diálogo. A confirmação de saída continua
  nativa e síncrona (R12).
- T076/T082: `<EstadoConteudo>` (carregando com esqueleto e `role="status"`; erro com `role="alert"`, o que falhou,
  "Nenhum dado foi alterado", a quem recorrer, e "Tentar de novo" fora do alerta; vazio com frase e próxima ação);
  `usePaginacaoCursor()` e `<Paginacao>` ("‹ Anterior · 51–100 [de N] · Próxima ›"; o total só onde a API o devolve,
  como nas listas de DOFs e DTCs, que são paginadas por número). A falha ao carregar uma lista fica no estado da tela;
  só a sessão expirada segue para o tratamento global (`falhaDaLista`). Durante erro ou carregamento, paginação e
  "Atualizar resultados" somem; na lista vazia, a paginação só aparece fora da primeira página.
- T077/T087: a descrição dos perfis fica em `administracao/perfis.ts`, com cada trecho condicionado a uma ação da
  matriz (texto de data-model §3, sem a anotação "(com B1)"). Criar, editar e redefinir senha em diálogos; matrícula em
  destaque e só leitura; desativar confirma no diálogo único ("Desativar", variante de perigo); etiquetas "Inativo" e
  "Troca de senha pendente". O parágrafo antigo ("acesso completo ... inclusive aos rascunhos de outros usuários",
  contrário a D1) foi trocado pela atribuição real do admin. O erro de um diálogo fica no próprio diálogo.
- T078/T084: situações no feminino e um selo por situação (`SELOS_SITUACAO`: "Rascunho — prévia sem validade",
  "Encaminhada — para conferir", "Devolvida — para ajustes", "Conferida — aguardando emissão"). A coluna "Situação"
  das listas de DOFs e DTCs saiu, porque repetia o nome da aba (glossário: "A coluna não repete o nome da aba"); a
  ordenação por situação deixou de ser oferecida na tela (a API não muda). Legenda das siglas (`LegendaSiglas`: T/S,
  P/F, I/P, PB, PV e Licença-prêmio, com os significados de `docs/ia/CONTEXTO.md`) na tabela anual e no resultado da
  DOF e nos períodos da DTC; a DTC passou de "TS/PF/IP" para "T/S, P/F, I/P", a grafia do PDF (o PDF não muda).
  "PDF falhou; nova tentativa automática" (`PDF_FALHOU`) vale em todo `rotuloPdf` (Histórico e painel da emissão).
  **Decisão (sem mudança na API):** a web não sabe, antes de emitir, se o modelo do tipo tem aprovação formal; o
  estado "Emissão indisponível: modelo aguardando aprovação" aparece antes da revisão, com o botão de emitir bloqueado
  e o motivo ao lado (FR-032), depois que a emissão é recusada por falta de aprovação (409 com a mensagem do serviço;
  `recusaPorModeloSemAprovacao`), na DOF conferida, no "Emitir agora" da DOF e da DTC, na DTC conferida e, por item,
  na emissão em lote. A fatia 5 (T099, T102) traz
  `emissao.motivo = 'modelo_sem_aprovacao'` por item, e o estado passa a aparecer antes de qualquer tentativa.
- T078a/T084a: `NOME_DOF` em `compartilhado/glossario.ts`, usado no identificador do editor, no subtítulo da lista
  de DOFs (o título continua "DOFs", sigla onde a tela é curta), no resumo de "Emitir agora" e de "Emitir DOF" e em
  "Documentos deste servidor" ("DOF — Declaração de Ocorrências Funcionais"; as DTCs pelo `ROTULOS_DTC`, no lugar de
  `tipo.replaceAll('_', ' ')`). O literal só existe no glossário; o PDF não muda.
- T079/T085: `ROTULOS_DTC` revisado pelo glossário **sem alteração** ("DTC IPAM", "DTC Comissionado", "DTC INSS");
  os botões da ficha passaram a "Nova DTC IPAM", "Nova DTC Comissionado" e "Nova DTC INSS". Descartar alterações da
  DTC confirma no diálogo ("Descartar alterações", variante de perigo).
- T080/T086: `ROTULOS_COLUNAS_CARGA` revisado **sem alteração** (nenhum termo de sistema). Textos da importação pelo
  glossário: "arquivo" (pacote), "planilha" (tabela), "Conferir arquivo" (validar), "Gravar importação", aba
  "Importações realizadas" (era "Cargas"), "Não gravada(s)", "Para conferir", "Conferir ausências" (carga completa),
  canal "Atualização automática"; a seção "Sincronização" virou "Atualização automática", com "Atualizar agora" e
  "Atualizar e conferir ausências" (eram "Pull incremental/completo agora") e "Recarregar situação". Gravar e desfazer
  importação e as duas atualizações confirmam no diálogo com os totais. A guarda visual do admin (`/^Conferir/`)
  passou a excluir "Conferir arquivo", que confere a importação, não documento.
- T081/T088: "Dados de dd/mm hh:mm" (`DadosDe`) nos resultados da busca e na ficha. **Decisão (sem mudança na API):**
  é o momento em que a tela leu o cadastro, no fuso de São Paulo; a data da última importação para todos os perfis
  exige um campo novo na resposta de situação (auditoria, "inferido") e fica para a fatia que mudar o cabeçalho.
  Faixa global (`.faixa-global`, `role="alert"`) só para sessão expirada (401 com sessão aberta; no login o 401
  continua sendo erro de credencial) e sistema fora do ar (sem conexão, 502 ou 504); um 503 com o motivo do serviço e
  os demais erros ficam na tela. `<EstadoConteudo>` aplicado em cadastro (busca, ficha, documentos do servidor,
  referências), documentos (lista e Histórico), auditoria, usuários, importações realizadas, atualização automática
  e prévia da DTC.
- Pendências do glossário fora do escopo desta fatia: "Histórico" no menu → "Documentos emitidos" e subtítulos do
  menu (fatia 6, T116); "revisão N" → "salva em dd/mm hh:mm" (fatias 9 e 11, que refazem os editores); estado local
  de carregamento da seleção de servidor da DTC (`dtc/busca-servidor.tsx`, fora das pastas de T088; a prévia da DOF
  conferida passou ao `<EstadoConteudo>` na revisão abaixo); o filtro do Histórico continua visível durante o
  carregamento, porque contém a escolha do grupo e do escopo.
- T089: `tests/modelos-oficiais.test.ts` e `tests/nome-pdf.test.ts` verdes sem alteração (o PDF, os templates e o
  snapshot não mudaram); os papéis `status` e `alert` continuam nos estados (`<EstadoConteudo>`) e na faixa global.
  Ressalva registrada acima: três expectativas antigas de texto exato foram reescritas depois da primeira execução.
- T090: baseline visual regerada (`SISDOC_VISUAL_PHASE=baseline`, 55 cenários verdes, com axe, contraste, fontes,
  ações primárias e a guarda da matriz); capturas revisadas: diálogo único de "Emitir agora", lista de DOFs com
  subtítulo, selo e paginação, edição de usuário em diálogo, estado de erro da busca, importações realizadas e legenda
  das siglas da tabela anual. Os cenários mudaram só nos nomes da aba "Importações realizadas" e no diálogo de edição de
  usuário.
- Correções da revisão da fatia 4 (29/11/2026), cada uma com teste de comportamento (nenhum teste afrouxado; as
  verificações de ausência de "Emitir PDF" passaram a `/^Emitir (PDF|DOF|DTC)/`):
  - Faixa global: `informar()` (sucesso) também limpa a faixa de sistema fora do ar; antes, Importação e Atualização
    automática, que não chamam `onLimpar` antes de agir, mantinham a faixa velha depois do sucesso
    (`interface-cargas`: rede fora ao gravar, faixa; nova gravação, faixa some).
  - "Emissão indisponível: modelo aguardando aprovação" também no "Emitir agora" da DOF (`preconferencia-dof.tsx`:
    aviso antes da revisão, botão bloqueado, motivo ao lado; a conferência continua disponível) e, por item, na
    emissão em lote (o texto do estado no lugar da mensagem técnica do serviço) (`interface-rascunhos`,
    `interface-dtc`).
  - Foco (WCAG 2.4.3): `<Paginacao>` devolve o foco ao botão acionado quando a nova página chega (a tela troca a
    paginação pelo carregamento) e liga a faixa "51–100" aos botões por `aria-describedby`; com o botão desabilitado,
    o foco vai ao outro (`interface-componentes`). `useFocoAposRecarga` (`compartilhado/foco-apos-recarga.ts`) dá o
    alvo substituto quando a ação confirmada tira o acionador da tela: título "Usuários cadastrados" depois de salvar,
    desativar ou redefinir senha; a lista de importações (ou "Atualizar lista") depois de "Desfazer importação"; o
    título da DTC depois de descartar ou salvar no editor. "DOF emitida" na DOF conferida recebe o foco, como na DTC
    (`interface-usuarios`, `interface-cargas`, `interface-dtc`, `interface-rascunhos`).
  - Atualização automática: motivo ao lado dos botões com uma atualização em andamento ("Há uma atualização em
    andamento; aguarde e recarregue a situação."). **Decisão (sem mudança na API):** a web traduz pelo glossário os
    textos que a API grava ou devolve com "pull", "API externa" e data ISO (`textoAtualizacao`: "Pull incremental:" →
    "Atualização só das alterações:", "Pull completa:" → "Atualização completa (conferir ausências):", recusas 409
    conhecidas, falhas da API externa → "sistema de origem"); a API, a auditoria e o registro do serviço continuam com
    o texto técnico, e resultados antigos já gravados também são traduzidos.
  - Textos: a DTC conferida emite por "Emitir DTC IPAM/Comissionado/INSS" (botão e ação do diálogo, como "Emitir
    DOF") e mostra o selo "Conferida — aguardando emissão"; o selo (`AvisoSituacao`) deixou de ser região viva. O resumo
    do lote traz o tipo de cada item ("DTC INSS — Fulano · matrícula 123"; `DocumentoElegivelLote.tipo`). Modo e
    ausência pelo canal na importação: "Só as alterações" e "Ausente na origem (conferir ausências)" para a
    atualização automática; "Só o arquivo" e "Ausente do arquivo" continuam para o arquivo. Rótulos anuais da DTC em
    caixa normal ("Faltas em 2021", "Outros em 2021").
  - A quem recorrer pelo perfil: `<EstadoConteudo recorrer>`; as telas só do administrador (auditoria, usuários,
    importações realizadas, atualização automática) e a faixa global para o admin dizem "consulte o registro do
    serviço ou o suporte de TI" (`RECORRER_ADMIN`); o operador continua com "contate o administrador".
  - `<EstadoConteudo>` também na prévia da DOF conferida (a falha fica na tela, com o detalhe, sem o erro global) e
    na emissão em lote (lista vazia com a próxima ação, carregamento e falha da prévia de cada item), como T084/T088
    previam. **Pendência registrada (fatia 5):** o aviso "Sobre a emissão oficial" agora mostra só o trecho dos tipos
    da tela (a DOF não fala de DTC; a DTC Comissionado e a INSS só o próprio trecho) e some quando "Emissão
    indisponível" já está na tela, mas continua aparecendo para todo tipo, porque a web só sabe da aprovação do modelo
    pela recusa; o aviso "só para o tipo que ainda não tem aprovação" depende de `emissao.motivo` por item (T099,
    T102).
  - Testes rodados: `npm run typecheck`, `tsc -p tsconfig.tests.json`, `interface-componentes`, `interface-cargas`,
    `interface-usuarios`, `interface-busca-servidor`, `interface-dtc`, `interface-ajustes-visuais`,
    `interface-rascunhos` e a auditoria visual (55 cenários verdes contra a baseline existente, sem regerar; logs
    `f4-*` desta revisão).
- T091 (PR, CI, merge e Produção) fica com o responsável.

**Checkpoint**: componentes únicos e glossário em vigor.

---

## Phase 5: User Story 4 — Motivo da devolução da DTC e colunas das filas (fatia 5) (P2)

**Goal**: o motivo da última devolução aparece ao autor da DTC (e da DOF), só para
participantes e com auditoria de cada leitura; as filas mostram quem devolveu, a quem foi
encaminhada e por que um documento não pode ser emitido (US4 cenas 1 e 4, FR-017, FR-021,
SC-008). Sem banco.

**Independent Test**: devolver uma DTC e conferir que o autor vê "Devolvida por X em dd/mm:
motivo" na lista e na DTC, que outro analista e o admin recebem 403, e que cada leitura gera uma
linha `devolucao_dtc_consultada`.

### Tests for fatia 5 ⚠️ escrever primeiro; devem falhar

- [X] T092 [US4] Em `tests/dtc.test.ts`, provar `GET /dtc/:id/ultima-devolucao` ([contracts/dtc-encaminhamento-e-devolucao.md](contracts/dtc-encaminhamento-e-devolucao.md) §1): o autor e o coordenador que devolveu recebem `devolvidoPorNome`, `devolvidoEm`, `origem` (`conferida`, ou `encaminhada` para encaminhamento devolvido pelo destinatário, fatia 3) e `motivo`; outro analista que vê o documento → 403 "Só quem participa do documento vê o motivo da devolução."; admin → 403 (P4); fora do escopo → 404; motivo corrompido → 409 "Não foi possível ler o motivo registrado." com conflito auditado `devolucao_motivo_invalido`; cada leitura grava `devolucao_dtc_consultada` com `pessoa_id` e `entidade_id` = documento (FR-021; US4 cena 4)
- [X] T093 [P] [US3] Em `tests/encaminhamento-dof.test.ts`, provar que `GET /documentos/:id/ultima-devolucao` da DOF segue a mesma regra de participante: 403 com a mesma frase para quem não participa e para o admin (hoje qualquer operador ativo lê, `apps/api/src/documentos/rascunhos.ts:217`) ([contracts/dtc-encaminhamento-e-devolucao.md](contracts/dtc-encaminhamento-e-devolucao.md) §2; SC-008)
- [X] T094 [P] [US3] Em `tests/contratos.test.ts`, provar `ultimaDevolucaoDtcSchema` (forma de `ultimaDevolucaoDofSchema`, `packages/contratos/src/rascunho-dof.ts:94-102`) e os campos novos dos itens de lista `encaminhamento`, `devolucao` (sem motivo), `conferencia` (`peloAutor`) e `emissao` (`elegivel`, `motivo` ∈ `dados_mudaram | modelo_sem_aprovacao | encaminhamento_aberto | pendencias`) ([contracts/listas-documentos.md](contracts/listas-documentos.md) §1)
- [X] T095 [US3] Em `tests/encaminhamento-dof.test.ts` (que já exercita `GET /documentos/lista`), provar que a aba Devolvidas traz `devolucao` com quem e quando **sem** decifrar o motivo, Encaminhadas traz `encaminhamento` com destinatário e data, e Conferidas traz `emissao.elegivel = false` com `motivo = 'dados_mudaram'` quando a fonte mudou depois da conferência, e `modelo_sem_aprovacao` quando o tipo não tem aprovação; os inelegíveis continuam na lista (FR-017; [contracts/listas-documentos.md](contracts/listas-documentos.md) §1–§2)
- [X] T096 [P] [US4] Em `tests/interface-dtc.test.ts`, provar que a aba Devolvidas mostra "Devolvida por · em" e que a DTC devolvida abre com a faixa "Devolvida por X em dd/mm: motivo" e "Ir para a etapa" (US4 cena 1)
- [X] T097 [P] [US3] Em `tests/interface-rascunhos.test.ts`, provar as colunas "Devolvida por · em" e "Encaminhada a · desde", o selo dos inelegíveis ("Dados mudaram: devolver", "Emissão indisponível: modelo aguardando aprovação") sem sumir da seleção, e o filtro nas filas (US3 cena 4; FR-017)
- [X] T098 [P] [US1] Em `tests/interface-busca-servidor.test.ts`, provar que "Documentos do servidor" na ficha tem linhas clicáveis que abrem o documento e que a emissão cujo PDF falhou mostra "PDF falhou; nova tentativa automática" (caso-limite "PDF que falhou")

### Implementation for fatia 5

- [X] T099 [P] [US4] Em `packages/contratos/src/dtc.ts`, criar `ultimaDevolucaoDtcSchema`; em `packages/contratos/src/lista-documentos.ts`, acrescentar `encaminhamento`, `devolucao`, `conferencia` e `emissao` aos itens (mantendo `conferenciaDof` por compatibilidade até a fatia 11); faz passar T094
- [X] T100 [US4] Em `apps/api/src/documentos/dtcs.ts` e `apps/api/src/documentos/dtcs.controller.ts`, implementar `GET /dtc/:id/ultima-devolucao` no padrão de `apps/api/src/documentos/rascunhos.ts:214-271`: última linha entre `devolucao_conferido_dtc` e os `encaminhamento_dof` da DTC encerrados pelo destinatário, decifração com o AAD atual (`dtcs.ts:433-438`), regra de participante e auditoria ([contracts/dtc-encaminhamento-e-devolucao.md](contracts/dtc-encaminhamento-e-devolucao.md) §1; R6); faz passar T092
- [X] T101 [US3] Em `apps/api/src/documentos/rascunhos.ts`, aplicar a regra de participante em `ultimaDevolucao` da DOF (`:214-271`, `:217`) ([contracts/dtc-encaminhamento-e-devolucao.md](contracts/dtc-encaminhamento-e-devolucao.md) §2); faz passar T093
- [X] T102 [US3] Em `apps/api/src/documentos/lista-documentos.ts` e `apps/api/src/documentos/dtcs.ts` (`GET /dtc`), devolver `encaminhamento`, `devolucao`, `conferencia` e `emissao` por item, sem decifrar o motivo, com a elegibilidade calculada na leitura ([contracts/listas-documentos.md](contracts/listas-documentos.md) §1–§2); faz passar T095
- [X] T103 [US4] Em `apps/web/src/dtc/documento.tsx` e `apps/web/src/infraestrutura/dtc.api.ts`, mostrar a faixa "Devolvida por X em dd/mm: motivo" com "Ir para a etapa", lendo `GET /dtc/:id/ultima-devolucao` ao abrir; faz passar T096
- [X] T104 [US3] Em `apps/web/src/documentos/lista-documentos.tsx` e `apps/web/src/compartilhado/filtros-lista.tsx`, acrescentar as colunas "Devolvida por · em" e "Encaminhada a · desde", o selo dos inelegíveis e o filtro nas filas; faz passar T097
- [X] T105 [P] [US1] Em `apps/web/src/cadastro/documentos-servidor.tsx`, tornar as linhas clicáveis e mostrar o estado "PDF falhou; nova tentativa automática" do componente único (fatia 4); faz passar T098
- [X] T106 [US4] Acrescentar o cenário visual "DTC devolvida" em `tests/visual/cenarios.ts` e `tests/visual/fixtures.ts`, rodar `npm run test:visual` e regerar `tests/visual/baseline.json`
- [ ] T107 [US4] Implantação da fatia 5: PR próprio, CI verde, merge e atualização da Produção pelo procedimento normal ([docs/INSTALACAO.md](../../docs/INSTALACAO.md) §8). Pronto quando: 100% das devoluções de DOF e DTC mostram o motivo ao autor (SC-008) e cada leitura gera uma linha de auditoria

**Notas de execução da fatia 5 (29/11/2026)** — divergências entre o texto das tarefas e o código ou a
decisão vigente, e decisões tomadas onde a spec não cobria (sempre a opção com menos dado exposto):

- TDD: os testes novos (T092–T098) e as expectativas antigas afetadas foram escritos antes da implementação e rodaram
  contra o código da origin/main (`f5-antes-api.log`: 6 falhas — os 3 casos novos de contrato, o caso novo da DTC
  com 404 "Cannot GET .../ultima-devolucao", a DOF entregando o motivo a `analista2` com 200 e a lista sem os campos;
  `f5-antes-web.log`: 33 falhas, entre elas os 3 casos novos de tela, porque o contrato estrito antigo da tela recusa os
  campos novos das listas simuladas). Depois da implementação, três ajustes de teste: a espera do painel da emissão
  (o teste lia o texto antes de a resposta chegar), a simulação dos dados de referência que o editor lê ao abrir por
  "Ir para a etapa", e a expectativa antiga de `interface-dtc.test.ts` ("lista sem filtro", da organização por
  situação), trocada pelo filtro que T097/T104 pedem. `tests/fundacao.test.ts` (caso do encaminhamento da DOF) passou
  a esperar 403 de `outro-analista` na leitura do motivo, pela regra de participante do contrato §2.
- T092/T100 — participante (`apps/api/src/documentos/participantes.ts`, comum à DOF e à DTC): autor, quem devolveu
  (DOF ou DTC conferida), quem conferiu (qualquer revisão) e, em qualquer encaminhamento do documento, atual ou
  encerrado, quem encaminhou, o destinatário e quem o encerrou. O admin nunca é participante (P4), mesmo que um
  registro antigo o cite. Ordem: 404 (fora do escopo de leitura, `dtc_nao_encontrada`), 403 com a frase do contrato
  e auditoria `devolucao_dtc_negada` / `devolucao_dof_negada` (sem texto do motivo; não previsto no contrato, acrescentado
  para que toda recusa fique rastreada), 409 "Não foi possível ler o motivo registrado." com
  `devolucao_motivo_invalido`, e 200 com `devolucao_dtc_consultada` (`pessoa_id` e `entidade_id` = documento) em toda
  leitura bem-sucedida, inclusive sem devolução. A fonte "encaminhada" é o encaminhamento encerrado por quem não
  encaminhou — a mesma regra da DOF e de `consultaRetornosDocumentos` (a das listas), para que a lista e a faixa nunca
  divirjam; no empate com a devolução da DTC conferida (que encerra o encaminhamento no mesmo ato), vale `conferida`.
  A DOF manteve a mensagem 409 que já tinha (contrato §2: resposta sem mudança de forma).
- T094/T099: `camposFilaDocumentoSchema` (`encaminhamento`, `devolucao` sem motivo, `conferencia` com `peloAutor`,
  `emissao`) é o mesmo em `listaDocumentosSchema` e `paginaDtcSchema`; todos obrigatórios, com `null` explícito.
  `conferenciaDof` continua, por compatibilidade, até a fatia 11. Com B2 em vigor, `GET /dtc` também traz
  `encaminhamento`.
- T095/T102 — elegibilidade calculada na leitura (`apps/api/src/documentos/fila-documentos.ts`), sem decifrar nada:
  `emissao` existe nos conferidos e nos itens que a sessão emitiria (ou só não emite por causa do encaminhamento
  aberto); `null` nos demais. Ordem dos motivos: `dados_mudaram` (revisões da pessoa ou do vínculo diferentes das da
  conferência vigente, DOF ou DTC), `encaminhamento_aberto`, `modelo_sem_aprovacao` (mesma condição da emissão: regra do
  documento + versão atual do modelo do tipo) e `pendencias` só para o que se sabe sem decifrar o conteúdo (regra não
  vigente ou processo ausente). **Decisão:** no rascunho, `elegivel = true` quer dizer "sem impedimento conhecido";
  as demais pendências continuam aparecendo na revisão (calculá-las na lista exigiria decifrar o conteúdo de todos os
  itens). `devolucao` só vem na aba Devolvidas (visível ao autor e ao admin), e a consulta da última devolução para
  nome e data roda só nos itens da página. Nenhuma lista lê `motivo_cifrado`.
- T096/T103: a DTC aberta pela aba Devolvidas pede o motivo só quando a sessão é o autor do rascunho sem
  encaminhamento (flags do item); fora disso a tela não chama a rota (o coordenador e o admin não geram 403 à toa).
  A faixa é "Devolvida por X em dd/mm: motivo" (dd/mm no fuso de São Paulo, como na spec), com o motivo em texto puro;
  "Ir para a etapa" abre o editor da DTC (a tela única por etapas é da fatia 10; até lá, a etapa é o editor atual) e
  só aparece a quem edita. Um 403 esconde a faixa sem erro. **Decisão (FR-021 × contrato §3):** a linha da aba
  Devolvidas mostra quem devolveu e quando; o motivo aparece ao abrir a DTC, não na lista, para que cada leitura seja
  um ato auditado de um participante (o contrato admite "ao abrir a linha ou o documento").
- DOF: `UltimaDevolucaoDof` (editor atual da DOF) passou a esconder a seção quando a API responde 403 (quem vê o
  rascunho compartilhado mas não participa), sem erro global. O texto da DOF ("Última devolução para ajustes") só
  muda para a faixa "Devolvida por X em dd/mm" quando a fatia 9 refizer o editor.
- T097/T104: colunas "Devolvida por · em" (Devolvidas) e "Encaminhada a · desde" (Encaminhadas), antes de
  "Atualizado", sem ordenação (a API não ordena por elas). Selo dos inelegíveis na linha (`SELOS_INELEGIBILIDADE` no
  glossário: "Dados mudaram: devolver", "Emissão indisponível: modelo aguardando aprovação", "Encaminhada: emissão com
  o coordenador destinatário", "Pendências: corrija antes de emitir"). O lote passou a receber todos os itens que a
  sessão emite: o inelegível fica na seleção, com a caixa desabilitada e o motivo ao lado (FR-017, FR-032; antes o item
  com a fonte alterada sumia em silêncio); o resumo conta só os elegíveis. Filtro nas filas com `FiltrosLista`/
  `useFiltroLista` (só os itens carregados; as contagens das abas não mudam), por nome, matrícula, autor, tipo, a
  coluna da fila e o selo. A DOF conferida (`ConferidosDof`) e a DTC (`Documento`) abertas pela lista começam com
  "Emissão indisponível: modelo aguardando aprovação" e a emissão bloqueada quando o item diz
  `modelo_sem_aprovacao` — a pendência da fatia 4 sobre mostrar o estado antes de qualquer tentativa fica resolvida
  para o que é aberto pela lista. **Pendência:** o aviso "Sobre a emissão oficial" do lote continua para todos os
  tipos da página (os trechos "totais inferidos" e "modelo INSS provisório" não dependem da aprovação); restringi-lo
  ao tipo sem aprovação fica para a fatia 11 (fila de emissão).
- T098/T105 — a linha da emissão abre ali mesmo o painel da emissão (`GET /emissoes/:id`, `PainelEmissao`), que
  mostra a situação do PDF pelo componente único ("PDF falhou; nova tentativa automática"). *(A decisão inicial de não
  mudar a API foi revista na revisão da fatia 5; ver o último item destas notas.)* A linha do documento não emitido abre a lista do grupo na aba da situação (rascunho → Rascunhos,
  procurando em Devolvidas o rascunho devolvido; encaminhado → Encaminhadas; conferido → Conferidas), com o tipo da
  DTC no endereço e o UUID só na memória da tela, e a lista abre o item com as ações que ela mesma dá (matriz + regra
  de linha); fora da primeira página da aba, a tela avisa. Linha inteira clicável e botão no primeiro campo, para o
  teclado.
- T106: cenário visual `dtc-devolvida` (analista, aba Devolvidas da DTC IPAM, faixa e "Ir para a etapa", com zoom);
  as listas simuladas ganharam os campos novos (o segundo conferido com "Dados mudaram: devolver"). Baseline regerada
  (`SISDOC_VISUAL_PHASE=baseline`).
- Sem mudança em `esquema.sql`, no banco, nos modelos do PDF ou na matriz de permissões.
- T107 (PR, CI, merge e Produção) fica com o responsável.
- **Revisão da fatia 5 (29/11/2026)** — achados confirmados e corrigidos:
  - `GET /dtc` (`apps/api/src/documentos/dtcs.ts`, `listar`): a consulta passou a cortar primeiro a página (CTE
    `pagina`, até 50 linhas ordenadas) e só depois aplica `lateralUltimaDevolucao` e `colunasModelo` sobre essas
    linhas, no padrão de `lista-documentos.ts`; saiu o `LEFT JOIN` com `consultaRetornosDocumentos` (agregação da
    tabela inteira a cada chamada). A aba "devolvidas" usa a data do próprio lateral, que é a mesma regra (o maior
    `em` por documento). Sem mudança no esquema; o caso de `tests/dtc.test.ts` que confere `devolucao` em `GET
    /dtc` continua cobrindo a classificação.
  - `GET /servidores/:id/documentos` ganhou dois campos obrigatórios por item (contrato estrito,
    `documentosServidorSchema`): `abrivel` (a sessão abre o item: a emissão, quando há emissão; o não emitido, pela
    mesma visibilidade de `GET /documentos/lista` na aba em que ele cai — Rascunhos, Devolvidas, Encaminhadas ou
    Conferidas, inclusive a regra da DOF conferida) e `falhaPdf` (`nova_tentativa` | `persistente` | `null`,
    pelo `job_pdf` da emissão, com o mesmo limite de tentativas de `MAXIMO_TENTATIVAS_PDF` e do `rotuloPdf` da web).
    Os dois são calculados só sobre a página já cortada. **Revê a decisão de T098/T105**: o caso-limite pede o estado
    "em todos os lugares onde o documento aparece", e a falha ficava invisível na ficha.
  - Ficha (`apps/web/src/cadastro/documentos-servidor.tsx`): só vira botão/linha clicável o que `abrivel` permite
    (o rascunho de outro autor, a encaminhada a outro coordenador e a devolvida de outro autor ficam como texto, sem
    tirar o usuário da ficha); a coluna Situação mostra o selo "PDF falhou; nova tentativa automática" (ou "Falha
    persistente"); o painel da emissão recebe o foco no título ao abrir e, em "Fechar emissão", o foco volta ao botão
    da linha de origem (glossário da auditoria, §6 "Foco").
  - Lista (`apps/web/src/documentos/lista-documentos.tsx`): o documento pedido pela ficha e não achado mostra um aviso
    neutro (`aviso`, não `aviso sucesso`), `DOCUMENTO_NAO_ACHADO` no glossário: "O documento pedido não está na
    primeira página desta aba ou não está mais disponível para esta sessão." — sem mandar paginar.
  - DTC devolvida (`apps/web/src/dtc/documento.tsx`, `devolucao-dtc.tsx`): a devolução lida uma vez pela rota auditada
    fica no estado de `Documento`; "Ir para a etapa" mostra a mesma faixa (sem o botão) acima do editor, e voltar da
    edição reaproveita a leitura, sem nova `devolucao_dtc_consultada`. Depois de salvar, o documento deixa de ser
    tratado como devolvido: a faixa sai e o motivo não é relido.
  - Testes: `tests/dtc.test.ts` (ficha: `abrivel` falso para o rascunho de outro analista, que a lista dele não
    mostra; verdadeiro para coordenador e admin; `falhaPdf` `nova_tentativa`/`persistente` pelo `job_pdf`);
    `tests/interface-busca-servidor.test.ts` (selo do PDF na coluna, linha não abrível sem botão e sem sair da ficha,
    foco no painel e de volta ao botão, Enter pelo teclado, e caso novo do aviso neutro);
    `tests/interface-dtc.test.ts` (faixa na edição sem nova leitura, cancelar sem nova leitura, salvar tira a faixa);
    simulações de `GET /servidores/:id/documentos` em `interface-dtc`, `interface-rascunhos` e `tests/visual/fixtures.ts`
    com os campos novos.
  - Verificação (30/11/2026, depois da retomada da correção interrompida; nada duplicado): `npm run typecheck` e
    `tsc -p tsconfig.tests.json` sem erros; `contratos`, `dtc`, `encaminhamento-dof`, `interface-busca-servidor`,
    `interface-dtc` e `interface-rascunhos` com 110/110 testes verdes; auditoria visual 56/56 com a baseline atual
    (não precisou regerar). Logs `f5-*`.

**Checkpoint**: motivo da devolução visível; filas com quem, quando e elegibilidade.

---

## Phase 6: User Story 1 — Rotas e menu (fatia 6) (P1)

**Goal**: toda tela de trabalho com endereço próprio que sobrevive ao F5 e ao Voltar/Avançar,
só com identificadores; título por tela; "Sem acesso"; volta ao hash depois do login; menu por
objetivo (FR-001 a FR-004; US1 cenas 4 e 5; US5 menu). Sem mudança na API.

**Independent Test**: abrir ficha, aba, documento e etapa, recarregar e usar Voltar/Avançar;
conferir que nada se perde e que nenhum CPF ou nome aparece em URL, título ou armazenamento.

### Tests for fatia 6 ⚠️ escrever primeiro; devem falhar

- [X] T108 [P] [US1] Criar `tests/rotas-web.test.ts` *(NOVO)*, importando `apps/web/src/aplicacao/rotas.ts` (como `tests/interface-dtc.test.ts` já importa de `apps/web/src`): `lerRota(hashRota(r))` = `r` para todas as rotas de [contracts/rotas-web.md](contracts/rotas-web.md) §2; aliases de §3 chegam ao destino; ordem de interpretação em `#/dofs/X` e `#/dtcs/X` (UUID → documento, `/revisao` no 3º segmento, `lote`, `nova`, senão aba; aba inválida → `rascunhos`); rota desconhecida → `#/inicio`; nenhum parâmetro aceita CPF, nome ou termo livre (FR-001, FR-002)
- [X] T109 [P] [US1] Criar `tests/lgpd-navegador.test.ts` *(NOVO)* (Playwright, massa fictícia): percorrer as telas e provar que `location.href`, `document.title`, `localStorage` e `sessionStorage` não contêm nenhum CPF da massa (com ou sem pontuação), nenhum nome nem o termo de busca digitado (FR-002; [contracts/rotas-web.md](contracts/rotas-web.md) §4; SC-005)
- [X] T110 [US1] Em `tests/interface-rascunhos.test.ts` (adaptar `:641-679`) e em `tests/interface-busca-servidor.test.ts`, provar: F5, Voltar e Avançar mantêm ficha, vínculo e aba, documento e etapa (US1 cenas 4 e 5; FR-001); nos resultados da busca, Voltar e Avançar mantêm a lista e a posição, e o F5 em `#/servidores` mostra "Faça a busca de novo" (exceção de FR-001; P1, aceita em 27/11/2026); troca de aba ou etapa usa `replaceState` sem remontar a tela nem pedir confirmação; troca de entidade com alteração não salva pede confirmação; `document.title` no formato "{tela} · SisDoc"; rota restrita mostra "Sem acesso" com "Voltar ao Início"; depois do login por sessão expirada, volta ao mesmo hash ([contracts/rotas-web.md](contracts/rotas-web.md) §1)
- [X] T111 [P] [US1] Adaptar `tests/interface-cargas.test.ts` (`:64`) e `tests/interface-usuarios.test.ts` (`:70`) às rotas `#/dados/importacoes` e `#/admin/usuarios`, com F5 mantendo a área (FR-001)
- [X] T112 [P] [US5] Em `tests/interface-ajustes-visuais.test.ts`, provar o menu por objetivo com subtítulos (Início, Servidores, DOFs, DTCs, Documentos emitidos, Dados, Administração), com o subtítulo de DOFs tirado de `NOME_DOF` ("Declaração de Ocorrências Funcionais", D7; T084a), Dados e Administração só para o admin, a busca no cabeçalho com o atalho "/" que só roda com Enter, e a lateral recolhível abaixo de 1280 px (FR-003, FR-004)

### Implementation for fatia 6

- [X] T113 [US1] Reescrever `apps/web/src/aplicacao/rotas.ts` com `Rota` discriminada, `lerRota`, `hashRota` e os aliases de [contracts/rotas-web.md](contracts/rotas-web.md) §2–§3 (R11); faz passar T108
- [X] T114 [US1] Em `apps/web/src/aplicacao/app.tsx`, criar `useRota()` com o hash como fonte da verdade, remover o `replaceState` de `:182`, chave da tela = tela + id, `document.title` por tela, ~~trilha~~ (adiada para T124a, fatia 7), tela "Sem acesso" e retorno ao hash depois do login (com `apps/web/src/autenticacao/acesso.tsx`) ([contracts/rotas-web.md](contracts/rotas-web.md) §1; plan.md "Riscos"); faz passar T110 e T111
- [X] T115 [US1] Guardar o termo de busca só na memória da aba (estado do App ou do módulo), nunca em `localStorage`, `sessionStorage`, URL ou título (FR-002; P1, aceita em 27/11/2026), e a pilha de cursores em `history.state` (UUIDs e ids numéricos), em `apps/web/src/cadastro/contexto.ts` e `apps/web/src/cadastro/busca-global.tsx`; estado "Faça a busca de novo" em `#/servidores` depois do F5 (exceção de FR-001); faz passar T109 e a parte de resultados de T110
- [X] T116 [US5] Em `apps/web/src/aplicacao/app.tsx` e `apps/web/src/compartilhado/estilos.css`, menu por objetivo com subtítulos (o de DOFs a partir de `NOME_DOF`, T084a), Dados e Administração só ao admin, atalho "/" para a busca do cabeçalho e lateral recolhível abaixo de 1280 px (FR-003, FR-004); faz passar T112
- [X] T117 [US1] Confirmar que os redirecionamentos da API para caminhos antigos continuam (`apps/api/src/aplicacao.ts:37-40`; `tests/dtc.test.ts:1097-1101`; `tests/interface-rascunhos.test.ts:648-657`) sem mudança na API
- [X] T118 [US1] Atualizar os cenários visuais para as rotas novas em `tests/visual/cenarios.ts`, rodar `npm run test:visual` e regerar `tests/visual/baseline.json`
- [ ] T119 [US1] Implantação da fatia 6: PR próprio, CI verde, merge e atualização da Produção pelo procedimento normal ([docs/INSTALACAO.md](../../docs/INSTALACAO.md) §8). Pronto quando: F5 e Voltar mantêm ficha e aba, documento e etapa e as áreas Dados e Administração (FR-001); Voltar e Avançar mantêm os resultados, e o F5 neles mostra "Faça a busca de novo" (exceção de FR-001); nenhum CPF, nome ou termo de busca em URL, título ou armazenamento (FR-002)

**Notas de execução da fatia 6 (30/11/2026)** — divergências entre o texto das tarefas e o código ou a
decisão vigente, e decisões tomadas onde a spec não cobria (sempre a opção com menos dado exposto):

- TDD: `tests/rotas-web.test.ts` e `tests/lgpd-navegador.test.ts` (novos) e as adaptações de `interface-rascunhos`,
  `interface-busca-servidor`, `interface-cargas`, `interface-usuarios`, `interface-ajustes-visuais` e
  `referencias-transferencia` rodaram contra o código da origin/main antes da implementação (`f6-antes-web.log`:
  45 falhas em 8 arquivos — rotas ausentes em `rotas.ts`, título fixo "SisDoc", menu antigo, endereços
  `#/administracao/*`, documento sem endereço, sem "Sem acesso" e sem volta ao endereço depois do login). Depois da
  implementação, três ajustes de teste: o regex de CPF do teste de LGPD passou a ignorar os UUIDs fictícios (sequências
  de dígitos), a espera do F5 na etapa "Blocos de texto" passou a ser a aba selecionada (o título "Resultado salvo"
  fica no painel da Tabela, oculto nessa etapa) e duas expectativas antigas foram trocadas pelo comportamento novo
  (título "Resultados da busca" em `#/servidores`; F5 em `#/dofs/nova` mantém a DOF nova em vez de voltar ao Início).
- T113 — `rotas.ts`: `Rota` discriminada por `tela` (`inicio`, `servidores`, `servidor`, `lista`, `nova`, `documento`,
  `revisao`, `lote`, `emitidos`, `importar`, `importacoes`, `atualizacao`, `usuarios`, `auditoria`), `lerRota`, `hashRota`
  (forma canônica, parâmetros em ordem fixa, só os presentes), `tituloRota` e `podeAbrirRota`. Todo parâmetro fora do
  formato é descartado na leitura (UUID, enum, data `aaaa-mm-dd`, número de documento sempre com barra — um CPF nunca
  passa —, ação da auditoria com sublinhado), e por isso nunca volta ao endereço; o endereço lido é reescrito na forma
  canônica por `replaceState` (sai qualquer `q`, `cpf`, `nome` digitado à mão). **Decisões:** `#/dados` e `#/admin` sem
  seção e `#/dados/x`, `#/admin/x` desconhecidos vão para o Início (regra "rota desconhecida"); o alias antigo
  `#/administracao` (sem seção ou com seção desconhecida) continua levando a Usuários, como antes.
- T114 — `app.tsx`: o hash é a fonte da verdade; `hashchange` e `popstate` aplicam o endereço (com `confirmarSaida`; se
  recusado, o movimento é desfeito por `history.go` — ver a revisão abaixo). Chave da tela = tela + entidade, sem o contador antigo; a lista
  do grupo e o documento aberto dela compartilham a tela (Voltar do documento mostra a mesma lista, na mesma página, sem
  remontar). Sai o `replaceState(hashRota(rota))` que apagava parâmetros. `document.title` por tela (também "Entrar",
  "Troca de senha", "Sem acesso" e "Carregando" · SisDoc). Rota restrita mostra "Sem acesso" com "Voltar ao Início",
  sem mudar o endereço. Depois do login (inclusive por sessão expirada) a aplicação volta ao endereço em que estava;
  **decisão:** depois de "Sair" explícito o endereço vira `#/inicio`, para quem entrar em seguida não cair no documento
  da sessão anterior. Foco no título (`h2`) da tela nova ao trocar de tela, salvo quando a própria tela já pôs o foco num
  campo. **Não houve trilha (breadcrumb) visual nesta fatia:** o título da tela, o item do menu com `aria-current` e as
  seções de Dados e de Administração com `aria-current` cumprem a orientação; a trilha fica para a ficha em abas (fatia 7),
  como tarefa explícita T124a (o texto de T114 foi corrigido para não dar a trilha como feita).
- Documento e etapa: `#/dofs/{id}` e `#/dtcs/{id}` (conferidas em `.../revisao`) abrem pela lista do grupo, que acha o item
  e as ações dele (matriz + regra de linha); sem a dica da ficha (F5, endereço colado), procura a primeira página de
  Rascunhos, Devolvidas, Encaminhadas e Conferidas, e fora delas mostra o aviso neutro `DOCUMENTO_NAO_ACHADO` e volta à
  lista por `replaceState`. **Pendência:** documento além da primeira página (50 itens) da aba não abre pelo endereço; a
  API não tem consulta de item por id na lista e a fatia não muda a API. Etapas: os editores atuais ainda têm abas (DOF:
  Dados, Período, Tabela, Blocos, Conferência; DTC: Identificação, Períodos, Cargos/Documentação, Conferência); até as
  telas por etapas (fatias 9 e 10), `aplicacao/etapas.ts` mapeia cada aba à etapa do contrato que a contém (Dados,
  Período e Tabela → `lancamentos`, Blocos → `texto`, Conferência → `concluir`; DTC 1:1 com `dados`, `periodos`,
  `cargos`/`documentacao`, `revisar`), e a etapa volta à aba principal (`lancamentos` → Tabela). A troca de aba vai ao
  endereço por `replaceState` só quando muda (abrir não escreve). Na DTC, a etapa no endereço reabre a edição só para
  quem edita o rascunho; sair da edição tira a etapa.
- Nova DOF e nova DTC: `#/dofs/nova?vinculo=` e `#/dtcs/nova?vinculo=&tipo=`. **Decisão:** a pessoa do vínculo (UUID)
  vai para o `history.state` (`pessoaNova`), não para o endereço — o contrato só lista `vinculo` —, para o F5 reabrir o
  editor lendo a ficha; sem ela (endereço colado), a DOF nova pede para abrir a ficha e a DTC nova pede o servidor. No
  primeiro salvamento o endereço vira o do documento por `replaceState`, sem remontar o editor. **Decisão:** `#/dofs/nova`
  fica aberta ao admin como antes (cálculo sem gravar, só leitura); `#/dtcs/nova` exige `criar_rascunho` e a fila
  `#/dofs/lote` exige `emitir` ("Sem acesso" aos demais). `copia` é lido e escrito, mas "a partir da última emitida" é
  da fatia 7. `#/dofs/lote` e `#/dtcs/lote` mostram Conferidas, onde a emissão em fila está hoje; a seleção em
  `history.state` fica para a fatia 11.
- T115 — termo de busca só em `memoriaBusca` (módulo `cadastro/contexto.ts`): termo, página lida, linha de origem e
  rolagem; nunca em URL, título, localStorage, sessionStorage ou history.state. A pilha de cursores vai para o
  `history.state` da entrada `#/servidores` (`cursoresBusca`, só UUIDs e números). Voltar e Avançar mostram a mesma
  página sem nova busca, com o foco na linha de origem; depois do F5, `#/servidores` mostra "Faça a busca de novo.".
  A memória é apagada em "Sair", na sessão expirada e no login. A ficha `#/servidor/{pessoaId}?vinculo=` troca o
  vínculo (seletor de DTC e de dados de referência) por `replaceState`, sem recarregar a ficha; o parâmetro `aba` é
  lido e preservado, mas as abas da ficha são da fatia 7.
- T116 — menu por objetivo: Início, Servidores, DOFs (subtítulo `NOME_DOF`), DTCs, Documentos emitidos e, pela matriz,
  Dados (Importar planilhas, Atualização automática) e Administração (Usuários, Auditoria). O nome acessível do botão é só o
  título; o subtítulo é a descrição (`aria-describedby`, oculto da árvore do nome). "Histórico" no menu passou a
  "Documentos emitidos". O atalho "/" leva à busca (do Início, se houver; senão a do cabeçalho), fora de campos de texto
  e de diálogos, e só busca com Enter. Abaixo de 1280 px a lateral vira uma faixa no topo com o botão Menu (antes, abaixo
  de 900 px); abaixo de 900 px continua o arranjo de celular. Itens do menu compactados para os sete do admin caberem a
  1366x768 sem rolar a lateral (revisto nas capturas). A importação mantém as abas Importar e Importações
  realizadas, ligadas a `#/dados/importar` e `#/dados/importacoes` por `replaceState`.
- Pendência: os filtros de Documentos emitidos (`escopo`, `grupo`, `tipo`, `situacao`, `numero`, `de`, `ate`) e da
  Auditoria (`de`, `ate`, `acao`, `documento`) são lidos e escritos por `rotas.ts`, mas as telas ainda não os aplicam
  nem os gravam no endereço; essas telas são refeitas nas fatias seguintes.
- T117: os redirecionamentos da API para caminhos antigos continuam sem mudança (`apps/api/src/aplicacao.ts`), provados
  por `tests/dtc.test.ts` ("lista documentos por abas…", `f6-depois-redirecionamentos.log`) e por
  `interface-rascunhos` (`/rascunhos` → `/#/dofs/rascunhos`).
- T118: cenários visuais com os endereços novos (`#/admin/*`, `#/dados/*`, `#/emitidos`) e quatro cenários novos
  (`sem-acesso`, `busca-de-novo`, `ficha-por-endereco`, `menu-aberto`); baseline regerada com
  `SISDOC_VISUAL_PHASE=baseline` (60/60, `f6-visual-baseline5.log`) e capturas revistas (menu a 1366, 1280 e 1024,
  menu aberto abaixo de 1280 px, "Sem acesso", "Faça a busca de novo", importação por endereço).
- Verificação: `npm run typecheck` e `tsc -p tsconfig.tests.json` sem erros; `rotas-web`, `lgpd-navegador`,
  `interface-busca-servidor`, `interface-rascunhos`, `interface-dtc`, `interface-cargas`, `interface-usuarios`,
  `interface-ajustes-visuais`, `interface-componentes` e `referencias-transferencia` verdes; caso de redirecionamento
  de `tests/dtc.test.ts` verde. Logs `f6-*`.
- Sem mudança na API, no banco, nos modelos do PDF ou na matriz de permissões.
- Revisão da fatia 6 (30/11/2026) — achados corrigidos, cada comportamento com teste (logs `f6-rev-*`):
  - Aviso de sucesso do Voltar depois do F5: sem lista anterior na memória (F5, login, endereço colado), a chave do
    documento passa a ser a da lista a que o Voltar leva (`{grupo}|rascunhos|`, a mesma de `baseLista`), e não
    `{grupo}|direto`; a tela não remonta e "DOF conferida…", "Rascunho devolvido…" e "DOF devolvida ao autor…" ficam
    visíveis. Teste: F5 no documento antes de Conferir e na revisão antes de devolver (`interface-rascunhos`, "confere
    a prévia revisada…").
  - Voltar/Avançar com saída recusada: cada entrada guarda a posição na pilha (`indiceSisdoc` no `history.state`,
    só um número, gravado por `aplicar` no push, no replace e na entrada externa); recusada a saída, `history.go`
    desfaz o movimento e o `hashchange` do movimento original é ignorado (sem segunda confirmação). A entrada da lista
    (com o `history.state` dela) fica intacta. Hash digitado (entrada nova, sem posição) continua voltando por
    `replaceState`. Teste: Voltar recusado, depois Voltar aceito chega à lista e Avançar reabre o documento.
  - Auditoria: ação sem sublinhado (`login`, `logout`) passa a ir e voltar pelo endereço (`/^[a-z]+(?:_[a-z]+)*$/`);
    casos novos na ida e volta de `rotas-web`.
  - LGPD: o login depois da sessão expirada só volta ao endereço anterior para o mesmo usuário; outro usuário começa
    em `#/inicio` (o `history.state` com `pessoaNova` é descartado), como depois de "Sair". Teste: troca de usuário
    depois da expiração não abre nem lê a ficha (`interface-busca-servidor`).
  - Foco: o título recebe o foco também nas trocas de entidade dentro da mesma chave (Início → Resultados → Ficha,
    lista → documento): `aplicar` compara tela + entidade (sem sub-rota) e não só a chave; a busca nova também leva
    ao título "Resultados da busca" (o campo do Início só tem `autoFocus` no Início); o documento aberto pela linha
    recebe `focarTitulo`. O título da área (Dados, Administração) tem a classe `titulo-area` e não é alvo do foco.
    Testes em `interface-busca-servidor`, `interface-rascunhos` e `interface-cargas`.
  - Glossário: "Histórico" → "Documentos emitidos" no cabeçalho da tela, em "Voltar a Documentos emitidos", nos estados
    de carregamento e erro e nas mensagens de emissão ou cancelamento não confirmados ("Consulte Documentos emitidos
    antes de tentar novamente."), também na emissão em fila. A seção "Importação" de Dados e o cabeçalho "Importação
    de dados" passam a "Importar planilhas", como o título da aba e o subtítulo do menu.
  - Trilha: continua adiada; virou a tarefa T124a da fatia 7 (ver T114).
  - Verificação da revisão: `npm run typecheck` e `tsc -p tsconfig.tests.json` sem erros; `rotas-web`,
    `interface-busca-servidor`, `interface-cargas`, `interface-rascunhos`, `referencias-transferencia`,
    `lgpd-navegador`, `interface-dtc`, `interface-usuarios`, `interface-ajustes-visuais` e `interface-componentes`
    verdes; os testes novos do Voltar recusado e do aviso depois do F5 falham com o código anterior
    (`f6-rev-prova-falha.log`). Baseline visual regerada (`f6-rev-visual-baseline.log`).
- T119 (PR, CI, merge e Produção) fica com o responsável.

**Checkpoint**: navegação por endereço próprio; LGPD no navegador verificada por teste.

---

## Phase 7: User Story 1 — Ficha em abas e históricos em tabela (fatia 7) (P1) 🎯 MVP (fecha US1)

**Goal**: resultados agrupados por pessoa; ficha com faixa fixa e abas Resumo, Histórico
funcional, Histórico financeiro (Salário, Comissão, Vantagem, sem somatório), Dependentes e
Documentos; históricos em tabela com filtro (US1 cena 3, FR-006 a FR-009, SC-003). Sem
mudança na API.

**Independent Test**: buscar por CPF, matrícula e nome; abrir a ficha, filtrar o funcional por
"Férias" e ler 20 registros em até 2 telas a 1366x768; objetivo (a) em até 4 cliques.

### Tests for fatia 7 ⚠️ escrever primeiro; devem falhar

- [X] T120 [US1] Em `tests/interface-busca-servidor.test.ts`, provar: resultados agrupados por pessoa com CPF mascarado e vínculos como etiquetas clicáveis; busca por CPF ou matrícula com uma única pessoa abre a ficha direto (FR-006); faixa fixa com nome, CPF mascarado, seletor de vínculo, "Nova DOF", "Nova DTC ▾" e "a partir da última emitida" (que chama `POST /documentos/:id/copia`); abas Resumo, Histórico funcional, Histórico financeiro, Dependentes e Documentos (FR-007); filtro "Férias" mostra só esses registros com rótulos legíveis ("Data de início", "Terço constitucional") e acentos (US1 cena 3; FR-008); financeiro agrupado em Salário, Comissão e Vantagem com valores em R$ e **sem** somatório (FR-009)
- [X] T121 [P] [US1] Criar `tests/fluxos-cliques.test.ts` *(NOVO)* (Playwright, massa fictícia, contando cada `click` e tecla de ação a partir de uma tela qualquer depois do login, além de motivos, gravações e trocas de aba; quickstart roteiro 9): objetivo (a) achar servidor e ler os históricos em até 4 cliques; 20 registros do funcional em até 2 telas de rolagem a 1366x768 (SC-003)

### Implementation for fatia 7

- [X] T122 [P] [US1] Criar `apps/web/src/cadastro/rotulos-historico.ts` *(NOVO)* com os rótulos legíveis e a forma de exibição (acentos, R$) dos tipos e campos do histórico funcional e financeiro, sem mudar o dado gravado (FR-008)
- [X] T123 [US1] Em `apps/web/src/cadastro/servidores.tsx`, agrupar os resultados por pessoa com vínculos como etiquetas e abrir a ficha direto quando houver uma pessoa (FR-006)
- [X] T124 [US1] Em `apps/web/src/cadastro/detalhe.tsx` e `apps/web/src/compartilhado/abas.tsx` (abas com rota opcional), montar a faixa fixa e as 5 abas com sub-rota `aba`/`vinculo` por `replaceState`; "a partir da última emitida" por `POST /documentos/:id/copia` (FR-007)
- [X] T124a [US1] *(saiu de T114, fatia 6)* Em `apps/web/src/aplicacao/app.tsx`, trilha mínima derivada da `Rota` (grupo › aba › documento; Servidores › Ficha; Dados/Administração › seção) em `<nav aria-label="Trilha">` com `aria-current="page"` no último item, cada nível acima acionável; teste em `tests/interface-busca-servidor.test.ts` (ficha por endereço) e em `tests/interface-rascunhos.test.ts` (revisão por endereço) e cenários visuais regerados com T126 (plan.md:456)
- [X] T125 [US1] Em `apps/web/src/cadastro/referencias.tsx`, históricos em tabela ordenada por data, filtro por tipo, rótulos de T122, financeiro agrupado sem somatório, tabelas largas rolando no contêiner com a primeira coluna fixa (FR-008, FR-009); com T123 e T124 faz passar T120 e T121
- [X] T126 [US1] Acrescentar os cenários visuais das 5 abas a 1366x768 e a 1024x768 em `tests/visual/cenarios.ts`, rodar `npm run test:visual` e regerar `tests/visual/baseline.json` (SC-006)
- [X] T127 [US1] Implantação da fatia 7: PR próprio, CI verde, merge e atualização da Produção pelo procedimento normal ([docs/INSTALACAO.md](../../docs/INSTALACAO.md) §8). Pronto quando: objetivo (a) em até 4 cliques, sem rolagem longa

**Notas de execução da fatia 7 (30/11/2026)** — divergências entre o texto das tarefas e o código ou a
decisão vigente, e decisões tomadas onde a spec não cobria (sempre a opção com menos dado exposto):

- TDD: os casos novos de `tests/interface-busca-servidor.test.ts` (agrupamento por pessoa, ficha direta por CPF ou
  matrícula, faixa e abas com filtro "Férias" e financeiro sem somatório, "a partir da última emitida", trilha da ficha
  por endereço), o arquivo novo `tests/fluxos-cliques.test.ts` e a trilha da revisão em `tests/interface-rascunhos.test.ts`
  rodaram contra o código da origin/main antes da implementação (`f7-antes-busca-fluxos.log`: 15 falhas em 23 casos,
  inclusive os casos antigos que já usavam as etiquetas novas; `f7-antes-rascunhos-trilha.log`: falha na faixa da ficha).
- T122 — `cadastro/rotulos-historico.ts`: rótulos dos 16 tipos do funcional e dos 3 grupos do financeiro (os códigos
  dos `CHECK` do banco), rótulos das colunas ("Data de início", "Terço constitucional", "Situação das férias"...),
  datas em dd/mm/aaaa, situação das férias (Gozadas, Parcial, Programada), terço (Sim, Não) e valores em R$ formatados
  do texto, sem ponto flutuante. **Decisão:** só apresentação, sem reinterpretar: código desconhecido aparece como veio;
  o filtro manda à API o código gravado (`tipoRegistro`, que a API já aceitava).
- T123 — resultados: uma linha por pessoa (Nome, CPF mascarado, Vínculos), com os vínculos como etiquetas clicáveis
  ("15-1 · vínculo 1 · Cargo · Situação"); a etiqueta abre a ficha naquele vínculo e recebe o foco na volta. A busca por
  CPF ou matrícula com uma só pessoa abre a ficha direto (como já fazia); **decisão** (auditoria, objetivo (a)): com mais
  de um vínculo nos resultados, a ficha abre sem vínculo escolhido e pede a escolha. **Decisões:** o órgão saiu da
  etiqueta (fica na ficha); por nome, mesmo uma só pessoa continua na lista (FR-006 fala de CPF ou matrícula); o
  agrupamento é por página de 50 vínculos (a paginação da API é por vínculo), então uma pessoa no limite entre duas
  páginas aparece nas duas.
- T124 — ficha (`cadastro/detalhe.tsx`): faixa fixa (sticky abaixo do cabeçalho; rola com a página abaixo de 900 px de
  largura ou 620 px de altura, para não tomar a área de leitura com zoom alto) com nome, CPF parcialmente mascarado (D8),
  seletor único de vínculo (substitui "Calcular DOF" por vínculo e o seletor "Vínculo para DTC"), "Nova DOF", "Nova DTC ▾"
  (o grupo "Tipo da nova DTC" com "Nova DTC IPAM, Comissionado ou INSS", glossário) e "Nova DOF a partir da última
  emitida", com o motivo "Escolha o vínculo." ao lado dos botões desabilitados. Abas Resumo, Histórico funcional,
  Histórico financeiro, Dependentes e Documentos com `compartilhado/abas.tsx` (tablist/tab, setas, Home, End; nova opção
  `montarAoAbrir`: cada aba só lê a API quando aberta pela primeira vez). A aba vai ao endereço por `replaceState`
  (Resumo, a padrão, não é escrita); F5, Voltar e Avançar mantêm pessoa, vínculo e aba. **Decisões:**
  - ações de criação ocultas para quem não tem `criar_rascunho` (o admin), com a frase do perfil (auditoria R3); o
    cálculo sem gravar do admin continua só pelo endereço `#/dofs/nova?vinculo=`;
  - o CPF completo do titular aparece só no "Cadastro completo" do Resumo, recolhido e lido (consulta auditada
    `referencias_consultadas`, tipo `dependentes`, limite 1) só quando aberto; o CPF dos dependentes aparece
    parcialmente mascarado (antes, completo);
  - "a partir da última emitida" é só da DOF (o contrato cita `POST /documentos/:id/copia`; a cópia da DTC fica fora) e
    fica sempre visível para quem cria rascunho, com o vínculo escolhido: ao clicar, lê "Documentos deste servidor"
    (até 10 páginas de 25), escolhe a DOF emitida mais recente do vínculo pelo `atualizadoEm`, confirma no diálogo
    único com o número e só então cria a cópia e abre `#/dofs/{id}` com o aviso da origem; sem DOF emitida, avisa
    "Nenhuma DOF emitida deste vínculo para copiar.". **Pendência:** a API não informa a data da emissão nem a última
    emissão por vínculo na lista da ficha; mostrar o botão só quando existe emissão exigiria ler os documentos ao abrir
    a ficha (mais leitura auditada) ou campo novo na API.
- T124a — trilha em `aplicacao/app.tsx`: `<nav aria-label="Trilha">` acima da tela, derivada da rota exibida, com
  `aria-current="page"` no último nível e os de cima como botões (com a proteção de saída): "DOFs › Rascunhos",
  "DOFs › Conferidas › Revisão de DOF", "DOFs › {aba de origem} › DOF em rascunho", "DOFs › Nova DOF",
  "Servidores › Ficha do servidor", "Dados › {seção}", "Administração › {seção}". **Decisões:** telas de um nível só
  (Início, Resultados, Documentos emitidos, "Sem acesso") não têm trilha; no documento aberto por endereço (F5, link
  colado) a aba de origem é desconhecida e o nível do meio não aparece, em vez de inventar "Rascunhos"; a revisão
  mostra sempre "Conferidas".
- T125 — `cadastro/referencias.tsx`: históricos em tabela (uma linha por registro, colunas só com valor na página, a
  primeira — data de início — fixa na rolagem horizontal do contêiner focável), na ordem da API (data de início, do
  mais antigo ao mais recente), filtro "Tipo de registro" no funcional e grupos Salário, Comissão e Vantagem no
  financeiro (cada grupo com a própria leitura `tipoRegistro` e paginação, filtro para um grupo só), sem somatório e
  sem a palavra "total". A paginação só aparece quando há mais de uma página. **Pendência:** a API ordena do mais antigo
  ao mais recente e pagina só para a frente; ler primeiro os 20 mais recentes de um vínculo com mais de 50 registros
  exige ordem decrescente no endpoint (mudança de API, fora desta fatia). O SC-003 (20 registros em até 2 telas a
  1366x768) é medido em `tests/fluxos-cliques.test.ts` com 20 registros.
- T121 — `tests/fluxos-cliques.test.ts`: a partir de `#/dofs/rascunhos`, conta cada clique e cada Enter, motivos,
  gravações (requisições que não são GET) e trocas de aba. Objetivo (a) por nome: Enter, etiqueta, Histórico funcional,
  Histórico financeiro = 4 cliques, 0 motivos, 0 gravações; por CPF de uma só pessoa: 3. O fim do 20º registro do
  funcional fica a até 2 × 768 px do topo da página, sem rolagem horizontal.
- Testes adaptados à ficha nova (etiquetas "Abrir ficha de…", faixa, abas): `interface-busca-servidor`,
  `interface-rascunhos`, `interface-dtc`, `interface-ajustes-visuais`, `lgpd-navegador` (agora também com o vínculo
  escolhido e a aba no endereço) e `referencias-transferencia` (a massa de 52 linhas passou a ter uma pessoa por linha).
- T126 — cenários visuais: saem `documentos-servidor`, `referencias-cadastro` e `referencias-financeiro` (a ficha
  antiga) e entram `ficha-resumo` (com o cadastro completo aberto), `ficha-funcional`, `ficha-financeiro`,
  `ficha-dependentes` e `ficha-documentos`, abertos pelo endereço com `vinculo` e `aba`, só a 1366x768 e a 1024x768
  (campo novo `viewports` no cenário), nos estados dados e texto longo; `ficha-servidor` e `ficha-por-endereco` passam a
  esperar as abas. As fixtures ganharam registros de histórico por tipo e grupo e um dependente fictício.
- Sem mudança na API, no banco, nos modelos do PDF ou na matriz de permissões.
- Verificação (30/11/2026): `npm run typecheck` e `tsc -p tsconfig.tests.json` sem erros; `interface-busca-servidor`,
  `fluxos-cliques`, `interface-rascunhos`, `interface-dtc`, `interface-ajustes-visuais`, `lgpd-navegador`,
  `referencias-transferencia`, `rotas-web` e `interface-componentes` verdes (`f7-depois-4.log`, `f7-depois-rascunhos.log`,
  `f7-final-busca-fluxos.log`). Baseline visual regerada com `SISDOC_VISUAL_PHASE=baseline` (62/62 cenários, 1.658 capturas,
  nenhuma ocorrência automatizada: axe, rolagem horizontal, fonte menor que 13 px, datas ISO, mais de uma ação primária;
  `f7-visual-baseline.log`) e capturas das 5 abas, dos resultados e do Resumo do admin revistas. Logs `f7-*`.
- T127: fatia 7 implantada na Produção em 30/11/2026 (marcada na fatia 8).

- Revisão da fatia 7 (30/11/2026) — achados confirmados e corrigidos:
  - Leituras em segundo plano na troca de vínculo (princípio VII): com `montarAoAbrir`, a aba já aberta continua
    montada oculta, e os históricos (com `key` do vínculo) e o "Cadastro completo" recolhido acompanhavam o vínculo da
    faixa, repetindo até 5 consultas auditadas (`referencias_consultadas`, que também trazem o cadastro completo) sem o
    operador ver nada. **Correção:** a ficha guarda o vínculo com que cada histórico foi exibido e só passa o novo quando a
    aba volta a ser exibida (a aba oculta não relê; ao voltar, relê só o vínculo novo); o "Cadastro completo" desmonta ao
    ser recolhido (`onToggle` acompanha `open`) e, aberto, fixa o vínculo da leitura (o cadastro é da pessoa: a troca de
    vínculo não relê). JSDoc de `Abas` e da ficha ajustados.
  - O "Cadastro completo" sem vínculo escolhido lia e auditava o 1º vínculo da pessoa: agora pede "Escolha o vínculo na
    faixa acima para ver o cadastro completo." e só lê o vínculo escolhido. **Pendência (mudança de API, fora desta
    fatia):** não há consulta só do cadastro; a leitura usa `tipo=dependentes&limite=1`, então a auditoria registra
    consulta de dependentes do vínculo e o primeiro dependente chega decifrado na resposta (não é exibido). Resolver com
    um tipo `cadastro` (ou `limite=0`) no endpoint, auditado como consulta do cadastro.
  - Teste novo em `interface-busca-servidor`: pessoa com 2 vínculos e um dependente com CPF; abre os históricos e o
    cadastro no vínculo 1, troca para o 2 no Resumo e confere que nenhuma consulta de referências sai até cada aba (ou o
    cadastro) voltar a ser exibida; confere o CPF do dependente mascarado (`mascararCpf`) e nunca completo.
    `lgpd-navegador` passa também por Histórico financeiro, Dependentes, Documentos e o "Cadastro completo" aberto, com
    o nome e o CPF do dependente (com e sem pontuação, e mascarado) e um valor financeiro da massa entre os proibidos.
  - Resultados por pessoa: o `overflow-wrap: anywhere` de `.tabela td` quebrava o nome no meio da palavra quando as
    etiquetas de vínculo tomavam a largura (lista longa). A coluna Nome ganhou largura mínima e quebra só entre palavras.
  - Faixa da ficha: `.painel label` vencia `.faixa-vinculo` (display block e margem de 16 px), desalinhando o seletor
    dos botões e alongando a faixa fixa; a regra passou a `.faixa-ficha .faixa-vinculo`.
  - Verificação: `npm run typecheck` e `tsc -p tsconfig.tests.json` sem erros; `interface-busca-servidor`,
    `lgpd-navegador`, `fluxos-cliques`, `interface-ajustes-visuais`, `referencias-transferencia`, `interface-dtc` e
    `interface-rascunhos` verdes (`f7-rev-testes1.log` a `f7-rev-testes3.log`); baseline visual regerada
    (`f7-rev-visual-baseline.log`): 62/62 cenários.

**Checkpoint**: US1 completa (cenas 1 a 5) — fim do MVP.

---

## Phase 8: User Story 5 — Início "Minhas pendências", painel do admin e "Continuar de onde parei" (fatia 8) (P2)

**Goal**: cartões de pendências por perfil, contadores no menu, painel do admin e recentes só
com identificadores (US5, FR-003 contadores, FR-023, FR-024).

**Independent Test**: entrar como cada perfil com pendências fictícias e conferir cartões,
contadores e destinos; fechar e reabrir o navegador e ver os recentes, sem nome ou CPF no
armazenamento.

### Tests for fatia 8 ⚠️ escrever primeiro; devem falhar

- [X] T128 [US5] Criar `tests/pendencias.test.ts` *(NOVO)* (cluster descartável, com `tests/apoio/documentos-sinteticos.ts`), provando `GET /pendencias` ([contracts/pendencias.md](contracts/pendencias.md) §1): analista com 2 DTCs devolvidas → `devolvidasAMim.DTC = 2` (US5 cena 1); coordenador com 1 DOF encaminhada → `aguardandoMinhaConferencia.DOF = 1` e `unicoDocumentoId` preenchido, que fica `null` quando o total ≠ 1; rascunhos de terceiros fora de `meusRascunhos`; contagens consistentes com `GET /documentos/lista` para o próprio autor; `aguardandoMinhaConferencia` só para quem tem `receber_encaminhamento`; `prontasParaEmitir` do analista = os próprios conferidos (fatia 3); `modeloAprovado` falso sem aprovação; admin com todas as filas `null`; nenhuma linha de auditoria gravada (P7); 401 sem sessão
- [X] T129 [US5] No mesmo `tests/pendencias.test.ts`, provar `GET /recentes` (até 5 `item` `s:`, `d:`, `t:`; rótulos só na resposta; itens sem acesso em `descartados`; auditoria `recentes_consultados` por pessoa resolvida) e `GET /admin/painel` (só admin, 403 aos demais; última carga, atualização automática, usuários bloqueados por `bloqueado_ate > now()`, exclusões pendentes e "com falha" = `status = 'pendente' AND erro_sanitizado IS NOT NULL`; sem dado pessoal; sem auditoria) ([contracts/pendencias.md](contracts/pendencias.md) §2–§3; US5 cena 3)
- [X] T130 [P] [US5] Em `tests/contratos.test.ts`, provar `pendenciasSchema`, o schema de `/recentes` e `painelAdminSchema` ([contracts/pendencias.md](contracts/pendencias.md))
- [X] T131 [P] [US5] Criar `tests/interface-inicio.test.ts` *(NOVO)*: cartões por perfil (analista: Meus rascunhos, Devolvidas a mim, Encaminhadas por mim, Prontas para emitir; coordenador: também Aguardando minha conferência; admin: painel) (FR-023; US5 cenas 1–3); cartão com um só documento abre o documento, senão a lista filtrada; contadores "Devolvidas a mim" e "Aguardando minha conferência" no menu (FR-003); aviso de modelo sem aprovação no cartão (FR-018); "Continuar de onde parei" guarda em `localStorage` `sisdoc:recentes:{usuarioId}` só `{ t, id, v?, em }` e sobrevive a fechar e reabrir (US5 cena 4; FR-024); atualização ao entrar, ao focar e no evento `sisdoc:alteracao`, sem polling

### Implementation for fatia 8

- [X] T132 [P] [US5] Criar `packages/contratos/src/pendencias.ts` *(NOVO)* com `pendenciasSchema`, o schema de recentes e `painelAdminSchema` e exportar em `packages/contratos/src/index.ts`; faz passar T130
- [X] T133 [US5] Em `apps/api/src/documentos/lista-documentos.ts`, extrair o CTE `classificados` para uma função compartilhada, sem mudar o resultado de `GET /documentos/lista` (testes atuais verdes)
- [X] T134 [US5] Criar `apps/api/src/documentos/pendencias.ts` *(NOVO)* com o serviço e o controlador de `GET /pendencias`, `GET /recentes` e `GET /admin/painel` (permissões `consultar_documentos` e `administrar_importacao`) e registrá-lo em `apps/api/src/documentos/documentos.module.ts` ([contracts/pendencias.md](contracts/pendencias.md) §1–§3); faz passar T128 e T129
- [X] T135 [US5] Criar `apps/web/src/inicio/` *(NOVO)*: `inicio.tsx` (cartões por perfil), `painel-admin.tsx` e `recentes.ts` (leitura e escrita em `localStorage` em `try/catch`, validação Zod na leitura, só identificadores; rótulos de `GET /recentes`), com as chamadas em `apps/web/src/infraestrutura/documentos.api.ts`; ligar em `#/inicio` e os contadores no menu de `apps/web/src/aplicacao/app.tsx`; faz passar T131
- [X] T136 [US5] Acrescentar um cenário visual do Início por perfil em `tests/visual/cenarios.ts`, rodar `npm run test:visual` e regerar `tests/visual/baseline.json`
- [X] T137 [US5] Implantação da fatia 8: PR próprio, CI verde, merge e atualização da Produção pelo procedimento normal ([docs/INSTALACAO.md](../../docs/INSTALACAO.md) §8). Pronto quando: US5 cenas 1 a 4; nenhum contador conta rascunho de terceiros como "meu"

**Notas de execução da fatia 8 (30/11/2026)** — divergências entre o texto das tarefas e o código ou a
decisão vigente, e decisões tomadas onde a spec não cobria (sempre a opção com menos dado exposto):

- TDD: `tests/pendencias.test.ts` (novo), os casos novos de `tests/contratos.test.ts` e `tests/interface-inicio.test.ts`
  (novo) rodaram contra o código da origin/main antes da implementação (`f8-antes-pendencias.log`: 6 de 6 falham com
  404 nas rotas novas, com a massa montada no cluster descartável; `f8-antes-contratos-interface.log`: 4 casos de contrato e
  7 de interface falham — esquemas ausentes, Início sem cartões, sem contadores no menu, sem painel e sem recentes).
- `tests/apoio/documentos-sinteticos.ts` (T003) não existe: `tests/pendencias.test.ts` monta a massa com os auxiliares
  atuais (`servico-descartavel`, `fonte-sintetica`) e as rotas da API (DOF e DTC criadas, encaminhadas, devolvidas e
  conferidas pelo autor), como `tests/encaminhamento-dof.test.ts`; o ciclo de exclusões fica desligado no teste
  (`SISDOC_WORKER_EXCLUSAO=desligado`) para o painel contar as pendentes.
- T132 — `packages/contratos/src/pendencias.ts`: `pendenciasSchema` (com `refine`: `unicoDocumentoId` preenchido se e
  somente se DOF + DTC = 1), `itemRecenteSchema`, `consultaRecentesSchema` (até 5), `recentesSchema`,
  `recenteArmazenadoSchema` (o item do `localStorage`, estrito: `{ t, id, v?, em }`, `v` só no servidor) e
  `painelAdminSchema`. **Decisões:** as situações do painel são enums em vez de texto livre (`ultimaCarga.situacao` =
  os valores do `CHECK` de `importacao.carga`; `atualizacaoAutomatica.situacao` = `nao_configurada`, `suspensa`,
  `com_falha`, `atrasada`, `em_dia`); `situacao` dos recentes continua `string | null` como no contrato, mas a API só
  devolve a aba do documento (`rascunhos`, `encaminhadas`, `devolvidas`, `conferidas`, `situacaoRecenteSchema`) ou `null`
  no servidor, e a web ignora qualquer outro valor.
- T133 — `lista-documentos.ts`: o CTE virou `sqlClassificados(filtro)`, e a visibilidade das abas e a regra de linha de
  "Emitir" viraram `regraVisibilidade` e `regraLinhaEmitir`, usadas pela lista e pelas pendências (a classificação ganhou
  só a coluna `encaminhado_por`). Testes atuais da lista verdes (`encaminhamento-dof`, `dtc`, `emissao`;
  `f8-depois-listas-api.log`, 80/80). **Defeito achado e corrigido:** com um rascunho de DOF de outro autor sem
  encaminhamento, a lista do coordenador respondia 500 (`acoes.conferir` = `null`: a comparação com o destinatário nulo
  dava `null` no SQL, e o esquema exige booleano). `conferir`, `devolver` e `emitir` passaram a `COALESCE(..., false)`,
  sem mudar nenhum valor verdadeiro ou falso. O caso do coordenador em `tests/pendencias.test.ts` falhava com o 500 antes
  da correção (`f8-depois-api.log`).
- T134 — `apps/api/src/documentos/pendencias.ts` (`PendenciasService`, `PendenciasController`, registrados em
  `documentos.module.ts`; `tests/modulos-api.test.ts` lista o controlador novo):
  - `GET /pendencias` (`consultar_documentos`): uma consulta sobre as linhas visíveis (mesma visibilidade da lista).
    `encaminhadasPorMim` conta pelo `encaminhado_por` (DTC incluída, B2 já existe); `aguardandoMinhaConferencia` pelo
    destinatário; prontas = conferidas com a regra de linha de "Emitir", separadas pela fonte alterada. Cartão `null`
    quando a matriz não dá a ação (`criar_rascunho` para os três de quem prepara, `receber_encaminhamento`, `emitir`):
    o admin recebe todos nulos. `modeloAprovado` por tipo pela mesma condição da emissão (regra vigente + template oficial
    + `aprovacao_modelo`). Sem auditoria.
  - `GET /recentes` (`consultar_documentos`): `item` repetido, até 5, só no formato do contrato (400 para o resto, sem
    eco do valor); repetidos são unidos. Servidor: a pessoa e, se pedido, o vínculo **dela**; documento: só os ativos
    (rascunho ou conferido) que a lista desta sessão mostra, do grupo pedido (`d:` DOF, `t:` DTC). Emitidos, sem acesso,
    inexistentes ou com tipo trocado vão para `descartados`, sem motivo. Rótulos: "Nome · matrícula M · vínculo N" e
    "DOF · Nome · matrícula M · vínculo N" (o contrato dava o formato só como exemplo). Auditoria `recentes_consultados`
    uma linha por pessoa resolvida (entidade `pessoa`, com `pessoa_id`); sem pessoa resolvida, nenhuma linha.
  - `GET /admin/painel` (`administrar_importacao`; 403 aos demais): última carga por `iniciada_em` (`em` = conclusão ou
    início) com o número de `carga_ocorrencia`, situação da atualização automática pela configuração do serviço e por
    `pull_estado`, usuários com `bloqueado_ate > now()` e exclusões pendentes. **Decisão (sem mudar o banco):** o papel
    do aplicativo não tem `SELECT` em `exclusao_documento.erro_sanitizado`; a única escrita dessa coluna
    (`registrar_falha_exclusao_documento_admin`) também incrementa `tentativas`, que ele lê, e a conclusão zera o erro.
    Por isso "com falha" = `status = 'pendente' AND tentativas > 0`, equivalente à regra do contrato; o teste grava a
    falha pela função do banco. Sem auditoria e sem dado pessoal.
- T135 — `apps/web/src/inicio/`:
  - `inicio.tsx`: "Minhas pendências" com cartões (`h4`) por perfil — analista: Meus rascunhos, Devolvidas a mim,
    Encaminhadas por mim, Prontas para emitir; coordenador: Aguardando minha conferência e Prontas para emitir primeiro,
    depois os de quem prepara; "Conferidas com dados alterados" só quando há alguma. Cada cartão mostra o total e
    "DOF n · DTC n"; um documento só → botão "Abrir a DOF/DTC" (o documento; o conferido abre na revisão); um grupo só →
    "Ver as DOFs/DTCs" (a lista da aba); os dois grupos → um botão por grupo. Nome acessível com a contagem
    ("Devolvidas a mim (2): ver as DTCs"). Aviso "Emissão indisponível: modelo aguardando aprovação (tipos)" nos cartões
    Aguardando minha conferência e Prontas para emitir quando há documento de tipo sem aprovação (FR-018); na DTC, só
    os tipos que o cartão conta (`tiposDtc`, acrescentado na revisão; ver abaixo).
  - `painel-admin.tsx`: Última importação (situação, canal, data, problemas para conferir, "Ver importações
    realizadas"), Atualização automática (situação e próxima, "Abrir atualização automática"), Usuários bloqueados
    ("Abrir usuários") e Exclusões de documentos (pendentes e com falha; sem destino: a tela de emitidos com "Exclusão em
    andamento" é da fatia 9). O admin não vê filas nem contadores e não chama `/pendencias`.
  - `recentes.ts`: `sisdoc:recentes:{usuarioId}`, até 5 itens `{ t, id, v?, em }`, leitura e escrita em try/catch e
    leitura validada por `recentesArmazenadosSchema`; conteúdo inválido é ignorado **e apagado**; itens descartados pela
    API saem do armazenamento. A aplicação registra o item ao exibir a ficha (com o vínculo) ou um documento/revisão por
    endereço (só identificadores da rota). "Continuar de onde parei" aparece para todos os perfis (não é fila) e chama
    `GET /recentes` uma vez por abertura do Início, só quando há itens guardados: sem itens, o Início continua sem pedir
    dado pessoal (US1 cena 2). O nome existe só na memória da tela.
  - `app.tsx`: uma leitura de `/pendencias` serve o Início e os contadores — ao entrar no sistema, ao voltar ao Início
    vindo de outra tela, no `focus` da janela e no `sisdoc:alteracao`; sem `setInterval`. A falha não usa a faixa global
    (o Início mostra o erro com "Tentar de novo" e o menu fica sem contadores); 401 segue para a sessão expirada.
    Contadores logo abaixo de "Início" no menu: "Devolvidas a mim: n" e, só com `receber_encaminhamento`, "Aguardando
    minha conferência: n"; o nome acessível dos itens do menu não muda. **Decisão:** o contador vai ao mesmo destino do
    cartão quando há um documento ou um grupo só; com zero ou com os dois grupos, vai ao Início (onde os cartões separam).
    Os documentos abertos pelos cartões levam a aba como dica, como a ficha (fatia 5). Voltar, Avançar e F5 seguem as
    regras das fatias 6 e 7 (cartões navegam por `pushState`).
  - **Pendência:** "a lista filtrada" é a aba da lista do grupo (`#/dofs/{aba}`, `#/dtcs/{aba}`); a lista não tem filtro
    "só os meus", então para o coordenador a aba Rascunhos (visibilidade) mostra também rascunhos de terceiros, embora o
    cartão conte só os dele. Um filtro de autor exigiria parâmetro novo em `GET /documentos/lista` e na rota.
  - **Pendência:** o documento além da primeira página (50) da aba continua sem abrir pelo endereço (já registrada na fatia 6).
- Testes adaptados: os mocks próprios de `interface-busca-servidor`, `interface-dtc`, `interface-rascunhos` e
  `fluxos-cliques` respondem às leituras do Início por `tests/apoio/inicio-simulado.ts` (zeros); a fixture visual ganhou
  `pendencias`, `recentes` e `admin/painel`; as verificações de armazenamento passaram a aceitar só a chave dos recentes
  com `{ t, id, v?, em }` (e o regex de CPF ignora UUIDs); em `interface-rascunhos`, os cliques nas abas da lista ficaram
  restritos ao `main`/navegação das abas (o menu agora tem "Devolvidas a mim").
- T136 — cenários visuais: `inicio` (os três perfis, estados dados, vazio, carregando, erro e texto longo, com zoom) e
  `inicio-recentes` (itens guardados no navegador, rótulos da fixture); baseline regerada com `SISDOC_VISUAL_PHASE=baseline`
  (63/63 cenários, 1.730 capturas, nenhuma ocorrência automatizada; `f8-visual-baseline.log`) e capturas revistas (cartões do
  analista e do coordenador com o aviso do modelo, painel do admin, erro com "Tentar de novo", recentes a 1920 e a 1024).
- Verificação: `npm run typecheck` e `tsc -p tsconfig.tests.json` sem erros; `pendencias`, `contratos`, `modulos-api`,
  `encaminhamento-dof`, `dtc`, `emissao`, `interface-inicio`, `interface-ajustes-visuais`, `interface-componentes`,
  `interface-busca-servidor`, `interface-rascunhos`, `interface-dtc`, `lgpd-navegador`, `fluxos-cliques`,
  `referencias-transferencia`, `interface-cargas`, `interface-usuarios` e `rotas-web` verdes. Logs `f8-*`.
- **Revisão da fatia 8 (30/11/2026)** — achados confirmados corrigidos, com teste:
  - (0, LGPD) `tests/lgpd-navegador.test.ts` volta ao Início no fim do roteiro, com "Continuar de onde parei" preenchido
    pelos rótulos da fixture ("Servidor fictício visual · matrícula 15 · vínculo 1" e "DOF · ..."), e abre a DOF e a ficha
    pelos recentes; os três rastros novos passam por `conferir()` (título, endereço, `history.state`, `localStorage` e
    `sessionStorage`) nos três perfis.
  - (1, LGPD) `tests/interface-inicio.test.ts`: no mesmo contexto e na mesma página, o analista A abre ficha e DOF, sai,
    e o usuário B entra (sessão fictícia com outro `usuarioId`): o Início de B não chama `GET /recentes`, mostra o estado
    vazio, a chave de A fica intacta e separada, o que B abre vai para `sisdoc:recentes:{B}` e o Início de B pede só os
    itens de B. O código já separava por chave; o caso protege contra regressão.
  - (2, interface) "Tentar de novo" das pendências tira a falha antes de pedir de novo (`tentarDeNovoPendencias` em
    `app.tsx`): sem dados, o Início volta a "Carregando" e mostra o erro de novo se a nova tentativa falhar. Com números na
    tela e releitura (foco ou `sisdoc:alteracao`) com falha, os cartões ficam e aparece o aviso "Não foi possível atualizar
    as pendências: os números abaixo e os do menu podem estar desatualizados." (`role="status"`) com "Tentar de novo". Os
    contadores do menu não mudam de texto (o nome acessível fica o mesmo); o aviso fica no Início. Teste com rota fictícia
    que falha e segura a resposta (sem espera por tempo).
  - (3, interface) `contagemPendenciaSchema` ganhou `tiposDtc` (tipos das DTCs contadas, sem repetir, em ordem; vazio só
    quando DTC = 0, com `refine`). A API agrega `array_agg(DISTINCT tipo)` na mesma consulta das contagens; a web cita no
    aviso do modelo só os tipos que o cartão tem. Contrato atualizado em [contracts/pendencias.md](contracts/pendencias.md);
    casos novos em `contratos`, `pendencias` (DTC IPAM e DTC INSS de um mesmo autor) e `interface-inicio` (DTC IPAM pronta
    sem aviso com a DTC INSS sem aprovação). Fixtures (`visual/fixtures.ts`, `apoio/inicio-simulado.ts`) com `tiposDtc`.
  - (4, interface) O `focus` da janela não relê as pendências quando o foco só foi a um quadro da página (a prévia,
    iframe) e voltou: no `blur` da janela, se o foco foi para um `HTMLIFrameElement`, o `focus` seguinte é ignorado.
    Teste com um iframe sandbox: três idas e voltas reais (a janela recebe `focus` em cada uma) sem leitura nova; blur e
    focus fora do quadro continuam relendo.
  - **Instabilidade achada e corrigida:** `interface-rascunhos` falhava em cerca de metade das execuções (já na
    implementação, `f8-depois-rascunhos.log`) em "Abrir ficha de": o `autoFocus` do campo de busca do Início, montado
    depois (tela carregada sob demanda), tirava o foco do campo do topo no meio do `fill`, e o texto ia para o campo do
    Início. É defeito real (quem começa a digitar no topo enquanto o Início carrega perde o foco). `BuscaGlobal` troca o
    `autoFocus` por foco ao montar só com o foco livre (página ou menu), a mesma regra do foco no título da tela.
    Diagnóstico com MutationObserver e eventos `input` (`f8-rev-diag-*.log`); depois da correção, três execuções verdes.
  - Verificação da revisão: `typecheck` e `tsc -p tsconfig.tests.json` sem erros; `interface-inicio`, `contratos`,
    `lgpd-navegador`, `pendencias`, `modulos-api`, `interface-rascunhos`, `interface-busca-servidor`, `fluxos-cliques`,
    `interface-dtc`, `interface-ajustes-visuais`, `referencias-transferencia`, `interface-cargas`,
    `interface-componentes` e `interface-usuarios` verdes; auditoria visual
    (`f8-rev-visual.log`): 63/63 cenários contra a baseline, sem regerar. Logs `f8-rev-*`.
- **Defeito achado na suíte final (01/12/2026):** depois do F5 num documento, se o operador clicava em DOFs antes de o
  rascunho chegar, a resposta atrasada reabria o documento por cima da lista (endereço e título já na lista). Era a
  falha rara de "Encaminhadas" no CI do Windows (também em main). `lista-documentos.tsx` cancela a abertura pendente
  quando o endereço deixa de ter documento. Teste novo em `interface-rascunhos` ("não reabre o documento do F5...")
  segura a resposta, falhava antes da correção e passa depois; o clique em "Encaminhadas" registra o estado da tela se
  falhar (`clicarAbaEncaminhadas`).
- Sem mudança no esquema do banco, nos modelos do PDF ou na matriz de permissões.
- T137: fatia 8 implantada na Produção em 01/12/2026, release v0.10.0 (marcada na fatia 9).

**Checkpoint**: Início como área de trabalho.

---

## Phase 9: User Story 6 — Documentos emitidos e Auditoria com busca no servidor (fatia 9) (P2)

**Goal**: "Documentos emitidos" busca no servidor por número, nome, matrícula, período, tipo e
situação, com paginação e "Mais ações" pelas flags (US6, FR-025, FR-026, SC-004); a auditoria
filtra no servidor, mostra frase, nome e matrícula e exporta CSV (US8 cena 2, FR-029).

**Independent Test**: com mais de 200 emissões fictícias, achar a primeira por número e por
matrícula em até 3 cliques, copiá-la como rascunho e, como admin, cancelá-la; filtrar a
auditoria por usuário e documento e exportar CSV.

### Tests for fatia 9 ⚠️ escrever primeiro; devem falhar

- [X] T138 [US6] Criar `tests/emissoes-busca.test.ts` *(NOVO)* com mais de 200 emissões sintéticas ([contracts/emitidos-busca.md](contracts/emitidos-busca.md)): achar a primeira por número (`N° 1P/2026`, `1P/2026`, `1`), por matrícula, matrícula 2, CPF pontuado e nome atual; período nos limites do fuso `America/Sao_Paulo`; filtros de tipo, grupo e situação (cancelada); analista só vê as próprias; `escopo=todos` sem número, termo ou período → 400 "Informe um número, um termo ou um período para buscar em todas as emissões."; `escopo=todos` sem permissão → 403; cursor percorre tudo sem repetir nem pular e cursor inexistente → 409 "A lista mudou; recomece a busca."; exclusão pendente oculta (para o admin, "Exclusão em andamento"); itens com `autorNome`, `conferencia`, `conferidoPorNome` e `conferidoEm` (regra de [contracts/permissoes-e-emissao.md](contracts/permissoes-e-emissao.md) §6); auditoria `historico_consultado`/`historico_geral_consultado` só com os **nomes** dos filtros; cada resposta em menos de 1 s (US6 cena 1; FR-025; SC-004)
- [X] T139 [P] [US8] Criar `tests/auditoria-filtros.test.ts` *(NOVO)* ([contracts/auditoria.md](contracts/auditoria.md)): filtros por usuário, matrícula do servidor, documento (UUID e número), período e ação; itens com `frase`, `usuarioNome`, `usuarioMatricula` e `alvo`; máscara de `entidadeId` mantida; nunca `detalhes` nem `ip`; período acima de 92 dias sem outro filtro → 400 com a frase do contrato; sem filtros, o comportamento atual continua (`tests/fundacao.test.ts:1298-1310`); `GET /admin/auditoria/exportacao` com cabeçalho Data, Usuário, Matrícula do usuário, Ação, Alvo, `Content-Disposition` com o nome `auditoria-AAAAMMDD-HHMMSS.csv`, escape de células iniciadas por `=`, `+`, `-`, `@`, limite de 10.000 linhas e auditoria `auditoria_exportada`; 403 para quem não é admin; e todo código de auditoria gravado pelo código-fonte de `apps/api/src` tem frase em `frases-auditoria.ts` (FR-029; US8 cena 2)
- [X] T140 [P] [US6] Em `tests/contratos.test.ts`, provar `consultaEmissoesSchema` (regex de número, regras de `q`, `de <= ate`, tipo coerente com grupo, `escopo` todos exige filtro), `paginaEmissoesSchema` e a extensão de `paginaAuditoriaQuerySchema` (`packages/contratos/src/autenticacao.ts:41-45`)
- [X] T141 [P] [US6] Criar `tests/interface-emitidos.test.ts` *(NOVO)*: busca em `#/emitidos` com filtros; linhas de uma altura com "Baixar PDF" e "Mais ações" pelas flags; coordenador não vê "Cancelar emissão" (US6 cena 3); admin cancela no diálogo com resumo e motivo e a linha mostra "Cancelada" sem perder filtro nem posição (US6 cena 4); excluir exige digitar o número; "Copiar como rascunho" abre o rascunho com a faixa "Cópia de {número}" (US6 cena 2); "PDF falhou; nova tentativa automática" no estado único; filtros por nome, CPF ou matrícula ficam só em memória ([contracts/rotas-web.md](contracts/rotas-web.md) §4) (FR-025, FR-026)
- [X] T141a [P] [US6] Em `tests/fluxos-cliques.test.ts`, acrescentar o objetivo (i): localizar e baixar uma emissão antiga (entre mais de 200 fictícias) por número e por matrícula em até 3 cliques a partir de uma tela qualquer, sem o teto de 5 ou 50 emissões (SC-004; quickstart roteiro 9)
- [X] T142 [P] [US8] Em `tests/interface-usuarios.test.ts`, provar a tela de auditoria com filtros (período, usuário, ação, documento ou matrícula), a ação em frase com nome e matrícula, o aviso do limite do filtro por documento e o download do CSV (US8 cena 2)

### Implementation for fatia 9

- [X] T143 [P] [US6] Em `packages/contratos/src/emissao.ts`, criar `consultaEmissoesSchema` e `paginaEmissoesSchema` (itens = `itemHistoricoSchema` `:102-110` + campos da conferência) ([contracts/emitidos-busca.md](contracts/emitidos-busca.md)); faz passar parte de T140
- [X] T144 [P] [US8] Em `packages/contratos/src/autenticacao.ts`, estender `paginaAuditoriaQuerySchema` e os itens de `paginaAuditoriaSchema` (`:70`); criar `packages/contratos/src/frases-auditoria.ts` *(NOVO)* com os cerca de 110 códigos atuais e a reserva "Ação registrada (código)", exportando ambos em `packages/contratos/src/index.ts` ([contracts/auditoria.md](contracts/auditoria.md) §1, §3); faz passar o resto de T140
- [X] T145 [US6] Em `apps/api/src/documentos/emissoes.ts` e `apps/api/src/documentos/emissoes.controller.ts`, implementar `GET /emissoes` (permissões, escopo, regras de número, nome, CPF, matrícula, período sargável no fuso, cursor `emitido_em DESC, id DESC`, flags `podeCopiar`/`podeCancelar`/`podeBaixar`/`podeExcluir` da regra atual `:196-224`, auditoria só com nomes de filtros); `GET /historico` continua ([contracts/emitidos-busca.md](contracts/emitidos-busca.md); R7; FR-025, FR-026); faz passar T138
- [X] T146 [US8] Em `apps/api/src/seguranca/usuarios.ts` e `apps/api/src/seguranca/usuarios.controller.ts`, estender `GET /admin/auditoria` (filtros, frase, nome, matrícula, alvo; sem `detalhes` nem `ip`; índices `auditoria_usuario_data` e `auditoria_pessoa_data`; limites de `id` por busca binária; `SET LOCAL statement_timeout = '5s'`; 408/503 "A consulta demorou demais; reduza o período.") e criar `GET /admin/auditoria/exportacao` em CSV ([contracts/auditoria.md](contracts/auditoria.md) §1–§2; R9); faz passar T139
- [X] T147 [US6] Criar `apps/web/src/documentos/emitidos.tsx` *(NOVO)*, substituindo `apps/web/src/documentos/historico.tsx` na rota `#/emitidos` (alias `#/historico`): busca, filtros, `<Paginacao>`, "Baixar PDF", "Mais ações" pelas flags, diálogos de cancelar (admin, resumo e motivo) e excluir (número digitado, `apps/web/src/documentos/exclusao-documento.tsx`), "Exclusão em andamento", cópia abrindo o rascunho com a faixa "Cópia de"; chamadas em `apps/web/src/infraestrutura/documentos.api.ts` (P2: número no formato real `N° nP/aaaa`) (FR-025, FR-026); faz passar T141 e T141a
- [X] T148 [US8] Em `apps/web/src/administracao/auditoria.tsx` e `apps/web/src/infraestrutura/administracao.api.ts`, filtros aplicados no servidor (período sempre enviado), frase, nome e matrícula, alvo legível e botão de exportar CSV; filtros por matrícula e usuário só em memória; faz passar T142
- [X] T149 [US6] Acrescentar os cenários visuais de Documentos emitidos e Auditoria (com filtros e "Exclusão em andamento") em `tests/visual/cenarios.ts`, rodar `npm run test:visual` e regerar `tests/visual/baseline.json`
- [X] T150 [US6] Implantação da fatia 9: PR próprio, CI verde, merge e atualização da Produção pelo procedimento normal ([docs/INSTALACAO.md](../../docs/INSTALACAO.md) §8). Pronto quando: qualquer emissão é achada por número ou matrícula em até 3 cliques (SC-004) e a auditoria responde "quem fez isto" em até 3 cliques

**Notas de execução da fatia 9 (03/12/2026)** — divergências entre o texto das tarefas e o código ou a
decisão vigente, e decisões tomadas onde a spec não cobria (sempre a opção com menos dado exposto):

- TDD: `tests/emissoes-busca.test.ts`, `tests/auditoria-filtros.test.ts` e `tests/interface-emitidos.test.ts` (novos) e os
  casos novos de `contratos`, `fluxos-cliques` e `interface-usuarios` rodaram contra o código da origin/main antes da
  implementação: `f9-antes-contratos.log` (7 de 7 casos novos falham: esquemas ausentes), `f9-antes-api.log` (16 de 16:
  `GET /emissoes` responde 404, `/admin/auditoria` recusa os filtros com 400 e não há frase para os códigos) e
  `f9-antes-interface.log` (10 de 10: tela antiga sem busca, sem "Mais ações", sem filtros na auditoria). A massa de
  `emissoes-busca` tem 206 emissões fictícias (DOF e DTC IPAM, emitidas pela API) e monta o caso de fuso alterando
  `emitido_em` de duas emissões com o gatilho `emissao_imutavel` desligado só no banco descartável.
- T143 — `packages/contratos/src/emissao.ts`: `NUMERO_EMISSAO_BUSCA`, `numeroEmissaoBuscaSchema`,
  `interpretarNumeroEmissao`, `MENSAGEM_TODAS_SEM_FILTRO`, `consultaEmissoesSchema`, `itemEmissaoSchema` e
  `paginaEmissoesSchema`. **Decisões:** o item é `itemHistoricoSchema` (que já tinha os campos da conferência, §6) mais
  `exclusaoEmAndamento` (o contrato não tinha campo para "Exclusão em andamento"); o escopo `todos` aceita `de` ou `ate`
  sozinhos como período; o sufixo `P` com grupo DTC é recusado ("O sufixo P identifica a DOF; confira o grupo ou o tipo.");
  `tipoBusca` sem `q` é recusado.
- T144 — `autenticacao.ts`: filtros `de`, `ate`, `usuario`, `acao`, `documento` (UUID ou número) e `matricula`,
  `MENSAGEM_AUDITORIA_SEM_PERIODO`, `exportacaoAuditoriaQuerySchema` e os itens com `frase`, `usuarioNome`,
  `usuarioMatricula` e `alvo` (`entidadeId` continua UUID com a máscara atual). Janela de 92 dias contando o dia inicial e
  o final. Sem filtro nenhum, a listagem antiga continua; a exportação sempre exige filtro. **Defeito achado e corrigido:**
  `cursor=abc` derrubava a validação (o `refine` do Zod 4 roda mesmo com a regex reprovada e `BigInt('abc')` lançava
  exceção, ou seja, 500); o `refine` agora só converte algarismos (caso em `contratos`).
  `frases-auditoria.ts`: 131 códigos (os 130 gravados hoje mais `auditoria_exportada`), frases com `{alvo|padrão}` e a
  reserva "Ação registrada (código)". O teste estático (`tests/apoio/codigos-auditoria.ts`, API do compilador
  TypeScript) lê as chamadas a `auditarConsultaFuncional`, `registrarEvento` e `registrarAuditoria` e os `INSERT INTO
  seguranca.auditoria` (também em `esquema.sql`), resolve literais, condicionais, `${prefixo}_...` e parâmetros com união
  de literais, e falha com qualquer forma não resolvida.
- T145 — `GET /emissoes` (`EmissoesService.buscar`): termo resolvido antes para pessoas (nome atual, CPF por HMAC) e
  matrículas (matrícula ou matrícula 2); período com limites sargáveis em São Paulo; cursor `(emitido_em, id)`; 409 quando a
  emissão do cursor não existe; flags pela regra atual; para o admin, a linha com exclusão pendente aparece com todas as
  ações desligadas. **Decisões:** auditoria com `detalhes.filtros` = nomes em ordem fixa (`grupo`, `tipo`, `situacao`,
  `numero`, `termo`, `periodo`), sem dizer se o termo era nome, CPF ou matrícula; mais de 1.000 pessoas pelo nome → 400
  pedindo termo mais específico; 400 só com as mensagens do contrato, nunca o valor. `GET /historico` foi marcado como
  substituído (`@deprecated`), sem mudança. Desempenho: todas as respostas abaixo de 1 s com 206 emissões
  (`emissoes-busca`, caso SC-004); nenhum índice novo foi necessário (`emissao_tipo_data`, `emissao_emitente_data`,
  `documento_pessoa_tipo`, `emissao_tipo_ano_numero_key`, `pessoa_nome_busca_trgm`).
- T146 — `apps/api/src/seguranca/auditoria-consulta.ts` (novo) com a consulta usada por `UsuariosService.listarAuditoria`
  e `exportarAuditoria`: usuário → `auditoria_usuario_data`; matrícula e documento → `auditoria_pessoa_data` (ordem
  `em DESC, id DESC`); só período → limites de `id` por busca binária na PK com 1 dia de folga (ordem `id DESC`);
  `SET LOCAL statement_timeout = '5s'`, com o 57014 virando 503 "A consulta demorou demais; reduza o período.". CSV com o
  escritor da importação (`;`, BOM, CRLF), escape de `=`, `+`, `-`, `@` com `'`, 400 acima de 10.000 linhas e
  `auditoria_exportada` com `filtros` e `linhas`. `registrarEvento` passou a aceitar `filtros`/`linhas` em `detalhes`.
  Alvo sem nome de servidor: "DOF N° 12P/2026", "DOF ainda sem número", "documento excluído", "matrícula M-N",
  "usuário MATRICULA".
- T147 — `apps/web/src/documentos/emitidos.tsx` (novo; `historico.tsx` removido): formulário com Número, "Nome, CPF ou
  matrícula", "Buscar por", Tipo (DOF, DTCs ou um tipo), Situação, "Emitida de/até" e, para quem vê terceiros, Escopo
  ("Todas as emissões" por padrão). **Decisão (auditoria visual R7):** a tela abre nas emissões do próprio operador; a
  busca geral só roda quando há número, termo ou período, com o aviso "Sem número, nome, CPF, matrícula ou período, a lista
  mostra só as suas emissões."; assim o coordenador e o admin acham qualquer emissão em 3 cliques sem trocar o escopo.
  Linhas de uma altura (sem quebra, nome com reticências), "Baixar PDF" e "Mais ações" (menu num quadro fixo, Esc e clique
  fora fecham, o foco volta ao botão), "Cancelar emissão…" no diálogo único com resumo e motivo (a linha muda no lugar:
  filtro, página e posição continuam), "Excluir…" num diálogo com o número digitado (a tela monta a frase
  `EXCLUIR DOCUMENTO {id}` que a API exige; `exclusao-documento.tsx` ganhou `numeroConfirmacao` e `emDialogo`), "Exclusão em
  andamento" e a cópia abrindo o rascunho com a faixa "Cópia de {número}: rascunho novo criado a partir da emissão. A emissão
  original não foi alterada." (também na cópia pela ficha). Endereço: escopo (só "Só as minhas"), grupo, tipo, situação,
  número com ano (forma "N° nP/aaaa") e período, por replaceState; nome, CPF, matrícula e número sem ano ficam em
  `documentos/memoria-filtros.ts` (apagada em "Sair", sessão expirada e login); a pilha de cursores vai ao history.state
  com um resumo numérico da busca (nenhum texto dos filtros). Número em formato antigo vindo do endereço é ignorado.
- T148 — Auditoria: De/Até (padrão: os últimos 7 dias em São Paulo, sempre enviados), "Usuário (matrícula)", Ação (frases
  em ordem alfabética), "Documento (número)" e "Matrícula do servidor", com o aviso do limite do filtro por documento;
  colunas Data e hora, Usuário (nome · matrícula), Ação (frase), Alvo; "Exportar CSV" com os filtros aplicados. Usuário e
  matrícula do servidor só em memória; período, ação e documento no endereço.
- Testes adaptados: `interface-rascunhos` (mocks de `/emissoes`, "Mais ações"; **o caso "confirma a saída antes de copiar"
  virou "protege o motivo da exclusão em andamento"**: a exclusão agora é modal e não convive com a cópia; fechar o diálogo
  com o motivo digitado pede a confirmação de saída), `interface-componentes` (cópia por "Mais ações"; o foco volta ao
  botão do menu), `referencias-transferencia` (o filtro da lista carregada ficou só em Usuários; Auditoria e Documentos
  emitidos filtram no servidor), `lgpd-navegador` (busca por CPF pontuado e por nome em Documentos emitidos nos três
  perfis), `interface-ajustes-visuais`, `interface-busca-servidor` (faixa "Cópia de"); fixtures visuais com
  `emissaoVisual` e `auditoriaVisual`.
- T149 — cenários `documentos-emitidos` (todos os perfis e estados), `documentos-emitidos-filtros`,
  `documentos-emitidos-mais-acoes` (admin e coordenador), `documentos-emitidos-exclusao` (admin) e `auditoria-filtros`; sai
  `historico-emissoes`. Baseline regerada com `SISDOC_VISUAL_PHASE=baseline` (67/67, `f9-visual-baseline2.log`) e capturas revistas (lista a 1366 e 1024 com texto longo, "Mais ações" aberto, "Exclusão em andamento", auditoria com filtros); a revisão estreitou a coluna Servidor, que empurrava "Mais ações" para fora da tabela a 1366x768.
- Verificação: `npm run typecheck` e `tsc -p tsconfig.tests.json` sem erros; `contratos`, `emissoes-busca`, `auditoria-filtros`, `emissao`, `dtc`, `pendencias`, `modulos-api`, `permissoes` (`f9-final-api.log`, 106/106), `fundacao` (28/28, `f9-final-fundacao.log`) e `interface-emitidos`, `fluxos-cliques`, `interface-usuarios`, `interface-componentes`, `interface-rascunhos`, `referencias-transferencia`, `lgpd-navegador`, `interface-ajustes-visuais`, `interface-busca-servidor`, `rotas-web`, `interface-inicio`, `interface-dtc`, `interface-cargas` (`f9-final-ui.log`, 146/146) verdes. Logs `f9-*`.
- **Pendências:** (1) o filtro da auditoria por UUID não acha documento já excluído fisicamente (a linha do documento não
  existe mais) nem os eventos sem `pessoa_id` (limite do contrato, informado na tela); (2) a busca binária por `id` supõe
  ids crescendo com o tempo, como hoje; um evento gravado com `em` fora de ordem por mais de 1 dia ficaria fora do período;
  (3) a cópia de DTC pela ficha continua fora (fatia 7).
- Versão do pacote raiz: 0.11.0 (`package.json` e `package-lock.json`).
- Sem mudança no esquema do banco, nos modelos do PDF ou na matriz de permissões.
- **Revisão da fatia 9 (03/12/2026), achados corrigidos:**
  (0) `auditoria-consulta.ts` (`alvos`): as 5 consultas dos rótulos rodavam com `Promise.all` no mesmo `PoolClient`
  da transação, e o pg 8.23 avisava (DeprecationWarning, "removed in pg@9.0"); agora rodam uma por vez (e só as que têm
  ids). `auditoria-filtros` ganhou um caso que escuta `process.on('warning')` (a API roda no processo do teste) e falha
  se a tela ou a exportação com alvos emitirem o aviso (com 3 consultas simultâneas injetadas no `dist`, o caso falha;
  `f9-correcao-auditoria-mutacao2.log`).
  (1) `lgpd-navegador`: Documentos emitidos também por matrícula ("15") e número sem ano ("12P"), conferindo que nem
  `q` nem `numero` vão ao endereço; no admin, a Auditoria filtrada por "Usuário (matrícula)" e "Matrícula do servidor"
  ("15-1"), depois do Voltar e do F5 (campos vazios). `conferir` passou a recusar `15-\d` também no título, no
  localStorage, no sessionStorage e no history.state.
  (2) Excluir: o número digitado vale pelas partes, como na busca (`mesmoNumeroEmissao` com `interpretarNumeroEmissao`):
  "Nº" (ordinal), "N°", sem prefixo e em minúsculas; número, sufixo P e ano têm de bater e o ano é obrigatório. A
  mensagem passou a "Digite o número do documento, com o ano.". Casos em `interface-emitidos` (aceita "Nº 2P/2026",
  "2P/2026", "n° 2p/2026"; recusa outro ano, sem P, outro número, sem ano).
  (3) Falha da exclusão no diálogo modal fica dentro do diálogo (`<p role="alert">`, via `falhaDaLista`: só a sessão
  expirada segue para o tratamento global); fora do diálogo, `onErro` como antes. Caso novo com 409 por `page.route`.
  (4) Célula Servidor: o nome é cortado com reticências num elemento próprio (`title` com o nome inteiro) e
  " · matrícula" fica num elemento que não encolhe, dentro dos mesmos 13rem. Caso novo confere que a matrícula fica
  inteira e dentro da célula com o nome longo. A fixture visual de `texto-longo` usa a matrícula "1234567".
  (5) Ao fechar o diálogo de exclusão, se "Mais ações" sumiu (linha removida ou "Exclusão em andamento"), o foco vai à
  mensagem de sucesso (`tabIndex=-1`; na falta dela, ao título "Documentos emitidos"); conferido no caso da exclusão.
  (6) `{ timeout: 10000 }` nos dois `expect.poll` que faltavam em `interface-emitidos`; casos novos seguram a resposta
  de `/api/v1/emissoes` (`interface-emitidos`) e de `/api/v1/admin/auditoria` (`interface-usuarios`), fazem a busca
  nova e liberam a antiga: a tela fica com a busca nova. Sem as guardas `corrente`/`ativa`, os dois casos falham
  (`f9-correcao-mutacao.log`).
  Verificação: `npm run build`, `npm run typecheck` e `tsc -p tsconfig.tests.json` sem erros; `interface-emitidos`,
  `interface-usuarios` e `lgpd-navegador` 23/23 (`f9-correcao-interface.log`); `auditoria-filtros` 8/8
  (`f9-correcao-auditoria-api.log`); `interface-rascunhos` e `interface-componentes` 42/42 (`f9-correcao-interface2.log`). Como mudaram a célula Servidor de
  Documentos emitidos e a fixture de texto longo, a baseline visual foi regerada depois da revisão
  (`f9-rev-visual-baseline.log`) e conferida em seguida (`f9-rev-visual.log`): 67/67 cenários. Suíte completa: 51 arquivos,
  570 testes.
- T150 (PR, CI, merge e Produção) fica com o responsável.

**Checkpoint**: emissões antigas localizáveis; auditoria útil.

---

## Phase 10: User Story 2 — Assistente da DOF em 3 etapas, com gravação única (fatia 10) (P1)

**Goal**: DOF em 3 etapas (Lançamentos, Texto e processo, Concluir), uma gravação com no
máximo um motivo, totais ao vivo, pendências com "Corrigir", "Enviar para conferência" e "Emitir agora"
(US2, FR-010 a FR-014, SC-001).

**Independent Test**: preparar uma DOF fictícia da ficha ao encaminhamento em até 8 cliques,
no máximo 1 motivo e 1 gravação; reabrir um rascunho antigo sem perda.

### Tests for fatia 10 ⚠️ escrever primeiro; devem falhar

- [X] T151 [US2] Criar `tests/gravacao-dof.test.ts` *(NOVO)* provando `PATCH /documentos/:id/completo` ([contracts/rascunho-dof-gravacao.md](contracts/rascunho-dof-gravacao.md) §2; R13): uma transação; um único `revisao + 1`; um `ajuste_campo` por campo alterado, todos com o mesmo motivo; só as seções que mudaram em `secoesAlteradas`; a confirmação do início só zera se o cálculo mudar; 409 "Nenhuma alteração foi identificada no rascunho." sem mudança; 409 de revisão divergente (nunca sobrescreve em silêncio); 409 de documento encaminhado; 404 fora do escopo; admin 403; 400 sem motivo e nas três regras `refine`; auditoria `rascunho_salvo` com `detalhes.secoes` (FR-010, FR-011; US2 cena 3)
- [X] T152 [P] [US2] Em `tests/contratos.test.ts`, provar `salvarRascunhoDofSchema` (ao menos uma seção; `calculo` e `admissaoEsperada` juntos; `processo === null` ⇔ `confirmarRemocaoProcesso === true`) e o schema da resposta (`documentoId`, `revisao`, `salvoEm`, `secoesAlteradas`)
- [X] T153 [US2] Em `tests/interface-rascunhos.test.ts`, provar o assistente: "Nova DOF" na ficha abre a etapa Lançamentos com o Início pela admissão (US2 cena 1) e a rota passa de `#/dofs/nova` a `#/dofs/{id}` depois da 1ª gravação; células vazias destacadas e tratadas como zero só com a confirmação explícita (US2 cena 2; FR-012); Ctrl+S e botão fazem uma gravação com um motivo (nenhum na 1ª gravação, que cria o rascunho; D4); indicador "não salvo"; totais ao vivo em menos de 200 ms; tabela anual na largura toda com legenda; painel "Histórico funcional no período" só leitura; colar valores; prévia recolhível; etapa Concluir com pendências e "Corrigir" para a etapa certa (FR-013); "Enviar para conferência" com o último coordenador sugerido, "Revisei a prévia" e "Salvar e encaminhar", e depois "Retirar" enquanto o coordenador não agir (US2 cena 4); "Emitir agora" pela matriz, confirmado no `<DialogoConfirmacao>` com o resumo do documento (tipo, servidor, matrícula e vínculo, conferência) e nunca por `window.confirm` (FR-031); se a 2ª chamada falhar, "Rascunho salvo; o encaminhamento não foi feito: …" ([contracts/rascunho-dof-gravacao.md](contracts/rascunho-dof-gravacao.md) §4); conflito 409 avisado
- [X] T154 [US2] No mesmo `tests/interface-rascunhos.test.ts`, provar que rascunhos criados na versão anterior (com `ano_civil`, acumulado anterior e `ajustesCadastro`) abrem no assistente com todos os lançamentos, textos e processo (US2 cena 5; FR-014)
- [X] T155 [P] [US2] Em `tests/fluxos-cliques.test.ts`, acrescentar o objetivo (b): preparar e encaminhar DOF a partir da ficha em até 8 cliques, no máximo 1 motivo, 1 gravação e nenhuma troca de aba (SC-001)

### Implementation for fatia 10

- [X] T156 [P] [US2] Em `packages/contratos/src/rascunho-dof.ts`, criar `salvarRascunhoDofSchema` e o schema da resposta ([contracts/rascunho-dof-gravacao.md](contracts/rascunho-dof-gravacao.md) §2); faz passar T152
- [X] T157 [US2] Em `apps/api/src/documentos/rascunhos.ts` e `apps/api/src/documentos/escrita-dof.ts`, transformar `atualizar`, `atualizarBlocos` e `atualizarProcesso` (`:534-740`) em passos internos que recebem o cliente e criar o método de gravação única (trava, confere a revisão, pula seções sem alteração, um `revisao + 1`, `registrarAjustes` por campo com o mesmo motivo, confirmação do início zerada só com cálculo alterado); expor `PATCH /documentos/:id/completo` em `apps/api/src/documentos/rascunhos.controller.ts`; as rotas atuais continuam (R13); faz passar T151; `tests/blocos-dof.test.ts`, `tests/processo.test.ts` e `tests/confirmacao-inicio-dof.test.ts` continuam verdes
- [X] T158 [US2] Em `apps/web/src/dof/use-editor-dof.ts` e `apps/web/src/dof/contexto-editor-dof.ts`, estado único do assistente (3 etapas, alterações não salvas, Ctrl+S, gestos compostos "Salvar", "Salvar e encaminhar" e "Emitir agora" de [contracts/rascunho-dof-gravacao.md](contracts/rascunho-dof-gravacao.md) §4) e chamadas em `apps/web/src/infraestrutura/dof.api.ts`
- [X] T159 [US2] Criar `apps/web/src/dof/assistente-dof.tsx` *(NOVO)* com as etapas Lançamentos (`apps/web/src/dof/calculo-dof.tsx`: tabela anual na largura toda, legenda, totais ao vivo com `@sisdoc/calculo`, colar valores, destaque de vazios), Texto e processo (`apps/web/src/dof/blocos-dof.tsx`, `apps/web/src/dof/processo-dof.tsx`) e rodapé de uma linha; rota `#/dofs/nova` → `#/dofs/{id}` com `etapa` por `replaceState`
- [X] T160 [P] [US2] Criar `apps/web/src/dof/historico-periodo.tsx` *(NOVO)*, painel "Histórico funcional no período" só leitura, sem sugestão automática (D6; princípio II)
- [X] T161 [US2] Criar `apps/web/src/dof/concluir-dof.tsx` *(NOVO)*: pendências com "Corrigir", "Revisei a prévia", "Enviar para conferência" com o último coordenador sugerido e busca de outro (`apps/web/src/dof/encaminhamento-dof.tsx`) e "Emitir agora" pela matriz e flags, confirmado no `<DialogoConfirmacao>` com o resumo do documento (FR-031); tornar `apps/web/src/compartilhado/previa-documento.tsx` recolhível, sem o `querySelector('.barra-totais')` global (`:13`, `:27`); com T158–T160 faz passar T153, T154 e T155
- [X] T162 [US2] Acrescentar os cenários visuais das 3 etapas do assistente em `tests/visual/cenarios.ts`, rodar `npm run test:visual` e regerar `tests/visual/baseline.json`
- [X] T163 [US2] Implantação da fatia 10: PR próprio, CI verde, merge e atualização da Produção pelo procedimento normal ([docs/INSTALACAO.md](../../docs/INSTALACAO.md) §8). Pronto quando: SC-001 e US2 cenas 1 a 5

**Notas de execução da fatia 10 (03/12/2026)** — divergências entre o texto das tarefas e o código ou a
decisão vigente, e decisões tomadas onde a spec não cobria (sempre a opção com menos dado exposto e nada gravado sem o
operador pedir):

- TDD: `tests/gravacao-dof.test.ts` (novo), os casos novos de `contratos`, `interface-rascunhos` (T153, T154) e
  `fluxos-cliques` (objetivo b) rodaram contra o código da origin/main antes da implementação: `f10-antes-api.log`
  (9 de 9 casos novos falham: esquemas ausentes e `PATCH /documentos/:id/completo` inexistente; o caso "as rotas antigas
  continuam" passa, como deve), `f10-antes-interface.log` (8 de 8: sem assistente, sem etapas, sem gravação única) e
  `f10-antes-fluxos.log` (1 de 1). Para a prova da interface, só `apps/web/src` foi guardado (git stash) e a web antiga
  foi compilada; depois tudo foi restaurado e conferido arquivo a arquivo.
- T156 — `packages/contratos/src/rascunho-dof.ts`: `salvarRascunhoDofSchema` (com as três regras `refine`),
  `resultadoSalvarRascunhoDofSchema`, `secaoRascunhoDofSchema` e `MENSAGENS_GRAVACAO_DOF`. **Decisão:** as mensagens
  do 400 são as da validação ("Informe o motivo dos lançamentos.", "Informe ao menos uma seção para salvar.", "O cálculo
  e a admissão esperada vão juntos.", "A remoção do processo exige confirmação explícita."); o controlador devolve a
  primeira. `secoesAlteradas` exige ao menos uma seção, sem repetição. `frases-auditoria.ts` ganhou `rascunho_salvo`
  ("Salvou as alterações da DOF").
- T157 — `apps/api/src/documentos/rascunhos.ts`: `atualizar`, `atualizarBlocos` e `atualizarProcesso` passaram a usar
  passos internos que recebem o cliente (`abrirParaAlteracao`, `prepararCalculo`/`calcularPasso`/`aplicarCalculo`,
  `prepararBlocos`/`aplicarBlocos`, `prepararProcesso`/`aplicarProcesso`, `avancarRevisao`), com as mesmas mensagens e
  códigos de auditoria de antes. `salvarCompleto` (`PATCH /documentos/:id/completo`): uma transação, trava o documento,
  confere a revisão e o encaminhamento, **prepara todas as seções antes de gravar qualquer uma** (uma seção inválida
  não deixa nada gravado; provado com processo fora da máscara), pula as que não mudaram, faz um `revisao + 1`, grava um
  `ajuste_campo` por campo com o mesmo motivo e audita `rascunho_salvo` com `detalhes.secoes` (só os nomes das seções).
  A fonte só é bloqueada (`tentarBloqueioFonte`) e a regra só é exigida quando o cálculo mudou: salvar só texto ou
  processo de um rascunho com regra antiga continua possível. A confirmação do início é zerada só com cálculo
  alterado. `auditarConsultaFuncional` aceita `detalhes.secoes`. `escrita-dof.ts` não precisou mudar. As rotas antigas
  continuam (R13).
- T158 — `use-editor-dof.ts` reescrito como estado único do assistente: etapa, cálculo, blocos e processo locais;
  "não salvo" pela comparação com o retrato do que está gravado; `gravar()` (botão "Salvar rascunho"/"Salvar
  alterações" ou Ctrl+S/Cmd+S, fora de diálogo aberto) faz `POST /documentos` na criação, sem motivo (D4), ou
  `PATCH .../completo` com só as seções alteradas e o motivo único do rodapé; depois relê o rascunho
  (`GET /documentos/:id`), porque a resposta da gravação única não traz o documento. Gestos compostos (§4): "Salvar e
  encaminhar", "Emitir agora" e "Salvar e conferir"; se a 2ª chamada falhar, "Rascunho salvo; o encaminhamento (a emissão,
  a conferência) não foi feito: …". `dof.api.ts` ganhou `salvarRascunhoDof`. **Decisões:** (1) sem "Preparar tabela" e
  sem "Calcular DOF": a tabela nasce das datas e os totais vêm do mesmo motor (`calcularPreviaDof`, `@sisdoc/calculo`) no
  navegador; a API recalcula ao salvar (motor e resultados inalterados). (2) `confirmacaoDados` vai `true` quando não há
  vazio ou quando o operador marcou "Tratar estes N campos vazios como zero"; a confirmação vale só para as células
  vazias daquele momento: uma célula esvaziada depois volta a exigir a marcação. (3) o pedido só leva `ajustesCadastro`
  quando há ajuste ou quando o rascunho já o tinha, para que um rascunho antigo sem o campo não pareça alterado.
- T159 — `assistente-dof.tsx` (novo) substitui o `CalculoDof`: abas de etapa ("1. Lançamentos", "2. Texto e processo",
  "3. Concluir") com setas, Home e End, foco no título da etapa (ou no campo apontado por "Corrigir"); rodapé de uma
  linha com os totais ao vivo, "Alterações não salvas"/"Tudo salvo", o motivo único (só quando o rascunho existe e há
  alteração), Salvar, "Anterior" e "Próximo". `calculo-dof.tsx` virou a etapa Lançamentos (`EtapaLancamentos`): datas,
  acumulado anterior, tabela anual com legenda numa região rolável, Enter desce de ano, colar bloco de planilha (só
  inteiros; outro conteúdo é recusado com aviso), vazios destacados (`.vazio`, `aria-invalid`) quando o operador tenta
  avançar, e "Próximo" não sai de Lançamentos enquanto houver vazio sem confirmação (leva o foco à confirmação). "Ajustar
  nesta declaração" ficou num `<details>`. Blocos e processo (`blocos-dof.tsx`, `processo-dof.tsx`) ficaram sem botão nem
  motivo próprios. Prévia: `previa-documento.tsx` ganhou `recolhivel`/`recolhida`/`onRecolher` e o rodapé por `ref`
  (`rodape`), sem o `querySelector('.barra-totais')` global; continua com `key={html}` (editar não soma entradas no
  histórico, provado). A prévia é montada no navegador com o que está na tela, inclusive na DOF nova. **Decisão de
  layout:** a tabela ocupa a largura toda do editor; a prévia fica ao lado só a partir de 1600 px e abaixo nas demais
  larguras, sempre recolhível. Rotas: `#/dofs/nova?vinculo=` → `#/dofs/{id}` (com a etapa aberta) no primeiro
  salvamento, por replaceState; a etapa por replaceState (`etapas.ts` deixou de converter abas da DOF). O admin abre só
  para leitura; na DOF nova ele só vê os totais, sem gravar (como antes).
- T160 — `historico-periodo.tsx` (novo): `<details>` "Histórico funcional no período", **consultado só quando o
  operador o abre** (decisão conservadora: nenhuma leitura de dado pessoal sem pedido), filtrado pelas datas da DOF
  (registros que tocam o período; os sem data de início são só contados), páginas de 50 com "Carregar mais registros".
  Só leitura: sem campos nem botões de copiar (D6; princípio II). As "Sugestões revisáveis" que já existiam continuam
  na etapa Texto e processo, manuais, num `<details>`.
- T161 — `concluir-dof.tsx` (novo): pendências locais (vazios, período, acumulado, anos removidos, processo e máscara)
  e, com o rascunho salvo e sem alteração, a verificação do servidor (dados-previa + preconferência) roda sozinha e soma
  os bloqueios; cada pendência tem "Corrigir" (descrito pela própria pendência) para a etapa certa; voltar à janela relê a
  fonte. Escolha "Enviar para conferência" (padrão) / "Emitir agora" (flag da lista ou matriz na DOF nova) / "Conferir
  eu mesmo, sem emitir" (flag); "Revisei a prévia" obrigatório. `encaminhamento-dof.tsx` virou `EscolhaCoordenadorDof`:
  coordenadores ativos, busca na página e paginação. **Decisão:** o "último coordenador sugerido" é o último escolhido
  nesta aba (só o UUID, em `memoria-filtros.ts`, apagado em "Sair"/sessão expirada/login), porque não há registro desse
  dado na API e guardá-lo no navegador exporia mais. "Emitir agora" abre o `<DialogoConfirmacao>` com tipo, servidor,
  matrícula e vínculo, conferência e a situação do rascunho; nada é gravado se o operador cancelar. Antes de conferir ou
  emitir, a fonte atual (dados-previa) é comparada com a que a prévia mostrou (nome, matrícula, CPF, nascimento, mãe,
  regime, cargo, referência, órgão, admissão, vínculo, situação); diferente, o gesto para com "Os dados do servidor
  mudaram desde a prévia". Encaminhada pelo autor: "Encaminhada a X, desde dd/mm/aaaa" e "Retirar encaminhamento"
  (diálogo único com motivo). Para o coordenador destinatário (encaminhada, só leitura), a etapa Concluir mantém a
  verificação, a conferência e a devolução atuais, até a revisão da fatia 11. A confirmação de saída com alteração não
  salva continua nativa.
- T162 — cenários `dof-lancamentos` (com zoom), `dof-texto`, `dof-concluir` e `dof-lancamentos-vazios`; saem
  `editor-dof`, `dof-periodo`, `dof-tabela`, `dof-blocos` e `dof-conferencia`; `dof-admin-leitura` e `dof-emitir-agora`
  passaram às etapas. Baseline regerada (ver Verificação).
- Testes adaptados: `interface-rascunhos` (simulação de `PATCH /completo`; os casos do editor de 5 abas foram reescritos
  para o assistente; "rejeita dados de prévia recebidos após mudança da revisão" virou "descarta a verificação atrasada de
  uma revisão anterior" e "vincula a verificação à prévia aberta" virou "confere a fonte mostrada na prévia antes de
  conferir", porque a prévia passou a ser local e a prova da fonte é lida no gesto), `interface-componentes`
  ("Emitir agora" da DOF pela etapa Concluir), `interface-ajustes-visuais` (motivo do Salvar da DOF nova) e as cenas
  visuais.
- Revisão visual (capturas a 1366x768 e 1024x768): os botões de opção de Concluir herdavam a largura dos campos e
  quebravam o texto (corrigido); o rodapé foi mantido numa linha a 1366 (o motivo "Nenhuma alteração para salvar." saiu
  ao lado do "Tudo salvo", que passou a descrever o botão); e abaixo de 1280 px o rodapé fixo começava a 237 px e cobria
  parte do conteúdo (defeito anterior, também na DTC), corrigido com `left: 0` nessa faixa. Baseline regerada depois das
  correções (`f10-visual-baseline3.log`, 66/66 cenários).
- Verificação: `npm run typecheck` (inclui `tsc -p tsconfig.tests.json`) sem erros (`f10-final-typecheck.log`); `fundacao`
  28/28 (`f10-final-fundacao.log`); `contratos`, `gravacao-dof`, `blocos-dof`, `processo`, `confirmacao-inicio-dof`,
  `encaminhamento-dof`, `emissao`, `auditoria-filtros`, `modulos-api`, `permissoes` e `pendencias` 95/95
  (`f10-final-api.log`); `interface-rascunhos`, `fluxos-cliques`, `interface-componentes`, `interface-ajustes-visuais`,
  `interface-dtc`, `lgpd-navegador`, `rotas-web`, `interface-inicio`, `interface-busca-servidor`, `referencias-transferencia`,
  `interface-emitidos`, `interface-usuarios`, `interface-cargas` e `calculo-navegador` 157/157 (`f10-final-ui.log`). Objetivo
  (b): 7 cliques, 0 motivo, 1 gravação (`POST /documentos`) mais o encaminhamento no mesmo gesto. Logs `f10-*`.
- Versão do pacote raiz: 0.12.0 (`package.json` e `package-lock.json`). T150 marcada: a fatia 9 foi implantada na
  Produção em 03/12/2026 (v0.11.0).
- Sem mudança no esquema do banco, no motor de cálculo, nos modelos do PDF emitido ou na matriz de permissões (a frase
  da prévia provisória mudou; ver a revisão abaixo).
- **Correções da revisão da fatia 10 (03/12/2026)** — achados confirmados, cada um com teste quando é comportamento
  (`interface-rascunhos`, casos "revisão da fatia 10: …"):
  - [0] `use-editor-dof.ts`: com rascunho e pedido válido, "cálculo alterado" passou a comparar o pedido normalizado
    com `rascunho.entrada` (período, acumulado anterior, ajustes e anos, chaves em ordem; mais a admissão considerada),
    os mesmos campos que a API compara em `mudancas`. Um "0" apagado e confirmado como zero, ou um ano digitado fora do
    período, não é mais alteração: sem PATCH que a API recusaria com "Nenhuma alteração foi identificada no
    rascunho." e sem travar os gestos compostos. Enquanto o pedido estiver incompleto, vale o retrato da tela.
  - [1] `aplicarSalvo` não reaplica mais os blocos nem o processo da resposta por cima do que o operador digitou
    durante a gravação: a base passa a ser o retrato do que foi enviado (valores da renderização em que o gesto começou)
    e o que veio depois continua como "Alterações não salvas" (a saída continua protegida). Teste segura o
    `PATCH /completo` com `page.route` e digita no bloco e no processo durante a gravação.
  - [2] `confirmarRemocaoProcesso` só vai quando a caixa "Confirmo a remoção do número de processo." está marcada.
    Campo apagado com processo salvo e a caixa desmarcada: "Salvar" e os gestos mostram "Informe o número do processo
    ou confirme a remoção." e o foco vai ao campo; nada é gravado.
  - [3]/[8] "Revisei a prévia" passou a valer só para o conteúdo revisado: guarda o retrato do conteúdo da prévia
    (totais, textos, processo e dados do servidor com os ajustes) no momento da marcação e fica desmarcada quando esse
    conteúdo muda. **Decisão:** o número da revisão e o horário da consulta ficam fora do retrato, para que salvar
    exatamente o que foi revisado (ou o "Rascunho salvo; o encaminhamento não foi feito") não exija marcar de novo;
    qualquer mudança de lançamentos, textos, processo ou ajustes exige. A prévia (`html`) passou a ser montada no
    hook (`use-editor-dof.ts`), não no `assistente-dof.tsx`.
  - [4]/[9] `EscolhaCoordenadorDof` fica montado (oculto) quando a opção não é "Enviar para conferência" e só aplica a
    sugestão (último escolhido nesta aba) quando ainda não há coordenador escolhido; trocar de opção ou de página não
    troca a escolha. Escolhido numa página que não está aberta, ele continua no select como "(escolhido em outra
    página)". A simulação dos testes aceita um segundo coordenador ativo, listado só pelo caso novo.
  - [5] Na DOF nova, "Fonte consultada em" usa o instante em que a referência cadastral foi lida, não o da renderização
    (o iframe deixou de ser recriado a cada segundo). A frase da prévia provisória ("use Atualizar prévia", botão que
    não existe) virou "Mudanças posteriores na fonte são conferidas de novo ao conferir e ao emitir."
    (`packages/templates/src/modelo-dof.ts`, só na prévia; o documento emitido não muda).
  - [6]/[7] Rodapé do assistente acima de 1200 px: os totais têm colunas de no mínimo 7,5rem (rótulo longo quebra em
    duas linhas, sem sobreposição); quando totais e ações não cabem numa linha, as ações descem para a segunda; o motivo
    do bloqueio ocupa uma linha própria abaixo dos botões. O assistente mede a altura real do rodapé (ResizeObserver,
    `--altura-rodape`) e o `scroll-padding-bottom` e o espaço inferior do `.estudio-dof` usam essa altura, então o
    foco por Tab não fica sob o rodapé mesmo quando ele quebra. Teste a 1366x768 com o motivo e o bloqueio visíveis:
    rótulos sem sobreposição, motivo com mais de 400 px de largura, rodapé com até 190 px (antes, cerca de 275 px) e
    "Recolher prévia" focado acima do rodapé. Depois das correções, a baseline visual foi regerada
    (`f10-rev-visual-baseline.log`) e conferida na fase de comparação (`f10-rev-visual.log`): 66/66 cenários, sem
    `teclado:foco-encoberto`.
  - [10] Abas de etapa: setas, Home e End trocam a etapa e mantêm o foco na aba ativada (roving tabindex); o clique,
    "Próximo"/"Anterior" e "Corrigir" continuam levando o foco ao título. O teste aperta ArrowRight duas vezes seguidas,
    sem refocar.
  - [11] "Corrigir" só foca o alvo se ele puder receber foco (não desabilitado, não oculto); senão, o título da etapa.
    Os botões "Corrigir" não aparecem para quem abre só para leitura (`edicaoIndisponivel`).
  - Verificação das correções: `npm run build` e `npm run typecheck` sem erros (`f10-fix2-build.log`,
    `f10-fix2-typecheck.log`); `interface-rascunhos` 48/48 (`f10-fix2-rascunhos3.log`); `interface-componentes`,
    `interface-ajustes-visuais` e `fluxos-cliques` 21/21 (`f10-fix2-outros.log`); `blocos-dof`, `modelos-oficiais` e
    `pdf-provisorio-dof` 24/24 (`f10-fix2-templates.log`). Depois: auditoria visual 66/66 nas duas fases, typecheck sem
    erros e suíte completa com 52 arquivos e 591 testes (`f10-rev-suite.log`).
- **Pendências:** (1) a revisão do coordenador continua no assistente em modo leitura até a fatia 11; (2) o último
  coordenador sugerido vale só na aba aberta (não há dado na API para lembrar entre sessões); (3) T163 (PR, CI, merge e
  Produção) fica com o responsável.

**Checkpoint**: DOF em 3 etapas, uma gravação, no máximo um motivo.

---

## Phase 11: User Story 3 — Revisão e fila de emissão (fatia 11) (P1)

**Goal**: tela única de revisão com prévia e painel de decisão, "Emitir e abrir a próxima" e
fila de emissão com autorização por documento (US3 cenas 1 a 5, FR-015 a FR-019, SC-002). Sem
endpoint novo: usa a emissão direta e a elegibilidade das listas.

**Independent Test**: conferir uma DOF encaminhada em até 3 cliques a partir do Início,
devolver outra e emitir uma fila de 10 em até 15 cliques, com uma autorização por documento.

### Tests for fatia 11 ⚠️ escrever primeiro; devem falhar

- [X] T164 [US3] Criar `tests/interface-revisao.test.ts` *(NOVO)*: `#/dofs/{id}/revisao` e `#/dtcs/{id}/revisao` com prévia legível, autor, data do encaminhamento e alertas (US3 cena 1); painel de decisão pela matriz e flags (coordenador: Conferir, Devolver ao autor, Emitir; analista: Conferir no próprio documento e, com a matriz da fatia 3, Emitir no próprio; nenhuma ação em documento de outro autor; admin: nenhuma ação) (FR-015; US3 cena 7); "Devolver ao autor" em diálogo com motivo (US3 cena 2); "Emitir" abre o `<DialogoConfirmacao>` com o resumo do documento e nunca `window.confirm` (FR-031); "Emitir e abrir a próxima" (FR-019); depois de emitir, a situação do PDF aparece na revisão, com "PDF falhou; nova tentativa automática" quando falhar (caso-limite); aviso "Emissão indisponível: modelo aguardando aprovação" antes de abrir (US3 cena 5; FR-018); 409 de revisão ou estado recarrega o documento e esconde a ação inválida (caso-limite)
- [X] T165 [US3] No mesmo `tests/interface-revisao.test.ts`, provar a fila `#/dofs/lote` e `#/dtcs/lote`: "Revisar e emitir selecionadas" abre a fila; uma prévia por vez com "Revisei e autorizo: emitir", "Pular" e "Devolver"; cada emissão com a sua `Idempotency-Key`; inelegíveis visíveis com o motivo e seleção bloqueada ("Dados mudaram: devolver") (US3 cena 4; FR-017); "Revisei e autorizo: emitir" é a confirmação de cada documento, sem diálogo a mais (meta de cliques); resumo com números e situação dos PDFs, inclusive "PDF falhou; nova tentativa automática" (US3 cena 3; FR-016; caso-limite); fila interrompida mantém o que foi emitido; seleção em `history.state` só com UUIDs ([contracts/listas-documentos.md](contracts/listas-documentos.md) §3)
- [X] T166 [P] [US3] Em `tests/fluxos-cliques.test.ts`, acrescentar o objetivo (c): conferir ou devolver encaminhada em até 3 cliques a partir do Início; fila de 10 em até 15 cliques, com 10 autorizações registradas (10 `POST .../emitir` com chaves distintas) (SC-002)

### Implementation for fatia 11

- [X] T167 [US3] Criar `apps/web/src/revisao/` *(NOVO)*: `revisao.tsx` (prévia + painel de decisão; DOF por `GET /documentos/:id/previa-conferida` e pré-conferência; DTC pela prévia da DTC) e `painel-decisao.tsx` (ações pelas flags; "Devolver ao autor" com `<DialogoConfirmacao>` e motivo; "Emitir" com `<DialogoConfirmacao>` e o resumo do documento; "Emitir e abrir a próxima"; situação do PDF depois de emitir, com o estado "PDF falhou; nova tentativa automática"); rotas `#/dofs/{id}/revisao` e `#/dtcs/{id}/revisao` em `apps/web/src/aplicacao/rotas.ts`; faz passar T164
- [X] T168 [US3] Criar `apps/web/src/revisao/fila-emissao.tsx` *(NOVO)*: fila com uma prévia por vez, autorização por documento, "Pular", "Devolver", inelegíveis com motivo e resumo com a situação dos PDFs (inclusive "PDF falhou; nova tentativa automática"); seleção "Revisar e emitir selecionadas" na lista de Conferidas (`apps/web/src/documentos/lista-documentos.tsx`); faz passar T165 e T166
- [X] T169 [US3] Remover `apps/web/src/dof/conferidos-dof.tsx` e `apps/web/src/documentos/emissao-em-lote.tsx`, absorvidos pela revisão e pela fila, e o campo `conferenciaDof` mantido por compatibilidade em `packages/contratos/src/lista-documentos.ts` e `apps/api/src/documentos/lista-documentos.ts` ([contracts/listas-documentos.md](contracts/listas-documentos.md) §1), com os testes que os citavam
- [X] T170 [US3] Acrescentar os cenários visuais da revisão (coordenador, analista, admin) e da fila em `tests/visual/cenarios.ts`, rodar `npm run test:visual` e regerar `tests/visual/baseline.json`
- [ ] T171 [US3] Implantação da fatia 11: PR próprio, CI verde, merge e atualização da Produção pelo procedimento normal ([docs/INSTALACAO.md](../../docs/INSTALACAO.md) §8). Pronto quando: SC-002 e US3 cenas 1 a 5 (cena 6 já entregue pela fatia 3)

**Notas de execução da fatia 11 (04/12/2026)** — divergências entre o texto das tarefas e o código ou a
decisão vigente, e decisões tomadas onde a spec não cobria (sempre a opção com menos dado exposto e nada emitido ou
gravado sem o operador pedir):

- TDD: `tests/interface-revisao.test.ts` (novo, 13 casos; 15 depois da revisão), o objetivo (c) de `tests/fluxos-cliques.test.ts` (3 casos) e os
  casos de `tests/contratos.test.ts` sem `conferenciaDof` rodaram contra o código da origin/main (d13d3390) antes da
  implementação: `f11-antes-interface.log` (13 de 13 falham: sem revisão, sem fila), `f11-antes-fluxos.log` (3 de 3 novos
  falham; os 5 antigos passam) e `f11-antes-contratos.log` (2 de 2 falham: o esquema ainda exigia `conferenciaDof`). A
  massa fictícia de vários documentos ficou em `tests/apoio/revisao-simulada.ts` (matriz real + regra de linha da API),
  usada pela revisão e pelos cliques.
- T167 — `apps/web/src/revisao/` (novo): `revisao.tsx` (tela), `painel-decisao.tsx` (painel) e `comum.ts` (prévia,
  emissão, devolução e procura do item pelas listas). Prévia legível à esquerda e painel de decisão fixo à direita (abaixo
  de 900 px, depois da prévia): matrícula e vínculo, autor, "Encaminhada a X em dd/mm/aaaa", "Conferida por X em
  dd/mm/aaaa" (ou "pelo autor"), alertas (pendências, avisos da verificação e do cálculo, "Dados mudaram: devolver") e,
  antes das ações, "Emissão indisponível: modelo aguardando aprovação" quando o item diz `modelo_sem_aprovacao` (estático
  ao abrir; anunciado como `status` depois de uma recusa). Ações só pelas flags do item (`acoes.conferir`, `emitir`,
  `devolver`; matriz + regra de linha): o destinatário confere, devolve e emite; o analista confere e emite o próprio; o
  admin vê "Consulta somente leitura: seu perfil não confere, não emite nem devolve este documento." Prévia: DOF
  conferida por `dados-previa-conferida`; DOF em rascunho (encaminhada) pelo rascunho, `dados-previa` (com os ajustes da
  declaração) e a pré-conferência vinculada à fonte, que roda ao abrir só para quem confere ou emite; DTC pela prévia da
  DTC. **Decisões:** (1) "Revisei a prévia" (uma caixa) é exigido para Conferir e para Emitir; Conferir vai direto (não é
  irreversível), "Emitir {tipo}" e "Emitir e abrir a próxima" abrem o `<DialogoConfirmacao>` com tipo, servidor,
  matrícula e vínculo e a conferência (nunca `window.confirm`); "Devolver ao autor" abre o diálogo com o motivo
  obrigatório (o motivo de uma tentativa que falhou volta preenchido: `motivo.inicial` no diálogo). (2) Uma
  `Idempotency-Key` por documento e revisão, repetida na nova tentativa. (3) Emissão direta (rascunho encaminhado,
  pelo destinatário) leva `revisaoConfirmada` e a prova da verificação; sem a prova, o botão fica bloqueado com o motivo.
  (4) Depois de emitir, o painel mostra "{tipo} emitida", o número e a situação do PDF (`PainelEmissao`, inclusive "PDF
  falhou; nova tentativa automática"), "Abrir a próxima" e "Voltar à lista"; "Emitir e abrir a próxima" abre a revisão
  do documento seguinte da mesma aba que a sessão pode emitir e está elegível (primeira página da lista), com a emissão
  anterior e o PDF numa região "Emissão anterior"; o seguinte nunca é emitido sem a sua própria autorização. (5) 409 de
  revisão ou de situação: a mensagem aparece, o documento é relido pelas listas (sem endpoint novo) e o painel mostra só
  as ações que as flags novas dão; se o documento saiu das listas da sessão (emitido por outro, por exemplo), "Este
  documento mudou de situação e não está mais disponível para esta ação." e nenhuma ação. Uma prévia de outra revisão
  relê o documento uma vez; se persistir, a falha fica na tela, sem laço de recargas. (6) Respostas atrasadas: a revisão
  é remontada por documento (`key`) e cada leitura descarta a resposta de outro documento (provado segurando a prévia
  com `page.route`). (7) Abrem na revisão: o conferido, o encaminhado a quem não é o autor (destinatário; o admin só lê)
  e qualquer item pelo endereço `#/dofs/{id}/revisao` ou `#/dtcs/{id}/revisao`; o autor do encaminhado e quem edita o
  rascunho continuam no assistente ("Abrir o rascunho" no painel). O endereço do documento que abre na revisão (linha da
  ficha, cartões e contadores do Início, "Continuar de onde parei", F5) passa ao da revisão por replaceState, sem
  remontar: "Aguardando minha conferência" leva direto à revisão. (8) Trilha da revisão: a aba de origem quando
  conhecida; sem ela (F5, endereço colado), "DOFs › Revisão de DOF", sem inventar a aba (antes, sempre "Conferidas").
  (9) Foco no título da revisão ao abrir; no título do documento emitido depois de emitir.
- T168 — `apps/web/src/revisao/fila-emissao.tsx` (novo) e a seleção na própria tabela de Conferidas
  (`lista-documentos.tsx`): coluna de seleção só para quem emite pela matriz e só nos itens com `acoes.emitir`; os
  inelegíveis ficam visíveis, com a caixa bloqueada e o selo do motivo (`aria-describedby`); "Selecionar todas as
  elegíveis (N)" e "Revisar e emitir selecionadas (N)" (secundário; sem seleção, bloqueado com o motivo). A seleção vale
  para a aba e a página abertas e vai ao `history.state` (`filaEmissao`) só com UUIDs, na ordem da tabela (no máximo 200).
  A fila acha a seleção nas páginas de Conferidas (até 20 páginas de 50) e mostra uma prévia por vez com "Documento k de
  N", "Revisei e autorizo: emitir" (a autorização daquele documento, sem diálogo a mais), "Pular" e "Devolver" (diálogo
  com motivo, só com `acoes.devolver`); o botão de autorizar só habilita com a prévia carregada; o foco vai ao título do
  documento seguinte (um Enter repetido não autoriza o próximo). Cada documento tem a sua chave, gerada ao abrir a fila e
  repetida na nova tentativa (queda de rede: o erro fica no documento, que continua o atual). **Decisões:** 409 de
  revisão ou situação e a recusa por modelo sem aprovação marcam o documento como "Não emitida: motivo" e a fila segue;
  a DTC conferida cuja fonte não pôde ser comparada (`fonteSelecionadaAlterada` nulo) fica bloqueada como "Dados mudaram:
  devolver" (como o lote antigo fazia). Resumo: "Emitidas · Puladas · Devolvidas · Não emitidas" e uma tabela com o
  resultado e a situação do PDF de cada documento (acompanhada até ficar disponível ou falhar de vez; "Baixar PDF" quando
  disponível). Fila interrompida (F5, aba fechada): o `history.state` reabre a mesma seleção; os já emitidos não estão mais
  em Conferidas e aparecem em "Fora da fila", sem emitir de novo; o resumo das emissões anteriores fica nas listas e em
  Documentos emitidos. A rota `#/dofs/lote` e `#/dtcs/lote` exige `emitir` (o admin vê "Sem acesso", como antes).
- T169 — removidos `apps/web/src/dof/conferidos-dof.tsx`, `apps/web/src/documentos/emissao-em-lote.tsx` e o campo
  `conferenciaDof` (`packages/contratos/src/lista-documentos.ts`, `apps/api/src/documentos/lista-documentos.ts`, com as duas
  colunas SQL que só ele usava). Também saíram, por ficarem sem uso: `apps/web/src/dof/preconferencia-dof.tsx` e
  `DevolverRascunhoDof` (`devolucao-dof.tsx`), que serviam ao destinatário no assistente em modo leitura (pendência da
  fatia 10), os ramos de DTC conferida e de devolução pelo destinatário em `dtc/documento.tsx` (a DTC conferida e a
  encaminhada ao destinatário abrem na revisão) e o aviso genérico "Sobre a emissão oficial" (`AvisoAprovacaoModelo`), que
  dizia o mesmo para todos: o estado do modelo vem por item e o limite do tipo (totais inferidos da DTC Comissionado,
  modelo provisório da DTC INSS) continua uma vez na prévia da revisão e da fila (`avisoDoTipo`). Testes adaptados sem
  perder cobertura: `contratos` (o item com `conferenciaDof` é recusado), `dtc` e `encaminhamento-dof` (a conferência e a
  elegibilidade vêm de `conferencia` e `emissao`; o campo não aparece), `interface-rascunhos` (conferir, devolver e
  emitir pelo destinatário e pelo admin na revisão; seleção da fila na tabela), `interface-dtc` (o lote virou a fila, com
  a chave repetida no retry, a recusa por modelo sem termo técnico e o inelegível bloqueado; a DTC conferida emite na
  revisão), `interface-ajustes-visuais` (motivos dos botões na revisão e no diálogo), `interface-componentes` (os
  arquivos removidos não voltam; a revisão e a fila usam o diálogo único) e as massas (`interface-busca-servidor`,
  `tests/visual/fixtures.ts`).
- T170 — cenários `dof-conferida` (agora a revisão, os três perfis), `revisao-encaminhada` (coordenador destinatário e
  admin), `revisao-analista` (`#/dofs/{id}/revisao` no próprio rascunho), `revisao-emitir` (diálogo de "Emitir DOF"),
  `fila-emissao` e `fila-resumo`; sai `emissao-lote`. A fixture visual passou a simular `POST .../emitir` e
  `GET emissoes/:id` (PDF que falhou). A auditoria confere que o admin não vê "Revisar e emitir", "Revisei e autorizo" nem
  a seleção da fila. Revisão das capturas a 1366x768 e 1024x768: os dois motivos iguais ("Marque Revisei a prévia")
  apareciam colados numa linha (viraram um só, ligado aos dois botões: "Marque "Revisei a prévia" para conferir ou
  emitir."); os cartões de dados do painel foram compactados para "Devolver ao autor" caber na primeira tela a 1366x768; a
  fila deixou de herdar o estilo de formulário do `.painel` (rótulo "Zoom" acima do seletor).
- Revisão da fatia 11 (04/12/2026), achados corrigidos, com teste quando é comportamento (sem afrouxar os testes):
  (1) "Revisei a prévia" volta a desmarcado sempre que a prévia exibida muda (`useEffect` em `previa` no
  `PainelDecisao`) e fica bloqueado enquanto a prévia carrega: depois de um 409 de fonte na mesma revisão, a prévia nova
  (outra prova da fonte e outro relatório) precisa ser revisada e marcada de novo antes de Conferir ou Emitir. O caso de
  `interface-rascunhos` voltou a exigir a nova marcação depois do 409 (como antes da fatia). (2) Fila: uma queda de
  conexão na autorização deixa o documento "incerto" (o servidor pode ter gravado a emissão) e "Pular" fica bloqueado,
  com o motivo, até a nova tentativa com a mesma chave responder; o resumo nunca diz "Pulada" de uma emitida. (3) Fila:
  a recusa temporária "A fonte está sendo atualizada..." (409 da sincronização; `conflitoTransitorio` em `comum.ts`)
  mantém o documento pendente na fila, com o erro e a mesma chave, em vez de "Não emitida". (4) DTC conferida pelo
  autor no editor (`dtc/documento.tsx`): como a DOF, volta à lista com "{tipo} conferida. Ela segue para emissão em
  Conferidas." (antes ficava "Conferida" sem Emitir nem Devolver, e o F5 trocava a tela). (5) Lista: com o endereço
  de um documento diferente do aberto (Voltar depois de "Emitir e abrir a próxima"), a tela mostra "Abrindo
  documento..." enquanto procura, em vez de deixar a revisão do outro ativa; se a procura falha, "Não foi possível
  abrir o documento." com "Tentar de novo"; se o documento é o emitido nesta sessão, o aviso diz "Este documento já foi
  emitido (N° ...) e saiu das listas de trabalho; consulte Documentos emitidos.". (6) Revisão: depois de conferir (ou de
  um 409), se o foco ficou no body com o painel remontado, ele volta ao título da revisão; o aviso "{tipo} conferida."
  saiu do painel (remontado pela `key`) para uma região `role=status` sempre montada em `Revisao`, acima da prévia e do
  painel (classe `aviso-revisao`). (7) Fila: o motivo de uma devolução que falhou volta preenchido no diálogo
  (`motivo.inicial`), como na revisão. Testes: `interface-revisao` passou a 15 casos (DTC conferida no editor; recusa
  temporária na fila; e, nos casos existentes, foco depois de conferir pelo teclado, Voltar depois de "Emitir e abrir a
  próxima" com as listas seguradas, "Pular" bloqueado depois da queda de rede, motivo preservado na devolução que
  falhou, `expect.poll` com `{ timeout: 10000 }` no fechamento do diálogo e, no lugar do `waitForTimeout(300)`, o sinal
  de entrega da prévia segurada (`previasEntregues` na massa) mais uma volta da página); `interface-dtc` espera o texto
  final do motivo da 3ª DTC da fila (antes lia uma vez o "Aguarde a prévia..."). A massa `revisao-simulada.ts` ganhou
  `segurarListas`, `fonteOcupada`, `falharRedeDevolucao` e `previasEntregues`. Prova de que os novos testes protegem:
  com as correções (1), (2), (5) e (6) desfeitas, 4 casos falham (`f11-teste-mut.log`). Rodados com o código final:
  `npm run build`, `npm run typecheck`, `npx tsc -p tsconfig.tests.json --noEmit` e `interface-revisao`,
  `interface-rascunhos`, `interface-dtc`, `interface-busca-servidor`, `interface-componentes`, `fluxos-cliques` e
  `interface-ajustes-visuais`, todos verdes. Depois disso, a baseline visual foi regerada (`f11-rev-visual-baseline.log`)
  e conferida na fase de comparação (`f11-rev-visual.log`): 70/70 cenários.
- Corrida encontrada na suíte completa (`f11-rev-suite.log`; 1 caso de `interface-rascunhos`, intermitente): depois do F5
  num documento que abre na revisão, o clique no menu "DOFs" podia ser desfeito. O efeito que troca o endereço do
  documento pelo da revisão rodava depois do clique, com o endereço antigo na closure, e o `replaceState` levava a tela de
  volta à revisão. Agora o efeito só troca para a revisão se o endereço atual ainda é o do documento
  (`lista-documentos.tsx`). A corrida é de um ciclo do React e não tem reprodução determinística; conferido com
  `interface-rascunhos` 3 vezes seguidas (48/48) e `interface-revisao` + `interface-dtc` (27/27).
- Versão do pacote raiz: 0.13.0 (`package.json` e `package-lock.json`). T163 marcada: a fatia 10 foi implantada na
  Produção em 04/12/2026 (v0.12.0).
- Sem endpoint novo, sem mudança no esquema do banco, no motor de cálculo, nos modelos do PDF ou na matriz de permissões.

**Checkpoint**: revisão e emissão numa tela; fila com autorização por documento.

---

## Phase 12: User Story 4 — DTC em tela única (fatia 12) (P2)

**Goal**: DTC em tela única por etapas (Dados, Períodos, Cargos ou Documentação, Revisar),
aberta pela ficha com o tipo escolhido, uma confirmação e aviso do tipo uma vez (US4 cena 2,
FR-020, FR-022). Sem mudança na API (`PATCH /dtc/:id` já grava tudo de uma vez).

**Independent Test**: criar uma DTC de cada tipo pela ficha, revisar e emitir ou enviar para
conferência com uma gravação e uma confirmação; corrigir uma devolvida com o motivo visível.

### Tests for fatia 12 ⚠️ escrever primeiro; devem falhar

- [X] T172 [US4] Reescrever `tests/interface-dtc.test.ts`: "Nova DTC ▾ › Comissionado" na ficha abre a etapa Dados com tipo e vínculo definidos, sem filtro escondido (US4 cena 2); etapas Dados, Períodos, Cargos (Comissionado) ou Documentação (INSS) e Revisar, com rota `#/dtcs/{id}?etapa=` (FR-020); grade com cabeçalho agrupado (Deduções, Incorporações), legenda e coluna Ano fixa; aviso do tipo ("Totais inferidos", "Modelo INSS provisório") uma vez (FR-022); "Conferi a prévia com os documentos" + "Emitir agora" ou "Enviar para conferência" → uma gravação (sem motivo só no 1º salvamento) e uma confirmação (US4 cena 3); DTC aberta em duas abas → 409 avisado, sem sobrescrita
- [X] T173 [P] [US4] Em `tests/fluxos-cliques.test.ts`, acrescentar os objetivos (d) preparar DTC a partir da ficha em 4 a 6 cliques, 1 tela e 1 confirmação, e (e) corrigir DTC devolvida em cerca de 4 cliques com o motivo visível (quickstart roteiro 9; SC-008)

### Implementation for fatia 12

- [X] T174 [US4] Criar `apps/web/src/dtc/assistente-dtc.tsx` *(NOVO)* juntando `apps/web/src/dtc/editor.tsx` e `apps/web/src/dtc/documento.tsx` numa tela por etapas, com a grade de períodos (cabeçalho agrupado, legenda, coluna Ano fixa), uma confirmação, aviso do tipo uma vez e "Emitir agora"/"Enviar para conferência" pela matriz e flags; rotas `#/dtcs/nova?vinculo=&tipo=` e `#/dtcs/{id}?etapa=` em `apps/web/src/aplicacao/rotas.ts`
- [X] T175 [US4] Em `apps/web/src/cadastro/detalhe.tsx`, ligar "Nova DTC ▾" ao assistente com o tipo escolhido e remover `apps/web/src/dtc/busca-servidor.tsx` ("Selecionar servidor"), com os testes que o citavam; com T174 faz passar T172 e T173
- [X] T176 [US4] Acrescentar os cenários visuais das etapas da DTC (os três tipos) em `tests/visual/cenarios.ts`, rodar `npm run test:visual` e regerar `tests/visual/baseline.json`
- [ ] T177 [US4] Implantação da fatia 12: PR próprio, CI verde, merge e atualização da Produção pelo procedimento normal ([docs/INSTALACAO.md](../../docs/INSTALACAO.md) §8). Pronto quando: US4 cenas 2 e 3; os cliques de (d) dentro da meta

**Notas de execução da fatia 12 (04/12/2026)** — divergências entre o texto das tarefas e o código ou a
decisão vigente, e decisões tomadas onde a spec não cobria (sempre a opção com menos dado exposto e nada gravado sem o
operador pedir):

- TDD: `tests/interface-dtc.test.ts` reescrito (15 casos) e os objetivos (d) e (e) de `tests/fluxos-cliques.test.ts`
  (2 casos) rodaram contra a origin/main (38b16c4c) antes da implementação: `f12-antes.log` (15 de 15 casos novos falham:
  sem etapas, sem assistente, sem gravação no gesto; passam só os que não mudaram, a regeneração dos anos e a fila).
- T174 — `apps/web/src/dtc/assistente-dtc.tsx` (novo; estado, cabeçalho, etapa Revisar e rodapé), `etapas-dtc.tsx`
  (Dados, Períodos com a grade, Cargos, Documentação), `nova-dtc.tsx` (DTC nova) e `dtc-aberta.tsx` (DTC salva). Abas de
  etapa "1. Dados", "2. Períodos", "3. Cargos"/"3. Documentação" e "Revisar", com setas, Home e End, foco no título da
  etapa (ou no campo de "Corrigir") e a etapa no endereço por replaceState (`#/dtcs/{id}?etapa=`; F5 reabre nela). Grade
  por período: cabeçalho em dois níveis (Deduções: Faltas, T/S, P/F, I/P, Outros; Incorporações: PB, PV, Licença-prêmio),
  a legenda das siglas e a coluna Ano fixa (`position: sticky`) na rolagem horizontal do contêiner. Aviso do tipo uma vez,
  no cabeçalho, visível em todas as etapas (`AvisoDoTipo`: "Totais inferidos." no Comissionado, "Modelo INSS provisório."
  no INSS); saíram as descrições do tipo que repetiam o limite e a frase da prévia. Rodapé de uma linha como o da DOF:
  totais ao vivo, "Alterações não salvas"/"Tudo salvo", o motivo único (só a partir do 2º salvamento), "Salvar" ou Ctrl+S,
  "Anterior" e "Próximo". **Decisões:** (1) na etapa Revisar, os gestos são botões, sem escolha prévia: "Enviar para
  conferência" (com o coordenador, a lista só é pedida ao chegar a Revisar), "Conferir" e "Emitir agora", pela matriz e
  pelas flags do item; cada um grava antes, se houver alteração (uma gravação: `POST /dtc` sem motivo ou `PATCH /dtc/:id`
  com o motivo do rodapé), e conclui; a falha da 2ª chamada diz "Rascunho salvo; ... não foi feito(a): ...". A única
  confirmação é a marcação "Conferi a prévia com os documentos" (que cai quando o conteúdo muda); "Emitir agora" abre, além
  dela, o `<DialogoConfirmacao>` com o resumo (FR-031), e cancelar não grava nada. (2) O primeiro salvamento de uma DTC
  nova (também pelo rodapé) exige a marcação: a API exige `confirmacaoDados: true`, que antes vinha de uma caixa própria.
  (3) Conflito de edição (409; outra aba ou outra pessoa): alerta "Esta DTC foi alterada em outra aba ou por outra pessoa",
  sem nova tentativa e sem sobrescrever; o que foi digitado fica na tela, e "Recarregar a DTC" (com a confirmação de saída
  nativa) relê a revisão atual. (4) A prévia é a da API enquanto nada muda na tela; com alteração, é montada no navegador
  com o mesmo motor e o mesmo modelo. (5) O cadastro de referência (sem os ajustes) só é lido por quem edita; o admin
  consulta os dados da prévia, sem campos e sem essa leitura. (6) "Ir para a etapa" da faixa da devolução leva a Períodos;
  a faixa fica no cabeçalho, com o motivo à vista em todas as etapas, lido uma vez, e sai quando a correção é salva.
  (7) "Retirar encaminhamento" passou ao diálogo único com o motivo, como na DOF. (8) A DTC nova é tela própria
  (`NovaDtc`), mantida montada quando o primeiro salvamento troca o endereço para `#/dtcs/{id}` (`app.tsx`, como a DOF);
  "Fechar" volta à ficha; a conferida pelo autor vai a Conferidas com o aviso. Na lista, a DTC aberta (rascunho,
  devolvida, encaminhada pelo autor, cópia) usa o assistente; a conferida e a encaminhada a quem não é o autor continuam
  na revisão (fatia 11).
- T175 — a ficha já tinha "Nova DTC ▾" (fatia 7); agora ele abre o assistente na etapa Dados, com o tipo e o vínculo.
  Removidos `apps/web/src/dtc/busca-servidor.tsx` ("Selecionar servidor") e o registro da busca em `app.tsx`; também
  `dtc/editor.tsx`, `dtc/documento.tsx` e `aplicacao/etapas.ts` (conversão aba↔etapa), sem uso. **Decisão (revista na
  revisão da fatia):** o seletor de tipo da lista de DTCs saiu, porque o tipo escolhido ali se perdia no caminho até a
  ficha; "Nova DTC" na lista leva direto à busca de servidor, como "Nova DOF". O Esc que fechava aquele seletor passou ao
  "Nova DTC ▾" da ficha (teste em `interface-ajustes-visuais` e cenário visual `dtcs-nova-dtc`, agora na ficha). Sem
  vínculo, `#/dtcs/nova?tipo=` (endereço colado) diz "Abra a ficha do servidor para preparar a DTC ..." com "Buscar servidor". Testes adaptados: `interface-busca-servidor` (saem os 2 casos da
  seleção de servidor da DTC; a busca por CPF e o CPF mascarado continuam provados no Início), `interface-rascunhos` (a
  cópia de DTC abre no assistente, na etapa Dados), `interface-componentes` (arquivos novos e removidos),
  `interface-revisao` (o autor confere a DTC pela etapa Revisar) e a massa `tests/apoio/revisao-simulada.ts`
  (referências do vínculo e coordenadores).
- T176 — cenários `dtc_{tipo}-etapa-{dados,periodos,cargos|documentacao,revisar}` (editores; o admin na etapa Revisar,
  só leitura) e `dtc_{tipo}-nova` (pela ficha), nos três tipos; saem `-detalhe` e `-editor-N`; `dtc-encaminhada` abre a
  etapa Revisar para o autor. O `preparar` de todos os cenários da DTC foi conferido num teste temporário (86 casos, a
  1366x768 e 1024x768, sem rota inesperada nem rolagem horizontal), removido depois. **Pendente:** `npm run test:visual` e
  a regeneração de `tests/visual/baseline.json` (com o coordenador).
- Verificação: `npm run build` e `npm run typecheck` (inclui `tsc -p tsconfig.tests.json`) sem erros; `interface-dtc`
  15/15; `fluxos-cliques` e `interface-revisao` 25/25; `interface-rascunhos`, `interface-busca-servidor`,
  `interface-componentes`, `interface-ajustes-visuais`, `interface-inicio`, `interface-emitidos` e `rotas-web` 113/113;
  `lgpd-navegador` e `referencias-transferencia` 11/11. Objetivo (d): 6 cliques (Nova DTC ▾, tipo, Próximo, Próximo,
  "Conferi a prévia com os documentos", "Salvar e conferir"), nenhum motivo, uma gravação (`POST /dtc`) mais a conferência
  no mesmo gesto, a tela da DTC nova até a gravação. **Decidido pelo responsável em 04/12/2026:** na DTC Comissionado (a da
  US4 cena 2), a etapa Cargos é obrigatória (FR-020) e a meta (d) passa a ser de até 7 cliques; nos demais tipos continua
  de 4 a 6. A medida está em `fluxos-cliques` ("objetivo (d), DTC Comissionado"). Objetivo (e): 3 cliques a partir do Início (cartão, "Ir para a
  etapa", "Salvar alterações"), um motivo, com o motivo da devolução visível antes de editar.
- Versão do pacote raiz: 0.14.0 (`package.json` e `package-lock.json`).
- Sem mudança na API, no esquema do banco, no motor de cálculo, nos modelos do PDF ou na matriz de permissões.

**Checkpoint**: DTC em tela única.

---

## Phase 13: User Story 7 — Dados: importação em 3 passos (fatia 13) (P3) ⛔ depende de outra spec

**Goal**: área Dados com Importar planilhas (Arquivo, Conferir, Gravar), Importações
realizadas e Atualização automática (US7, FR-027).

**⛔ Dependência**: o assistente depende da **spec da importação única da base de 18
tabelas**, que ainda não foi criada (sai de `docs/DADOS_E_IMPORTACAO.md`, seção "Importação
única da base de 18 tabelas"). A estrutura está definida (18 tabelas em 5 módulos, um CSV
por tabela, financeiro um arquivo por ano; [docs/DADOS_SISDOC.md](../../docs/DADOS_SISDOC.md),
seção 5, e [docs/DADOS_E_IMPORTACAO.md](../../docs/DADOS_E_IMPORTACAO.md)) e a
[base fictícia de 04/12/2026](../../docs/BASE_FICTICIA.md) está disponível para os testes.
O responsável decidiu em 04/12/2026 (DI-1 a DI-11 em `docs/DADOS_SISDOC.md`, seção 6): um só
pacote (ZIP) com as 18 tabelas, pela tela e pela futura API, em segundo plano e em lotes,
com cruzamento interno. As decisões pedem a emenda 2.0.0 da constituição. Esta fase não
detalha o que depende do de-para e do cruzamento; essas tarefas saem da spec própria. Durante a
transição, o formato antigo (pacote de 6 tabelas) continua na API e na CLI.

**Independent Test**: (depois da spec própria) importar a base fictícia (um CSV por tabela),
conferir sem gravar, gravar e ver os problemas em Importações realizadas; com a base suja, os
problemas apontam a tabela e a linha certas.

- [ ] T178 [US7] Gate: confirmar que a emenda 2.0.0 da constituição foi aprovada, que a spec da importação única da base de 18 tabelas existe e foi aprovada pelo responsável (com as decisões DI-1 a DI-11 de `docs/DADOS_SISDOC.md` e as pendências P1 a P16 que ela exigir resolvidas) e que cada regra de validação foi testada contra amostra real antes de ser ativada (constituição: "Toda regra de validação de dados é testada contra uma amostra real antes de ser ativada"). A base fictícia de 04/12/2026 serve para os testes de formato, chaves, volume, recall e cruzamento (critério de aceite em `docs/DADOS_E_IMPORTACAO.md`), mas não substitui a amostra real. Sem isso, nenhuma tarefa abaixo que dependa do de-para ou do cruzamento começa
- [ ] T179 [P] [US7] *(adiantável sem a spec, plan.md fatia 13)* Em `tests/interface-cargas.test.ts` e `tests/visual/cenarios.ts`, escrever primeiro (devem falhar) os testes da área Dados com o que não depende do adaptador: rotas `#/dados/importar`, `#/dados/importacoes` e `#/dados/atualizacao`; Atualização automática em frases nos estados configurada, atrasada e suspensa; não configurada mostra frase explicativa, link "Importar planilhas" e a instrução técnica recolhida em "Para a equipe de TI" (US7 cena 3; FR-027 parte)
- [ ] T180 [US7] *(adiantável)* Mover `apps/web/src/transferencia/` para `apps/web/src/dados/` *(NOVO)* (`importar.tsx`, `importacoes.tsx`, `atualizacao.tsx`), com os textos do glossário e os estados de T179, sem mudar a importação atual (FR-027 parte); faz passar T179
- [ ] T181 [US7] Depois de T178: gerar as tarefas do assistente Arquivo/Conferir/Gravar (envio de um ZIP com as 18 tabelas, cartões por grupo de tabelas, reconhecimento de cada arquivo pelo nome da tabela, conferência e gravação em segundo plano com progresso, problemas com tabela, linha real, regra, "O que fazer" e causa raiz, CSV, diálogo com totais), de Importações realizadas (problemas na linha, "Desfazer" com motivo) e dos cenários visuais restantes (fechando SC-006 com a área Dados) no `tasks.md` da spec própria, testes antes da implementação, e executá-las por ela (FR-027 resto; US7 cenas 1 e 2)
- [ ] T182 [US7] Implantação: cada entrega desta fase em PR próprio, pelo procedimento normal ([docs/INSTALACAO.md](../../docs/INSTALACAO.md) §8), salvo o que a spec própria decidir. A ampliação do núcleo (decisão DI-2) muda o banco e o `data-model.md`: o caminho dessa mudança na Produção sai da spec própria

**Checkpoint**: área Dados no menu com textos e estados; assistente da base de 18 tabelas
pela spec própria.

---

## Phase 14: Polish & Cross-Cutting Concerns

**Purpose**: auditoria visual completa, documentação, quickstart executado, análise de
consistência e tarefas exigidas pela constituição.

- [ ] T183 Auditoria visual completa: `npm run test:visual` cobrindo todas as telas do inventário da auditoria (seção 4, 26 telas), inclusive Dados e Administração e as rotas novas, a 1366x768, 1024x768 e zoom de 150% e de 200% (cenários novos em `tests/visual/`), sem rolagem horizontal da página, tabelas largas no contêiner com a primeira coluna fixa, axe-core sem violações graves e papéis `status`/`alert`; comparar com `docs/auditoria/auditoria-visual-2026-11-27.md` e regerar `tests/visual/baseline.json` só para mudança intencional (SC-006, SC-007)
- [ ] T184 [P] Atualizar `docs/OPERACAO.md`: "Perfis e permissões" (matriz nova, admin só consulta, analista emite o próprio), "Navegação e listas" (menu por objetivo, rotas, Início), "Consulta de servidores" (busca no cabeçalho, ficha em abas), "DOF" (assistente, gravação única, motivo dispensado na criação, "Emitir agora"), "DTC" (tela única, encaminhamento, motivo da devolução), "Histórico…" → "Documentos emitidos", auditoria filtrada e CSV
- [ ] T185 [P] Atualizar `docs/ia/CONTEXTO.md` (o admin deixa de operar documentos: só consulta, cancela e exclui; o analista emite o próprio documento; DTC com encaminhamento; matriz única em `packages/contratos/src/permissoes.ts`; rotas por hash só com identificadores) e conferir `docs/ia/INVARIANTES.md` (nada pessoal em URL, título ou armazenamento)
- [ ] T186 [P] Acrescentar em `CHANGELOG.md` a entrada da spec 002-telas-operador (fatias entregues, regras de negócio novas, troca do banco da fatia 3 com a data) e atualizar `docs/ROADMAP.md` (pendente: fatia 13 pela spec da importação da base de 18 tabelas)
- [ ] T187 Remover código morto restante (componentes, contratos e auxiliares sem uso depois das fatias 4 a 12; `GET /historico` marcado como substituído conforme [contracts/emitidos-busca.md](contracts/emitidos-busca.md)) e rodar `npm run typecheck`, `npm test` e `npm run test:visual` em Windows e Linux (CI)
- [ ] T188 Executar todos os roteiros de `specs/002-telas-operador/quickstart.md` (1 a 10) e registrar o resultado no próprio `quickstart.md`, roteiro a roteiro (data, comando, resultado, sem dado pessoal)
- [ ] T189 Sessão com operadores para o SC-009 (analista e coordenador, objetivos (a) a (e), na instalação de teste com dados fictícios, nunca a Produção), combinada com o responsável; registrar a taxa de sucesso na primeira tentativa em `specs/002-telas-operador/quickstart.md`
- [ ] T190 Rodar `/speckit-analyze` sobre `spec.md`, `plan.md` e `tasks.md` desta feature e resolver ou registrar cada achado

### Tarefas exigidas pela constituição

- [ ] T191 Conferir que `specs/000-baseline/data-model.md` continua refletindo o `esquema.sql` (nenhuma coluna, tipo, tamanho ou obrigatoriedade mudou; `tests/esquema-baseline.test.ts` verde), inclusive depois da fatia 3 (T061)
- [ ] T192 Garantir o registro da emissão (quem, quando, matrícula, vínculo) também na emissão direta e na do analista: verificar em `tests/emissao.test.ts` e `tests/dtc.test.ts` `emissao.emitido_por`, `emissao.emitido_em`, matrícula e vínculo no snapshot e a conferência literal (pelo autor, por coordenador ou sem conferência) derivada de `documento.criado_por/conferido_por/conferido_em` e `emissao.emitido_por/emitido_em` (princípio VII; FR-015b)
- [ ] T193 Revisar a exposição de dados pessoais (LGPD): busca exige termo na API e mascara o CPF; nada pessoal em URL, título, `localStorage`, `sessionStorage` (`tests/lgpd-navegador.test.ts`); auditoria, contadores e painel sem `detalhes`, `ip` ou nome em claro; motivo da devolução só para participantes, com auditoria (princípio VII; SC-005)
- [ ] T194 Confirmar que nenhum modelo de documento mudou (`tests/modelos-oficiais.test.ts`, `tests/nome-pdf.test.ts` verdes; `packages/templates` intacto), portanto sem nova aprovação de modelo (SC-010) e sem conferência contra dossiê real nesta spec (N/A: nenhum modelo alterado); registrar no PR final as demais tarefas da constituição como N/A, com o motivo: regras de validação contra amostra real (ficam com a spec da importação da base de 18 tabelas, T178); divergências como pendência (nenhuma regra de validação nova; as telas só sinalizam, princípio II); exemplos numéricos de cálculo (nenhuma regra de cálculo nova; os totais ao vivo de T159 reaproveitam `@sisdoc/calculo` e o financeiro não ganha somatório, FR-009)

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (1)**: sem dependências.
- **Foundational (2)**: depende de Setup. **2A (fatia 1) → 2B (fatia 2)**; bloqueia todas as
  fases de história.
- **Fase 3 (fatia 3)**: depende da fatia 2. A implantação (T071–T074) **precede a
  primeira carga real** na Produção; as demais fatias não dependem dela para o código, mas
  "Emitir agora" do analista e a DTC encaminhada só aparecem depois dela.
- **Fase 4 (fatia 4)**: depende das fatias 1 e 2 (plan.md): T087 gera a descrição dos perfis
  a partir de `packages/contratos/src/permissoes.ts`, criado em T033, e T083 troca o diálogo de
  "Emitir agora" criado em T042.
- **Fase 5 (fatia 5)**: depende da fatia 2 e da 4 (componentes); lê `origem = 'encaminhada'` só
  com a fatia 3.
- **Fase 6 (fatia 6)**: depende da 4.
- **Fase 7 (fatia 7)**: depende da 6.
- **Fase 8 (fatia 8)**: depende da 2 e da 6.
- **Fase 9 (fatia 9)**: depende da 4 e da 6.
- **Fase 10 (fatia 10)**: depende da 2, 4 e 6.
- **Fase 11 (fatia 11)**: depende da 2 e da 10 (e da 3 para o analista na fila).
- **Fase 12 (fatia 12)**: depende da 5, 10 e 11 (e da 3 para "Enviar para conferência").
- **Fase 13 (fatia 13)**: depende da 6 **e da spec da importação da base de 18 tabelas**
  (a criar a partir de `docs/DADOS_E_IMPORTACAO.md`; decisões do responsável tomadas em
  04/12/2026; emenda 2.0.0 da constituição; base fictícia disponível para os testes; regras
  testadas contra amostra real antes de ativar). T179 e T180 podem ser
  adiantadas depois das fatias 4 e 6.
- **Polish (14)**: depois das fatias desejadas; T183 fecha o SC-006 só com a fatia 13.

### Ordem das fatias

```text
Setup ─► F1 ─► F2 ─► F3 ─► implantação F3 (autorização ─► recriar-banco ─► aprovar-modelo ×4 ─► registro) ─► 1ª carga real
         F2 ─► F4 ─► F5 (F4 lê a matriz criada na F2)
               F4 ─► F6 ─► F7
                     F6 ─► F8 (também depende de F2)
                     F6 ─► F9
                     F6 ─► F10 (também depende de F2) ─► F11 ─► F12 (também depende de F5)
                     F6 ─► F13 (+ spec da importação da base de 18 tabelas)
Fatias desejadas ─► Polish
```

### User Story Dependencies

- **US1**: cenas 1–2 na fatia 1; cenas 4–5 na fatia 6; cena 3 na fatia 7.
- **US2**: fatia 10 (depende de 2, 4, 6).
- **US3**: cena 7 na fatia 2; cena 6 na fatia 3; colunas e elegibilidade na fatia 5; cenas 1–5
  na fatia 11.
- **US4**: cena 3 na fatia 3; cenas 1 e 4 na fatia 5; cena 2 na fatia 12.
- **US5**: menu na fatia 6; cartões, contadores e recentes na fatia 8.
- **US6**: cópia abrindo o rascunho na fatia 1; diálogos na fatia 4; busca na fatia 9.
- **US7**: fatia 13 (spec própria); textos e estados adiantáveis.
- **US8**: usuários na fatia 4; auditoria na fatia 9.

### Within Each Phase

- Testes primeiro, rodados e **falhando** pelo motivo esperado; depois a implementação.
- Contratos (`packages/contratos`) → serviço da API → controlador → web → cenários visuais →
  baseline → implantação.
- Fim da fase: `npm run typecheck`, `npm test` e `npm run test:visual` verdes; PR próprio.

### Parallel Opportunities

- Setup: T002 e T003.
- Fatia 1: T005 a T013 (arquivos de teste diferentes); T016, T021 e
  T022.
- Fatia 2: T026, T028 a T032; T034 em paralelo com T033 só depois de
  T025.
- Fatia 3: T048, T049, T053 a T057 (os casos de gatilho em
  `tests/fundacao.test.ts` são sequenciais entre si); as mudanças do `esquema.sql`
  (T058–T060) são sequenciais (mesmo arquivo).
- Fatia 4: T075 a T081 (T078a depois de T078, mesmo arquivo); T085 a T087; T084 → T084a
  (mesmo arquivo `lista-documentos.tsx`).
- Fatias 8 e 9 podem andar em paralelo, por pessoas diferentes, depois da 6.
- Fatias 5 e 6 podem andar em paralelo depois da 4.

---

## Parallel Example: Foundational (fatia 1)

```text
Em paralelo (testes, arquivos diferentes):
  T005 tests/contratos.test.ts — q obrigatório e cpfMascarado
  T006 tests/referencias-transferencia.test.ts — 400 sem itens
  T007 tests/interface-busca-servidor.test.ts — Início sem /servidores
  T008 tests/interface-ajustes-visuais.test.ts — botões desabilitados
  T013 tests/visual/fixtures.ts — matriz real nas fixtures
Depois: T014 → T015 → T017; em paralelo T016, T021, T022; T020 depois de T018 (mesmo arquivo `lista-documentos.tsx`)
```

## Parallel Example: Foundational (fatia 2)

```text
Depois de T025 (matriz):
  T026 tests/contratos.test.ts
  T028 tests/dtc.test.ts
  T029 tests/encaminhamento-dof.test.ts
  T030 tests/fundacao.test.ts
  T031 tests/interface-rascunhos.test.ts + tests/interface-dtc.test.ts
Implementação: T033 → T034 → T035 → (T036 | T037+T038 | T039) → T040 → T041 → T042
```

## Parallel Example: User Story 3 (fatia 3)

```text
Em paralelo:
  T048 tests/esquema-baseline.test.ts — trigger cargo_encaminhado
  T049 tests/permissoes.test.ts — emitir = analista, coordenador
  T053 tests/contratos.test.ts — nomes neutros
  T055 tests/interface-rascunhos.test.ts — Emitir agora do analista
  T056 tests/interface-dtc.test.ts — Encaminhadas da DTC
Em sequência: T045 → T046 → T047 (mesmo arquivo); T058 → T059 → T060 (esquema.sql)
Implantação, estritamente em ordem: T071 → T072 → T073 → T074
```

## Parallel Example: fatia 4

```text
Em paralelo (testes): T075 … T081 (T078a depois de T078)
Depois de T082 e T083: T084, T085, T086, T087 em paralelo; T084a depois de T084
```

## Parallel Example: User Story 6 (fatia 9)

```text
Em paralelo:
  T138 tests/emissoes-busca.test.ts (NOVO)
  T139 tests/auditoria-filtros.test.ts (NOVO)
  T141 tests/interface-emitidos.test.ts (NOVO)
  T141a tests/fluxos-cliques.test.ts — objetivo (i), localizar emissão
  T142 tests/interface-usuarios.test.ts
Depois: T143 | T144 → T145 | T146 → T147 | T148
```

---

## Implementation Strategy

### MVP First

1. Fase 1 (Setup).
2. Fase 2 (fatias 1 e 2): já entrega US1 cenas 1–2 (nenhuma lista sem termo) e as regras de
   negócio (admin só consulta, emissão direta, registro da conferência, motivo dispensado na
   criação).
3. US1 completa: fatia 4 (pré-requisito de componentes), fatia 6 (rotas) e fatia 7 (ficha).
4. **Parar e validar**: quickstart roteiros 1, 2, 4 e 6; objetivo (a) em até 4 cliques.

**MVP = fatias 1–2 + US1.** A fatia 3 não faz parte do MVP, mas tem prazo próprio: precisa ir à
Produção **antes da primeira carga real** de servidores, porque o `recriar-banco` esvazia o
banco.

### Incremental Delivery

Cada fatia é um PR próprio e vai à Produção sozinha pelo procedimento normal de atualização
([docs/INSTALACAO.md](../../docs/INSTALACAO.md) §8: `git pull`, `npm ci`, `npm run build` e
reinício), sem mudança no banco e sem indisponibilidade além da compilação (SC-010), **exceto a
fatia 3**, que vai pelo `npm run recriar-banco` com autorização explícita no momento e o
registro das aprovações refeito depois (T071–T074).

Ordem sugerida: F1 → F2 → F3 (e sua implantação, antes da 1ª carga real) → F4 → F5 → F6 → F7
(MVP fechado) → F8 → F9 → F10 → F11 → F12 → (F13 quando a spec da base de 18 tabelas existir) →
Polish.

### Parallel Team Strategy

1. Todos: Setup e Fase 2.
2. Depois: pessoa A na fatia 3; pessoa B na 4 → 6 → 7; pessoa C na 5 depois da 4.
3. Depois da 6: fatias 8 e 9 em paralelo; a 10 → 11 → 12 em sequência.

---

## Notes

- [P] = arquivos diferentes, sem dependência de tarefa incompleta. Tarefas no mesmo arquivo de
  teste (por exemplo, `tests/fundacao.test.ts`, `tests/emissao.test.ts`) são sequenciais.
- [US#] liga a tarefa à história; componentes transversais (fatia 4) levam a etiqueta da
  história cuja tela a tarefa altera ou usa primeiro.
- Os números de linha citados (`arquivo.ts:NNN`) vêm do plano e da pesquisa, conferidos no
  worktree em 27/11/2026; se o código mudou, localizar o trecho pelo conteúdo descrito.
- Verificar que cada teste falha antes de implementar; commit por tarefa ou grupo lógico, no
  branch da feature; nenhum commit com dado pessoal.
- Nenhuma tarefa toca `C:\SisDoc` ou o banco da Produção, exceto as implantações: as normais
  (procedimento de atualização, feitas pelo responsável) e as da fatia 3 (T071–T074),
  que exigem autorização explícita no momento.
- A fatia 13 não deve ser detalhada nem implementada além do adiantável antes de existir a spec
  da importação da base de 18 tabelas.
