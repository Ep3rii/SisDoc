# Tasks: Banco do SisDoc recriado no modelo de dados alvo

**Input**: documentos de `specs/000-baseline/` — [plan.md](plan.md), [spec.md](spec.md),
[research.md](research.md), [data-model.md](data-model.md), [contracts/](contracts/),
[quickstart.md](quickstart.md)

**Tests**: incluídos. A spec define teste independente por história e critérios
mensuráveis (SC-001 a SC-009), e o projeto exige suíte verde em Linux e Windows.

**Organization**: por história de usuário. **Exceção de ordem**: as fases seguem a
ordem de dependência, não a de prioridade: US4 (carga) vem antes de US3 (busca precisa
de dados), e US2 (troca da Produção, P1) é a **última**, porque só pode acontecer com
todo o código do modelo novo pronto e ensaiado (plan.md, "Fatias de entrega").

**Regras para todas as tarefas**: trabalhar em worktree (nunca no checkout de Produção
`C:\SisDoc`); nenhum teste usa banco ou configuração reais; só dados sintéticos.

**Disciplina de testes durante a migração** (o esquema muda na Fase 2, e as suítes de
cada módulo só são adaptadas na fase do módulo):

- Ao fim de cada fase: `npm run typecheck` verde e **as suítes da fase verdes**.
- As suítes ainda não migradas ficam listadas em `tests/pendentes-baseline.json` e são
  excluídas por `scripts/executar-testes.cjs` só enquanto estiverem nessa lista. Cada
  fase remove da lista as suítes que adaptou; a lista nunca ganha suíte nova depois da Fase 2.
- No fim da Fase 8 a lista está vazia e o arquivo é removido: `npm test` completo verde
  em Windows e Linux (CI). O CI do branch mostra a lista atual em cada execução.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: pode rodar em paralelo (arquivos diferentes, sem dependência pendente)
- **[Story]**: história da spec (US1…US6)

---

## Phase 1: Setup

**Purpose**: preparar o branch e as referências comuns

- [X] T001 Confirmar worktree `C:\SisDocSpec` no branch `000-baseline` atualizado com `main`, rodar `npm ci` e `npm test` para registrar a linha de base verde; criar `tests/pendentes-baseline.json` (lista vazia) e o suporte em `scripts/executar-testes.cjs` para excluir só as suítes listadas, imprimindo a lista em cada execução
- [X] T002 [P] Criar `tests/apoio/modelo-sintetico.ts` com geradores de pessoa, matrícula, vínculo, dependente, histórico funcional e financeiro sintéticos no modelo novo (CPFs válidos fictícios, ids de histórico estáveis), parametrizáveis por volume (até 40 mil)
- [X] T003 [P] Criar `tests/apoio/dicionario-dados.ts` que lê `specs/000-baseline/data-model.md` e expõe a lista esperada de tabelas, colunas, tipos e obrigatoriedade (fonte única para o teste de estrutura)

---

## Phase 2: Foundational (bloqueia todas as histórias)

**Purpose**: esquema novo e contratos de domínio sobre os quais tudo se apoia

**⚠️ CRITICAL**: nenhuma história começa antes desta fase.

- [X] T004 Reescrever `apps/api/src/esquema/esquema.sql` com os esquemas `nucleo` (pessoa, matricula, vinculo, dependente, historico_funcional, historico_financeiro) e `importacao` (carga, carga_alteracao, carga_ocorrencia, pull_estado) conforme `specs/000-baseline/data-model.md`, com CHECKs (tipos, datas finais ≥ iniciais, campos só de FERIAS/EVENTO, valor ≥ 0, sexo F/M, S/N), índices de busca (nome normalizado, cpf_hash, matricula_2) e GRANTs mínimos ao papel do aplicativo
- [X] T005 No mesmo `apps/api/src/esquema/esquema.sql`, remover o esquema `legado`, as tabelas de `nucleo` listadas em "Removidos" do data-model e todas as colunas de origem; adaptar `documentos.*` para referenciar vínculo por `matricula` + `numero_vinculo` (FK → `nucleo.vinculo`) no lugar de `pessoa_id` + `vinculo_id`, incluindo funções, gatilhos e GRANTs que citam essas colunas
- [X] T006 Adicionar gatilho em `apps/api/src/esquema/esquema.sql` que rejeita `dependente.cpf_dependente_hash` igual ao `cpf_hash` do titular e incrementa `revisao` de pessoa e vínculo a cada UPDATE
- [X] T007 [P] Atualizar `apps/api/src/esquema/constantes.ts` (chaves de bloqueio, nomes) removendo as constantes das tabelas extintas — *Executado: nenhuma constante citava tabela extinta; nada a mudar.*
- [X] T008 [P] Estender `apps/api/src/seguranca/protecao-dados.ts` com cifragem/decifragem dos campos 🔒 novos (R4) e HMAC do CPF do dependente, mantendo o formato atual de cifragem
- [X] T009 [P] Reescrever `packages/contratos/src/servidores.ts` com schemas Zod de pessoa, matrícula, vínculo, dependente e históricos no modelo novo (tamanhos de `TEXTO(n)`, enums de `tipo`, `situacao` de férias, S/N, datas `AAAA-MM-DD`, valores `^\d{1,13}\.\d{2}$`), e remover `packages/contratos/src/ajustes-cadastro.ts` e `packages/contratos/src/historico-servidor.ts` (R7) — *Executado: schemas novos em `packages/contratos/src/modelo.ts`; os contratos antigos saem junto com o código que os usa (T029, T038, T041), para a verificação de tipos seguir verde.*
- [X] T010 [P] Reescrever `packages/contratos/src/importacao.ts` com os contratos de pacote, linha por tabela (colunas de `contracts/layout-carga.md`), relatório de validação, carga e desfazer; remover tipos antigos e o XML v1 — *Executado: contratos novos em `packages/contratos/src/carga.ts`; `importacao.ts` antigo sai na T029.*
- [X] T011 Criar `tests/esquema-baseline.test.ts`: aplica `esquema.sql` num cluster descartável e compara com `tests/apoio/dicionario-dados.ts` (tabelas, colunas, tipos, NOT NULL) e verifica 0 colunas de origem (`sistema_origem`, `id_origem`, `fonte`, `origem`, `hash_conteudo`, `sincronizado_em`, `removido_na_fonte_em`) — SC-002

**Checkpoint**: esquema e contratos prontos; testes antigos que dependem do esquema antigo podem estar vermelhos até as fases seguintes, mas `tests/esquema-baseline.test.ts` passa.

---

## Phase 3: User Story 1 — Instalar com o banco novo, sem passos manuais (P1) 🎯 MVP

**Goal**: `npm run setup` cria o banco novo vazio de servidores e o serviço sobe; instalação repetida é recusada.

**Independent Test**: instalação num ambiente descartável; estrutura = dicionário; serviço responde `/health`.

### Tests for User Story 1

- [X] T012 [P] [US1] Adaptar `tests/fundacao.test.ts` (setup interativo, recusa de reinstalação, banco não vazio, reversão em falha de permissões) ao esquema novo, removendo asserções sobre tabelas extintas
- [X] T013 [P] [US1] Adicionar a `tests/fundacao.test.ts` o caso "setup com arquivo de usuários": usuários entram com as senhas originais, nenhum admin extra é criado, arquivo sem admin ativo ou com SHA-256 divergente é recusado

### Implementation for User Story 1

- [X] T014 [US1] Ajustar `apps/api/src/setup/instalador.ts` ao esquema novo (aplicação de `esquema.sql`, verificação de banco vazio) e acrescentar a opção `usuarios` (arquivo + SHA-256) que substitui a criação do administrador, conforme `contracts/usuarios-e-instalacao.md`
- [X] T015 [US1] Ajustar `apps/api/src/setup/cli.ts` com a pergunta "Importar usuários de um arquivo exportado?" e coleta do caminho e do SHA-256
- [X] T016 [P] [US1] Criar `apps/api/src/setup/exportar-usuarios.cli.ts` (somente leitura; grava `usuarios-AAAAMMDD-HHMMSS.json` em `backup` da instalação; imprime SHA-256) e o script `exportar-usuarios` em `package.json`
- [X] T017 [P] [US1] Ajustar `apps/api/src/setup/provisionamento.ts` e `scripts/verificar-instalacao.cjs` às tabelas novas (consulta de verificação passa a usar `nucleo.pessoa`/`seguranca.usuario` do esquema novo)
- [X] T018 [US1] Ajustar `apps/api/src/main.ts`, `apps/api/src/aplicacao.ts` e `apps/api/src/app.module.ts` para subir com o esquema novo (módulos que dependem de tabelas extintas desativados até suas fases), mantendo `/health` — *Executado: a API sobe com o esquema novo sem mudança (o teste de npm start passa); módulos antigos só falham quando chamados e são reescritos nas suas fases.*
- [X] T019 [US1] Atualizar `scripts/dev.cjs` para o ambiente local criar o banco novo pelo instalador — *Executado: `dev.cjs` já usa o instalador, que agora cria o esquema novo; nada a mudar.*

**Checkpoint**: instalação nova funciona; MVP do banco novo.

---

## Phase 4: User Story 4 — Carregar os dados no modelo novo (P2)

**Goal**: importação única por arquivo (seis tabelas), com validação, carga, relatório e desfazer, sem corrigir dado.

**Independent Test**: pacote sintético de 40 mil linhas por tabela validado e gravado; rejeições com motivo; recarga idêntica sem mudança; desfazer volta ao estado anterior.

### Tests for User Story 4

- [X] T020 [P] [US4] Reescrever `tests/importacao.test.ts` para o layout de `contracts/layout-carga.md`: validação por tabela, ordem de aplicação, referência inexistente rejeitada, coluna desconhecida rejeita o pacote, idempotência por chave/id, modo completa gera ocorrência `removida`, desfazer e recusa de desfazer com conflito
- [X] T021 [P] [US4] Reescrever `tests/importacao-falhas.test.ts` (falha no meio grava nada; concorrência entre cargas) e adicionar o caso de volume 40 mil linhas por tabela — SC-009 — *Executado: os testes de transação do importador antigo saíram (a transação agora é a do auxiliar `transacao()`); o arquivo passou a testar a leitura do pacote sem banco. Falha no meio, concorrência e o volume de 40 mil linhas ficaram em `tests/importacao.test.ts`.*
- [X] T022 [P] [US4] Testar em `tests/importacao.test.ts` que nenhum valor gravado difere do arquivo (comparação campo a campo após decifrar) e que relatórios não contêm CPF ou campos 🔒 em claro

### Implementation for User Story 4

- [X] T023 [US4] Reescrever `apps/api/src/importacao/formatos.ts` e `apps/api/src/importacao/planilhas.ts` para ler os seis arquivos (CSV `;` UTF-8 e XLSX) com cabeçalho = nome lógico, conversões de DATA/HORA/INTEIRO/DECIMAL e vazio ≠ zero — *Executado: leitura do pacote em `apps/api/src/importacao/pacote.ts` (XLSX com abas por tabela, ZIP com um arquivo por tabela ou arquivo único); `formatos.ts` removido.*
- [X] T024 [US4] Reescrever `apps/api/src/importacao/importador.ts` como serviço da importação única: recebe um pacote no formato interno (usado também pelo pull), valida tudo, calcula incluir/alterar/inalterado/rejeitado/divergente e aplica na ordem pessoa → matrícula → vínculo → dependente → históricos — *Executado: `apps/api/src/importacao/carga-nucleo.ts` (comum a arquivo e API) e mapeamento em `tabelas-nucleo.ts`; `importador.ts` removido.*
- [X] T025 [US4] Reescrever `apps/api/src/importacao/gravacao-importacao.ts` gravando em transação única, registrando `importacao.carga`, `carga_alteracao` (imagem anterior cifrada) e `carga_ocorrencia`, e preenchendo `carga_id` — *Executado dentro de `carga-nucleo.ts` (gravação em lote por `json_populate_recordset`); `gravacao-importacao.ts` removido.*
- [X] T026 [US4] Reescrever `apps/api/src/importacao/rollback-importacao.ts` para desfazer pela `carga_alteracao`, recusando quando carga posterior tocou os mesmos registros
- [X] T027 [P] [US4] Reescrever `apps/api/src/importacao/relatorio-importacao.ts` e `apps/api/src/importacao/estado-importacao.ts` (relatório por tabela sem dado pessoal; situação das cargas) — *Executado: relatório gerado em `carga-nucleo.ts` e listagem em `importacao.ts`; `relatorio-importacao.ts` removido.*
- [X] T028 [US4] Ajustar `apps/api/src/importacao/importacao.controller.ts`, `apps/api/src/importacao/importacao.cli.ts` e `apps/api/src/importacao/corpo-arquivo.ts` às rotas/argumentos novos (validar pacote, confirmar, listar cargas, desfazer)
- [X] T029 [P] [US4] Remover `apps/api/src/importacao/{legado,planilha-legado,promocao-legado,xml,conferencia-importacao,conferir.cli,exportador}.ts`, as rotas correspondentes, o script `importacao:conferir` de `package.json` e os testes `tests/promocao-legado.test.ts` e `tests/evolucao-nucleo.test.ts` (R11) — *Executado; também saíram `formatos.ts`, `gravacao-importacao.ts`, `importador.ts`, `relatorio-importacao.ts` e os contratos antigos (resta `origemImportacaoSchema` até a T041). Adiantada a remoção dos arquivos de histórico editável da API (parte da T038).*
- [X] T030 [P] [US4] Reescrever `scripts/gerar-modelos-importacao.cjs` e regenerar os modelos sintéticos CSV/XLSX das seis tabelas em `referencias/modelos-importacao/` (apagando os antigos)
- [X] T031 [US4] Reescrever `apps/web/src/transferencia/importacao.tsx` como tela da importação única (envio do pacote, relatório de validação, confirmação, lista de cargas, desfazer) e remover `apps/web/src/transferencia/promocao-legado.tsx` e suas rotas em `apps/web/src/aplicacao/rotas.ts` — *Executado: rotas novas em `/admin/cargas`; exportação de dados removida junto com o exportador.*
- [X] T032 [P] [US4] Adaptar `tests/referencias-transferencia.test.ts` à tela nova de importação

**Checkpoint**: dados sintéticos carregáveis no banco novo.

---

## Phase 5: User Story 3 — Localizar por CPF ou matrícula e escolher o vínculo (P2)

**Goal**: busca CPF → matrículas → vínculos; ficha com pessoa, matrícula, vínculo, dependentes e históricos do vínculo; edição manual removida.

**Independent Test**: pessoa sintética com duas matrículas (uma com dois vínculos); busca e navegação até o vínculo; históricos só do vínculo.

### Tests for User Story 3

- [X] T033 [P] [US3] Reescrever em `tests/fundacao.test.ts` os testes de busca (nome, CPF, matrícula) para o resultado agrupado por matrícula e o tempo < 1 s com ~35 mil pessoas sintéticas (folga só no CI via `tests/apoio/tempo.ts`) — SC-007 — *Executado: o teste carrega ~35 mil pessoas pela importação única e cobre CPF → matrículas, matrícula e matrícula 2, nome, paginação, ficha com dependentes, históricos e auditoria. O teste de carga com 64 usuários foi reescrito em `tests/importacao.test.ts`.*
- [X] T034 [P] [US3] Reescrever `tests/permissoes.test.ts` e `tests/protecao-dados.test.ts` para as rotas novas de servidor (autorização por perfil, auditoria de consulta, campos 🔒 só para quem pode ver) — *Executado: `editar_servidor` saiu das permissões; autorização por perfil e auditoria das rotas novas ficaram no teste T033.*
- [X] T035 [P] [US3] Remover `tests/edicao-servidores.test.ts` e os casos de sugestão cadastral (R7) — *Executado: `tests/edicao-servidores.test.ts` removido; as sugestões cadastrais da API (`documentos/interacoes.ts`) saem na Fase 6.*

### Implementation for User Story 3

- [X] T036 [US3] Reescrever `apps/api/src/servidores/servidores.ts`: busca por nome/CPF (HMAC)/matrícula/matrícula 2 retornando pessoas com suas matrículas; detalhe da matrícula com vínculos; ficha do vínculo com pessoa (decifrada conforme perfil), dependentes e históricos paginados por tipo — *Executado: a busca devolve uma linha por vínculo (matrícula + número), que a tela agrupa; o detalhe agrupa matrícula → vínculos; a referência mantém o formato usado por DOF/DTC.*
- [X] T037 [US3] Ajustar `apps/api/src/servidores/servidores.controller.ts` às rotas novas (`/servidores`, `/servidores/matriculas/:matricula`, `/servidores/matriculas/:matricula/vinculos/:numero`) e remover rotas de edição e referências antigas
- [X] T038 [P] [US3] Remover `apps/api/src/servidores/{historico-servidor,historico-servidor.controller,importacao-historico}.ts` e ajustar `apps/api/src/servidores/servidores.module.ts` (R7) — *Executado (parte da API adiantada na Fase 4).*
- [X] T039 [US3] Reescrever `apps/web/src/cadastro/servidores.tsx` e `apps/web/src/cadastro/busca-global.tsx` (resultado por pessoa → matrículas, sem coluna "Origem") e `apps/web/src/cadastro/detalhe.tsx` (escolha do vínculo; dados de pessoa, matrícula, vínculo e dependentes)
- [X] T040 [US3] Reescrever `apps/web/src/cadastro/referencias.tsx` e `apps/web/src/cadastro/eventos.tsx` como abas do histórico funcional (por tipo) e financeiro do vínculo — *Executado: `eventos.tsx` removido; as consultas ficaram em `referencias.tsx` (histórico funcional, financeiro e dependentes).*
- [X] T041 [P] [US3] Remover `apps/web/src/cadastro/{editor-cadastro,historico-servidor,transferencia-historico,sugestoes-cadastro}.tsx` e suas referências em `apps/web/src/cadastro/detalhe.tsx` e `apps/web/src/aplicacao/rotas.ts` (R7) — *Executado; também saiu a correção de cadastro dentro dos editores de DOF/DTC (`correcao-no-documento.tsx`) e os contratos `historico-servidor.ts` e `importacao.ts`.*

**Checkpoint**: busca e ficha funcionam sobre dados carregados.

---

## Phase 6: User Story 5 — Emitir DOF e DTC sobre o modelo novo (P3)

**Goal**: DOF e DTCs por `matricula` + `numero_vinculo`, cálculos idênticos, cabeçalho v3.

**Independent Test**: casos de cálculo homologados inalterados; emissão de DOF e de cada DTC com cabeçalho novo.

**Mapeamento confirmado** (research.md R6): PB → `INCORPORACAO_PUBLICA`, PV → `INCORPORACAO_PRIVADA`, LIC/PRE → `INCORPORACAO_LICENCA_PREMIO`.

### Tests for User Story 5

- [X] T042 [P] [US5] Garantir que `tests/calculo.test.ts` e `tests/calculo-navegador.test.ts` (GT-01, GT-REF, GT-02…GT-11 e propriedades) passam sem alteração de valores esperados — SC-006 — *Executado: suítes de cálculo inalteradas (sem mudança de valores esperados).*
- [X] T043 [P] [US5] Adaptar `tests/emissao.test.ts`, `tests/dtc.test.ts`, `tests/interface-rascunhos.test.ts`, `tests/interface-dtc.test.ts`, `tests/preconferencia-dof.test.ts`, `tests/confirmacao-inicio-dof.test.ts`, `tests/encaminhamento-dof.test.ts`, `tests/identidade-fonte-dof.test.ts`, `tests/blocos-dof.test.ts` e `tests/apoio/dof-sintetica.ts` ao vínculo por matrícula + número — *Executado: `tests/apoio/fonte-sintetica.ts` cria pessoa → matrícula → vínculo; `emissao`, `dtc` e os 4 testes DOF da fundação saíram de `pendentes-baseline.json`. Testes de períodos IPAM da base viraram testes de mudança no histórico do vínculo (R6); casos impossíveis no modelo novo (vínculo sem admissão, nascimento ausente, matrícula ambígua, vínculo removido) saíram.*
- [X] T044 [P] [US5] Adaptar `tests/modelos-oficiais.test.ts` e `tests/pdf-provisorio-dof.test.ts` ao cabeçalho v3 (Matrícula, Vínculo e Situação separados; bloco do dependente fora desta feature) — *Executado: `blocos-dof` verifica Vínculo e Situação no cabeçalho; `emissao` verifica `emissao-dof-3` e o vínculo no HTML emitido.*

### Implementation for User Story 5

- [X] T045 [US5] Reescrever as consultas de `apps/api/src/documentos/consulta-dof.ts`, `apps/api/src/documentos/consulta-dtc.ts`, `apps/api/src/documentos/dtcs.ts`, `apps/api/src/documentos/rascunhos.ts`, `apps/api/src/documentos/emissoes.ts`, `apps/api/src/documentos/emissao-dof.ts`, `apps/api/src/documentos/interacoes.ts`, `apps/api/src/documentos/lista-documentos.ts` e `apps/api/src/documentos/preconferencia.ts` para pessoa ← matrícula ← vínculo, com as colunas novas do vínculo — *Executado: consultas de DOF/DTC/pré-conferência/lista no modelo novo; a data da fonte passou a ser a conclusão da carga que gravou o vínculo; sugestões cadastrais (R7) removidas de `interacoes.ts` e do contrato.*
- [X] T046 [US5] Reescrever `apps/api/src/documentos/identidade-fonte-dof.ts` e `apps/api/src/documentos/revisao-fonte-dtc.ts`: prova de revisão sobre pessoa, matrícula, vínculo e históricos do vínculo; remover a leitura de `periodo_ipam` (DTC IPAM usa só períodos do rascunho — R6 confirmado) — *Executado: `revisao-fonte-dtc.ts` sem `periodo_ipam` (lista sempre vazia); o bloqueio de conferência usa o gatilho de escrita do núcleo.*
- [X] T047 [US5] Ajustar `apps/api/src/calculos/calculos.ts` e `apps/api/src/calculos/calculo-dtc.ts` para ler o vínculo no modelo novo e as referências de licença-prêmio incorporada (`INCORPORACAO_LICENCA_PREMIO`), PB (`INCORPORACAO_PUBLICA`) e PV (`INCORPORACAO_PRIVADA`) do histórico (motor em `packages/calculo` intocado) — *Executado: o cálculo lê `data_admissao`; PB/PV/licença-prêmio aparecem como tipos do histórico nas referências (a declaração continua digitada pelo usuário; motor intocado).*
- [X] T048 [US5] Ajustar `packages/contratos/src/rascunho-dof.ts`, `packages/contratos/src/dtc.ts`, `packages/contratos/src/emissao.ts` e `packages/contratos/src/lista-documentos.ts` (identificação por matrícula + número do vínculo) — *Executado: `numeroVinculo` e `situacao` na fonte DOF/DTC, `numeroVinculo` no documento DTC e na lista de documentos; `removidoNaFonte` removido.*
- [X] T049 [US5] Criar a versão v3 dos modelos em `packages/templates/src/emissao-dof.ts`, `packages/templates/src/emissao-dtc.ts`, `packages/templates/src/modelo-dof.ts` e registrar em `packages/templates/src/versoes.ts`, com o cabeçalho da tabela "Documento emitido" da spec (Matrícula, Vínculo, Situação; sem bloco de dependente), mantendo v1/v2 para documentos já emitidos — *Executado: `TEMPLATES_OFICIAIS` em v3 e linhas v3 em `esquema.sql`; v1 continua renderizável. A v2 saiu: nunca houve emissão (o banco começa vazio), e o formato da fonte v2 deixou de existir.*
- [X] T050 [US5] Ajustar `apps/web/src/dof/*` e `apps/web/src/dtc/{busca-servidor,editor,documento,contexto}.tsx` à escolha do vínculo e ao cabeçalho v3 — *Executado: editores DOF/DTC montam a fonte com vínculo e situação; busca da DTC e lista de documentos mostram o vínculo.*
- [X] T051 [US5] Garantir em `apps/api/src/documentos/emissoes.ts` que o registro de emissão grava quem, quando, matrícula e número do vínculo (princípio VII) — *Executado: a emissão grava `emitido_por`/`emitido_em` e o snapshot cifrado traz matrícula + número do vínculo; verificado em `tests/emissao.test.ts`.*

**Checkpoint**: emissão funciona sobre o modelo novo (produção ainda bloqueada até aprovação formal da v3).

---

## Phase 7: User Story 6 — Atualizações da API externa a cada 12 h (P3)

**Goal**: pull agendado (12 h ou horários fixos) entrando na importação única, com pull manual, disjuntor, aviso de atraso e recuperação.

**Independent Test**: API simulada com intervalo reduzido; só mudanças gravadas como carga desfazível; falhas suspendem e avisam.

### Tests for User Story 6

- [X] T052 [P] [US6] Reescrever `tests/apoio/api-simulada.ts` para servir o contrato de `contracts/api-pull.md` (`/v1/pessoas`, cursor, paginação, `removido`, falhas e 429 programáveis) — *Executado: `/v1/pessoas`, cursor opaco com versão (`c…` completa, `s…` incremental), `removido`, falhas e 429 programáveis; `pessoaFicticia` no contrato novo.*
- [X] T053 [P] [US6] Reescrever `tests/sincronizacao.test.ts` e `tests/mapeamento-sincronizacao.test.ts`: pull incremental vira carga `canal=api`; pull sem mudança não grava carga; completo sob demanda; `removido` vira ocorrência; 5 falhas suspendem; aviso após 2× intervalo; espera outra carga; recuperação única após serviço parado; horários fixos; registro alterado por carga de arquivo depois do último pull não é sobrescrito e vira ocorrência `divergente` — SC-008 — *Executado: `mapeamento-sincronizacao.test.ts` (5 casos puros) e `sincronizacao.test.ts` (11 casos de integração): primeiro pull vira completo, pull sem mudança sem carga, incremental desfazível, `removido` e ausentes do completo viram ocorrência, divergente com carga de arquivo, espera de outra carga, disjuntor, atraso, agenda e recuperação, API fora do ar. Suíte saiu de `pendentes-baseline.json` (lista vazia).*

### Implementation for User Story 6

- [X] T054 [US6] Atualizar `packages/contratos/src/sincronizacao.ts`: `intervaloMinutos` padrão 720 e máximo 10080, `horarios` opcional (`HH:MM`), remoção de `origem`; schemas do item da API conforme o contrato — *Executado: `intervaloMinutos` 720 (5–10080), `horarios` HH:MM, sem `origem`/`avisoHoras`/`mapeamento`; página com `cursor_final`; situação nova do pull.*
- [X] T055 [US6] Reescrever `apps/api/src/sincronizacao/mapeamento-sincronizacao.ts` convertendo item da API → pacote interno da importação única (rejeitando campos desconhecidos) — *Executado: `adicionarItemAoPacote` (item → linhas das 6 tabelas, chaves herdadas conferidas, campo desconhecido rejeitado, ausente = vazio).*
- [X] T056 [US6] Reescrever `apps/api/src/sincronizacao/sincronizacao.ts`: agendamento por intervalo ou horários, recuperação única ao subir, bloqueio compartilhado com cargas de arquivo, cursor em `importacao.pull_estado`, disjuntor e aviso de atraso; gravação via `apps/api/src/importacao/importador.ts` — *Executado: um pull = um pacote = uma carga via `processarCarga` (não há `importador.ts`; a carga única fica em `carga-nucleo.ts`). Carga também é gravada quando só há ocorrências (`gravarComOcorrencias`). `pull_estado` ganhou `ultima_tentativa_em`, `ultimo_resultado` e `ultima_carga_id`.*
- [X] T057 [P] [US6] Remover `apps/api/src/sincronizacao/persistencia-sincronizacao.ts` (substituída pela importação única) e ajustar `apps/api/src/sincronizacao/cliente-api.ts` ao endpoint `/v1/pessoas` — *Executado: `persistencia-sincronizacao.ts` removido; cliente usa `{url}/v1/pessoas` e pagina por `alterado_desde`.*
- [X] T058 [US6] Ajustar `apps/api/src/sincronizacao/sincronizacao.controller.ts` (situação, pull manual incremental/completo) e `apps/web/src/transferencia/sincronizacao.tsx` (cartão com último pull, próximo previsto, resultado, falhas, aviso de atraso e botão de pull) — *Executado: `POST admin/sincronizacoes` (pull manual) e `GET sincronizacao/situacao`; a listagem de lotes saiu (o resultado está em Importação › Cargas). Tela com agenda, próximo previsto, último resultado, falhas e botões de pull.*
- [X] T059 [P] [US6] Atualizar `apps/api/src/configuracao.ts` e a validação do bloco `sincronizacao` na configuração externa — *Executado: a validação do bloco segue o schema novo; credencial continua exigindo caminho absoluto fora do repositório.*

**Checkpoint**: importação única com os dois canais.

---

## Phase 8: User Story 2 — Trocar o banco da Produção preservando os usuários (P1)

**Goal**: comando guiado `recriar-banco` com backup verificado, preservação de usuários e reversão, ensaiado antes da Produção.

**Independent Test**: ensaio completo em ambiente descartável com banco antigo sintético e 3 usuários; reversão forçada após o passo 5.

### Tests for User Story 2

- [X] T060 [P] [US2] Criar `tests/troca-producao.test.ts`: monta um cluster descartável com o **esquema antigo** (de `git show 7b55c93c:apps/api/src/esquema/esquema.sql`) e 3 usuários sintéticos, roda o roteiro completo e verifica backup restaurável, banco novo vazio, login dos 3 usuários com as senhas originais e tempo ≤ 30 min; repete forçando falha após o passo 5 e verifica a reversão — SC-003, SC-004, SC-005 *Feito: cenário completo e reversões forçadas depois dos passos 5 e 7; esquema antigo em `tests/apoio/esquema-antigo-7b55c93c.sql` (o CI clona só o último commit). Pulado onde não há PostgreSQL 16 completo (`SISDOC_PG_BIN`).*

### Implementation for User Story 2

- [X] T061 [US2] Criar `apps/api/src/setup/recriar-banco.cli.ts` implementando `contracts/troca-producao.md` (pré-condições, passos 1–9 com confirmação digitada nos destrutivos, log sem dado pessoal) e o script `recriar-banco` em `package.json` *Feito: núcleo em `apps/api/src/setup/recriar-banco.ts`. O passo 5 esvazia os esquemas do proprietário em vez de recriar o banco, porque o papel proprietário da Produção não tem CREATEDB (ver contrato).*
- [X] T062 [US2] Implementar em `apps/api/src/setup/recriar-banco.cli.ts` a reversão automática/guiada (restaurar dump, configuração arquivada e Caddyfile) e a cópia cifrada do backup (DPAPI no Windows; permissões restritas no Linux) *Feito: reversão guiada (`REVERTER`) com restauração conferida por contagem de linhas; cópia DPAPI CurrentUser (`sisdoc.dump.dpapi`) no Windows, chmod 600 no Linux.*
- [X] T063 [US2] Escrever o roteiro operacional da troca em `docs/OPERACAO.md` (antes, durante, verificação, reversão, comunicação aos operadores sobre a remoção da edição manual) *Feito: seção "Troca do banco da Produção" em `docs/OPERACAO.md`.*
- [X] T064 [US2] Executar o ensaio completo (T060) em ambiente descartável e anexar o resultado (tempos, hashes, sem dado pessoal) em `specs/000-baseline/ensaio-troca.md` *Feito: 3 cenários com 205 MB sintéticos, roteiro em 47 s; ver `ensaio-troca.md`.*
- [X] T065 [US2] **Na Produção, somente com autorização explícita do responsável e modelos v3 aprovados formalmente** (`npm run aprovar-modelo` por tipo): executar `npm run recriar-banco` seguindo `docs/OPERACAO.md` e registrar o resultado em `specs/000-baseline/ensaio-troca.md`. *Aprovação dos modelos v3 dada pelo responsável em 25/11/2026 ([decisão](../../docs/decisoes/emissao-pdf-e-modelos.md#aprovacao-formal)); o registro por `npm run aprovar-modelo` é feito no banco novo, logo após a troca.* *Executada em 26/11/2026 (indisponibilidade de 95 s); registro em [ensaio-troca.md](ensaio-troca.md#produção-t065).*

**Checkpoint**: Produção no modelo novo, com os 3 usuários.

---

## Phase 9: Polish & Cross-Cutting Concerns

- [X] T066 [P] Atualizar `docs/INSTALACAO.md` (setup com usuários, exportar-usuarios, recriar-banco), `docs/DADOS_E_IMPORTACAO.md` (importação única, layout, pull), `docs/ARQUITETURA.md` (esquemas novos, módulos removidos) e `docs/ia/CONTEXTO.md` *Feito em 26/11/2026; revisado contra o código. `docs/decisoes/dados-importacao-e-sincronizacao.md` ganhou nota de situação.*
- [X] T067 [P] Atualizar `docs/ROADMAP.md` (frente H concluída por esta spec; pendências restantes) e `CHANGELOG.md` *Feito em 26/11/2026.*
- [X] T068 [P] Atualizar `.specify/memory/constitution.md` removendo `TODO(SPECS_REFERENCIADAS)` para `000-baseline` (PATCH, com Sync Impact Report) *Feito em 26/11/2026 (PATCH); o TODO segue só para a spec 001.*
- [X] T069 Remover código morto restante (contratos, componentes e helpers sem uso após as fases 4–7) e rodar `npm run typecheck` e `npm test` em Windows e Linux (CI) *Feito em 26/11/2026: suíte local 38 arquivos/330 testes e CI verde em Windows e Linux.*
- [X] T070 Executar todos os roteiros de `specs/000-baseline/quickstart.md` e registrar o resultado *Roteiros 1–8 executados em 26/11/2026; resultado em `quickstart.md`. T065 pendente.*

### Tarefas exigidas pela constituição

- [X] T071 Conferir que `specs/000-baseline/data-model.md` reflete exatamente o `esquema.sql` final (o teste T011 deve falhar se divergirem) *Conferido em 26/11/2026; regras e gatilhos acrescentados ao data-model; o teste falha com divergência de tipo, obrigatoriedade ou coluna.*
- [ ] T072 Testar cada regra de validação da carga contra uma amostra real anonimizada da nova exportação da origem antes de ativar a carga na Produção (gate da constituição; depende de a área fornecer a amostra por canal protegido)
- [X] T073 Verificar que divergências e registros removidos na origem viram `carga_ocorrencia` com posição, sem correção do dado (princípio II) *Confirmado em 26/11/2026, com ressalvas e lacunas de teste em [revisao-fase9.md](revisao-fase9.md#t073-ocorrências-de-carga-princípio-ii).*
- [ ] T074 Conferir DOF e cada DTC v3, campo a campo, contra pelo menos um dossiê real, antes da aprovação formal dos modelos (gate da constituição)
- [X] T075 Verificar (sem nova implementação; ver T051) em `tests/emissao.test.ts` que o registro da emissão tem quem, quando, matrícula e número do vínculo (princípio VII) *Verificado em 26/11/2026: colunas `emitido_por`/`emitido_em` e matrícula + número do vínculo no snapshot cifrado.*
- [X] T076 Revisar a exposição de dados pessoais (LGPD): campos 🔒 só nas telas e documentos que precisam deles; relatórios de carga e logs sem dado pessoal *Revisado em 26/11/2026; achados e decisões pendentes em [revisao-fase9.md](revisao-fase9.md#t076-exposição-de-dados-pessoais-lgpd).*

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (1)** → **Foundational (2)** → bloqueia todas as histórias.
- **US1 (3)** depois da Fase 2.
- **US4 (4)** depois de US1 (precisa do banco instalável).
- **US3 (5)** depois de US4 (busca sobre dados carregados).
- **US5 (6)** depois de US3.
- **US6 (7)** depois de US4 (usa o importador único); pode rodar em paralelo com US3/US5.
- **US2 (8)** depois de todas as anteriores; T065 só com autorização e modelos v3 aprovados.
- **Polish (9)** ao final; T072 e T074 dependem de material real fornecido pela área.

### User Story Dependencies

```text
Fase 2 ─► US1 ─► US4 ─┬─► US3 ─► US5 ─┐
                      └─► US6 ────────┴─► US2 (ensaio) ─► US2 (Produção)
```

### Within Each User Story

- Testes da história primeiro (devem falhar), depois a implementação.
- Contratos → serviços da API → rotas → telas.
- Fim da fase: `npm run typecheck` e `npm test` verdes.

### Parallel Opportunities

- T002 e T003; T007, T008, T009 e T010.
- Em cada história, as tarefas de teste marcadas [P].
- Remoções [P] (T029, T035, T038, T041, T057) em paralelo com a implementação da mesma fase.
- US6 (Fase 7) em paralelo com US3 e US5, por outro desenvolvedor.

---

## Parallel Example: User Story 4

```text
Em paralelo:
  T020 Reescrever tests/importacao.test.ts
  T021 Reescrever tests/importacao-falhas.test.ts
  T022 Teste de fidelidade dos valores em tests/importacao.test.ts (depois de T020)
  T029 Remover módulos do Legado e formatos antigos
  T030 Regenerar modelos sintéticos de importação
Depois, em sequência: T023 → T024 → T025 → T026 → T028 → T031
```

---

## Implementation Strategy

### MVP First (User Story 1)

1. Fases 1 e 2.
2. Fase 3 (US1): banco novo pelo instalador.
3. **Parar e validar**: `tests/esquema-baseline.test.ts` e `tests/fundacao.test.ts` verdes.

### Incremental Delivery

1. US1 → US4 → US3: banco novo, carga e busca (já demonstrável com dados sintéticos).
2. US5: emissão sobre o modelo novo (aprovação formal dos modelos v3 em paralelo).
3. US6: pull da API.
4. US2: ensaio da troca e, com autorização, a troca na Produção.

A Produção atual não muda em nenhuma fase até T065.

---

## Notes

- [P] = arquivos diferentes, sem dependência pendente.
- Commit por tarefa ou grupo lógico, sempre no branch `000-baseline`.
- Nenhuma tarefa toca o checkout `C:\SisDoc` ou o banco da Produção, exceto T065.
- T072 e T074 dependem de material real anonimizado da área; sem ele, a carga e os
  modelos v3 não vão para a Produção.
