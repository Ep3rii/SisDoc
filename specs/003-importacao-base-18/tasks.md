---
description: 'Lista de tarefas da 003-importacao-base-18'
---

# Tasks: Importação única da base de 18 tabelas do SIARH

**Input**: documentos de `specs/003-importacao-base-18/`: [plan.md](plan.md) (fatias 1 a 10 e decisões D1 a D11, aceitas em 11/12/2026), [spec.md](spec.md) (US1 a US8, FR-001 a FR-068, SC-001 a SC-012), [research.md](research.md) (R1 a R25), [data-model.md](data-model.md), [contracts/](contracts/), [quickstart.md](quickstart.md) e [medicao-regras-cr.md](medicao-regras-cr.md). Constituição: `.specify/memory/constitution.md` v2.1.0.

**Tests**: obrigatórios, em TDD (Q7). Em cada fatia, as tarefas de teste vêm **antes** da implementação, citam o arquivo real (existente ou _(NOVO)_) e dizem o que o teste afirma. Para cada regra do catálogo há **um caso que dispara e um que não dispara**. Quem executa roda o teste, confirma que ele falha pelo motivo esperado e só então implementa. O CI usa **só amostras sintéticas geradas pelo próprio teste** (`tests/apoio/base18-sintetica.ts`); a base fictícia e a amostra real ficam fora do repositório e só entram na fatia 10, apontadas por variável de ambiente.

**Organization**: uma fase por **fatia de entrega** do [plan.md](plan.md), na ordem do plano. As fatias atravessam histórias; por isso o título de cada fase traz a história principal, as outras histórias e os FRs cobertos, e cada tarefa leva o rótulo `[USn]` da história que ela serve. Setup e Polish não levam rótulo.

| Fase | Fatia                                                     | História principal | Outras histórias          | `recriar-banco` na Produção                    |
| ---- | --------------------------------------------------------- | ------------------ | ------------------------- | ---------------------------------------------- |
| 1    | — (setup)                                                 | —                  | —                         | —                                              |
| 2    | 1 — esquema fechado, de-para e catálogo v1                | US6 (estrutura)    | —                         | **Sim** (única troca; D1)                      |
| 3    | 2 — recebimento, leitor em fluxo, processo filho          | US1                | —                         | Não                                            |
| 4    | 3 — formato, chaves, integridade, cascata, área (X3–X6)   | US2                | US1, US7                  | Não                                            |
| 5    | 4 — coerência e recálculo                                 | US2                | US7 (X1, X2)              | Não                                            |
| 6    | 5 — comparação, gravação em lotes, cancelamento, retomada | US3                | US4, US6                  | Não                                            |
| 7    | 6 — desfazer em escala                                    | US5                | US4                       | Não                                            |
| 8    | 7 — relatório por causa raiz                              | US2                | US7                       | Não                                            |
| 9    | 8 — área Dados na web; correspondências e marcações       | US7                | US1, US2, US3, US8 (tela) | Não                                            |
| 10   | 9 — canal API e retirada do pacote de 6 tabelas           | US8                | —                         | Não                                            |
| 11   | 10 — aceite com a base fictícia, metas e ativação         | todas              | —                         | Não (liberação e carga real pedem confirmação) |
| 12   | — (polish)                                                | —                  | —                         | —                                              |

**Regras para todas as tarefas**:

- Trabalhar no worktree da spec (`C:\SisDocSpec`), no branch `003-importacao-base-18` ou num branch por fatia criado a partir dele. **Nunca** tocar o checkout, o banco, a configuração ou os serviços da Produção, exceto nas tarefas marcadas como "Produção", e só com a confirmação explícita do responsável na hora.
- As fatias desta spec **não** estão na autorização R2–R10 do `CLAUDE.md` (são a dependência da fatia 13 da spec 002): merge, atualização da Produção, `recriar-banco`, ligar `importacao.base18Liberada` e qualquer escrita no banco da Produção pedem confirmação explícita do responsável.
- Só a fatia 1 muda o esquema (R15). Se uma fatia posterior descobrir que precisa de índice, tabela ou partição nova, parar e pedir decisão: é mudança de esquema e exige nova troca.
- Nenhum teste usa banco, configuração ou dados reais. Só dados fictícios gerados pelo teste e clusters descartáveis do embedded-postgres.
- Nenhum CPF, nome, endereço, valor financeiro ou linha da base fictícia ou da amostra real em teste versionado, log, auditoria, URL, mensagem de commit, PR, issue ou release. Relatórios de aceite e de medição só com números.
- Q1 a Q13 em todo arquivo novo ou alterado (até 300 linhas por arquivo, uma regra por arquivo ou grupo, injeção de pool, relógio, logger e protetor, logs pelo `RegistroEventos` só com identificadores), sem entrada nova em `eslint-suppressions.json`.
- O PDF e o snapshot da emissão não mudam: `tests/modelos-oficiais.test.ts` e `tests/nome-pdf.test.ts` ficam verdes em todo PR.
- Execução dos testes: `node scripts/executar-testes.cjs --exclude "tests/visual/**" <arquivos>` depois de `npm run build`, **um processo por vez**; auditoria visual por `npm run test:visual`.
- Medições de desempenho só na **máquina separada com a mesma configuração da Produção**, providenciada pelo responsável (D2), com `importacao.ambiente = "teste"`. Nunca no servidor da Produção.
- Falhou build, teste ou CI: procurar a causa, corrigir e repetir, sem enfraquecer, pular ou apagar teste e sem mudar a linha de base visual de tela existente. Parar e relatar só quando a única correção possível sair dessas condições.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: pode rodar em paralelo (arquivo diferente, sem dependência de tarefa incompleta)
- **[Story]**: história da spec (US1…US8); ausente em Setup e Polish

---

## Phase 1: Setup

**Purpose**: linha de base verde, fonte detalhada na versão da spec e dependências externas das medições e da ativação mapeadas.

- [X] T001 Confirmar o worktree `C:\SisDocSpec` no branch `003-importacao-base-18` atualizado com `main`; rodar `npm ci`, `npm run build`, a suíte completa com `node scripts/executar-testes.cjs --exclude "tests/visual/**"` (um processo por vez) e `npm run test:visual`; anotar a linha de base (arquivos e testes verdes, cenários visuais aprovados) para o PR da fatia 1. Nenhuma alteração de código
- [X] T002 [P] Comparar `docs/DADOS_E_IMPORTACAO.md` (seção "Importação única da base de 18 tabelas") e as seções 5 e 6 de `docs/DADOS_SISDOC.md` com o commit `bf73d76e` citado pela spec (`git diff bf73d76e -- docs/DADOS_E_IMPORTACAO.md docs/DADOS_SISDOC.md`) e listar as diferenças no PR da fatia 1. Diferença além das decisões de [medicao-regras-cr.md](medicao-regras-cr.md), já incorporadas à spec, exige revisão da spec antes de seguir
- [ ] T003 [P] Pedir ao responsável a previsão de duas dependências externas e anotá-la no PR da fatia 1: a máquina separada com a mesma configuração da Produção (D2; usada a partir da fatia 2) e a amostra real da área para o teste de cada regra (FR-068; usada na fatia 10). Nada dessas fontes entra no repositório

**Checkpoint**: linha de base registrada; fonte conferida.

---

## Phase 2: Fatia 1 — Esquema fechado, de-para e catálogo v1 (US6 estrutura) — exige `recriar-banco` na Produção (D1)

**Cobre**: FR-008, FR-009, FR-010, FR-013 (estrutura), FR-015, FR-016, FR-017, FR-018, FR-019 (estrutura), FR-020, FR-032 (versão), FR-066; "Dados e conformidade" da spec; data-model §1 a §9; contracts/depara-e-catalogo.md.

**Goal**: todo o esquema novo, de uma vez e aditivo, no `esquema.sql`; dicionário contratual atualizado; planilhas, de-para e catálogo versão 1 em `packages/contratos`; busca e ficha mostrando a matrícula do SIARH como "matrícula 2".

**Teste independente**: o banco descartável nasce do `esquema.sql` com as tabelas e colunas de [data-model.md](data-model.md) e bate com `specs/000-baseline/data-model.md`; cada um dos 214 campos tem exatamente um destino; os SHA-256 do de-para e do catálogo batem com a versão; os PDFs oficiais saem idênticos; a importação de 6 tabelas e o pull atuais continuam verdes.

### Testes da fatia 1 (escrever primeiro; devem falhar)

- [X] T004 [US6] Criar `tests/esquema-nucleo-ampliado.test.ts` _(NOVO)_, num cluster descartável criado pelo `esquema.sql`, provando: (a) as colunas novas de `nucleo.pessoa`, `nucleo.vinculo`, `nucleo.historico_funcional`, `nucleo.historico_financeiro`, `nucleo.matricula` e `nucleo.dependente` existem com o tipo, o tamanho (`CHECK char_length`) e a anulabilidade de data-model §2; (b) `vinculo.situacao` aceita 30 caracteres e recusa 31, `nivel` e `referencia` aceitam 20 e recusam 21 (G13; FR-016); (c) `vinculo.matricula_siarh` e `vinculo.id_funcionario` únicos (o segundo igual falha, um diferente passa) e `pessoa.cod_pessoa` único só quando preenchido (dois nulos passam); (d) `id` de `historico_funcional` e `historico_financeiro` gerado quando não informado e aceito quando informado (`GENERATED BY DEFAULT AS IDENTITY`), com `chave_carga` única; (e) `historico_funcional_evento_check` aceita `evento_*` em linha com `chave_carga LIKE 'historico_vinculo:%'` de qualquer `tipo` e continua recusando em linha sem essa chave com `tipo` diferente de `EVENTO` (FR-008, FR-015); (f) `historico_financeiro.valor` vazio aceito só no `COMISSAO` com chave `historico_vinculo:comissao:%` e recusado em `SALARIO` (D3); (g) as 13 tabelas novas de data-model §3 com chaves e FK para `(matricula, numero_vinculo)` (princípio IV), `evento_marcacao` com uma única marcação vigente por evento (a segunda vigente falha), e `ato_funcional.id_documento` e `documento_referencia.conferido_por` sem FK (K16, K22); (h) `documento_referencia` sem coluna de imagem nem de `texto_ocr` (FR-018); (i) `COMMENT ON COLUMN` "Valor calculado recebido da origem; conferido pela regra Rn" em cada coluna recebida de data-model §3.3 (princípio III); (j) campos sensíveis novos em `*_cifrado bytea` (FR-066)
- [X] T005 [P] [US6] Criar `tests/esquema-importacao-base.test.ts` _(NOVO)_ provando: (a) as colunas novas de `importacao.carga` (data-model §4.1) e as situações novas; o índice único parcial recusa uma segunda carga em `conferindo`, `gravando` ou `desfazendo` e aceita uma segunda em `conferida` (R14; FR-046); (b) as 7 tabelas novas de §4.2 e as colunas novas de `carga_ocorrencia` (§4.3); (c) `versao_artefato`, `correspondencia_versao`, `correspondencia_item`, `carga_cascata` e `carga_arquivo` de carga gravada recusam `UPDATE` e `DELETE` (`bloquear_mutacao`), e `carga_arquivo` de carga `conferindo` aceita; (d) `carga_ocorrencia` só deixa apagar as ocorrências de carga `descartada` há mais de 30 dias e recusa nas demais (R24); (e) o esquema `preparo` tem as 18 tabelas `UNLOGGED` (`relpersistence = 'u'`) com as colunas comuns de §5; o papel do aplicativo tem `SELECT, INSERT, UPDATE, DELETE, TRUNCATE` no `preparo` e não tem `CREATE`; `preparo.atualizar_estatisticas()` é `SECURITY DEFINER` e executável pelo papel; (f) o gatilho `revisar_vinculo_do_historico` passou a ser por comando: um único comando que grava históricos de dois vínculos sobe a revisão de cada um deles e não mexe num terceiro vínculo (R11)
- [X] T006 [P] [US6] Criar `tests/importacao-base-depara.test.ts` _(NOVO)_ provando: (a) `planilhas.ts` tem as 18 planilhas com os nomes de arquivo de [contracts/pacote-zip.md](contracts/pacote-zip.md) §1, os 4 grupos da tela (FR-056), os campos na ordem do dicionário de `docs/DADOS_SISDOC.md` §5 (lido pelo teste) e `CAMPOS_SENSIVEIS` igual à lista de FR-065; (b) cada um dos 214 campos tem exatamente um destino, `so_cruzamento` ou `por_correspondencia` (um campo sem destino ou com dois, montado no próprio teste, faz falhar); (c) cada `tabela.coluna` de destino existe no `esquema.sql` do cluster descartável com tamanho maior ou igual ao do dicionário (G13); (d) `texto_ocr`, as 4 marcações do `evento` e os campos "só cruzamento" de data-model §8 estão marcados assim; (e) as contagens da versão 1 (gravados, só cruzamento, por correspondência) batem com um valor fixado no teste (FR-008)
- [X] T007 [P] [US6] Criar `tests/importacao-base-versoes.test.ts` _(NOVO)_: o SHA-256 do conteúdo serializado de `depara.ts` e de `catalogo-regras.ts` é o fixado para `VERSAO_DEPARA = 1` e `VERSAO_CATALOGO = 1`; uma cópia alterada no próprio teste, com a mesma versão, faz a verificação falhar (FR-008, FR-032; contracts/depara-e-catalogo.md §2)
- [X] T008 [P] [US6] Criar `tests/importacao-base-catalogo.test.ts` _(NOVO; parte estrutural)_: cada regra tem código único, etapa (`pacote`, `a` a `f`), planilhas, campo, condição, efeito (normaliza, rejeita, aviso, divergente, recusa) igual ao da fonte detalhada, "O que fazer" e situação; R6 e R7 estão `proposta` (P7); N37 está `condicionada` (FR-031); não há regra do art. 39 (P12) nem da DIV-17 (P7). A cobertura "dispara / não dispara" entra nas fatias 3 e 4
- [X] T009 [P] [US6] Em `tests/esquema-baseline.test.ts` e `tests/apoio/dicionario-dados.ts`, estender a comparação dicionário × esquema às colunas e tabelas novas de `nucleo`, `importacao` e `preparo`: coluna no esquema sem linha em `specs/000-baseline/data-model.md`, ou o contrário, faz falhar (restrição de modelagem)
- [X] T010 [P] [US6] Criar `tests/servidores-matricula-siarh.test.ts` _(NOVO)_: a busca por uma matrícula do SIARH sintética de 7 dígitos encontra o vínculo dela e não o outro vínculo da mesma pessoa; a ficha mostra a matrícula do SIARH do vínculo como "matrícula 2"; vínculo sem `matricula_siarh` continua mostrando `nucleo.matricula.matricula_2`, como hoje; termo que não é matrícula de ninguém não traz resultado (FR-010)
- [X] T011 [P] [US6] Em `tests/troca-producao.test.ts` (ensaio do `recriar-banco` em ambiente descartável), provar que o banco recriado pelo esquema novo tem o esquema `preparo` vazio, as tabelas novas e os usuários preservados; e que o `recriar-banco` para na verificação, sem mudar nada, quando há carga em `conferindo`, `gravando` ou `desfazendo` ou linha no `preparo`, e segue quando não há (plan.md "Riscos": `pg_dump` com dados do preparo)
- [X] T012 [P] [US6] Em `tests/importacao.test.ts`, acrescentar a afirmação de que a carga do pacote de 6 tabelas grava `importacao.carga.formato = 'pacote6'` e continua informando o `id` dos históricos (data-model §6). Sem mudar nenhum outro teste: `tests/importacao-falhas.test.ts`, `tests/importacao-motor.test.ts`, `tests/sincronizacao.test.ts`, `tests/preconferencia-dof.test.ts`, `tests/modelos-oficiais.test.ts` e as suítes de DOF, DTC e ficha precisam continuar verdes com o esquema novo

### Implementação da fatia 1

- [X] T013 [US6] Criar `packages/contratos/src/importacao-base/planilhas.ts` _(NOVO)_: as 18 planilhas (nome do arquivo, grupo da tela, campos na ordem do dicionário, tipo, obrigatoriedade, tamanho, se é sensível) e a constante `CAMPOS_SENSIVEIS` (FR-065; R8); exportar em `packages/contratos/src/index.ts`; faz passar a parte (a) de T006
- [X] T014 [P] [US6] Criar `packages/contratos/src/importacao-base/depara.ts` _(NOVO)_ com `VERSAO_DEPARA = 1` e o destino de cada campo, por planilha (data-model §8): destino `tabela.coluna`, `so_cruzamento` ou `por_correspondencia` (tipo da correspondência); secretaria e local em colunas próprias e órgão sem destino (D4); faz passar T006 com T016 e T017
- [X] T015 [P] [US6] Criar `packages/contratos/src/importacao-base/catalogo-regras.ts` _(NOVO)_ com `VERSAO_CATALOGO = 1` e as regras P1–P5, G1–G13 (com G5a e G11a), K1–K25 (com K8a), N1–N38, C1–C18 (com C6a), R1–R7 e X1–X6 da fonte detalhada: código, etapa, planilhas, campo, condição, efeito, "O que fazer" e situação (`ativa`, `proposta` para R6 e R7, `condicionada` para N37); e o quadro "tipo de erro injetado → regra" da fonte detalhada; faz passar T008 e, com o SHA-256 fixado, T007
- [X] T016 [US6] Em `apps/api/src/esquema/esquema.sql`, aplicar as colunas novas e as mudanças do núcleo atual (data-model §2): `pessoa`, `vinculo` (com `matricula_siarh` e `id_funcionario` únicos e os tamanhos novos), `historico_funcional` e `historico_financeiro` (identidade por padrão, `chave_carga` única, colunas novas, restrição `evento_*` afrouxada só para `historico_vinculo:%`, `valor` vazio só no `COMISSAO` derivado), `matricula` e `dependente` (`carga_inclusao_id`); FK de `carga_id` e `carga_inclusao_id` para `importacao.carga`
- [X] T017 [US6] Em `apps/api/src/esquema/esquema.sql`, criar as 13 tabelas novas do núcleo (data-model §3: `evento`, `evento_marcacao`, `lancamento_financeiro`, `ato_funcional`, `documento_referencia`, `fator_avaliacao`, `estagio_probatorio`, `avaliacao`, `avaliacao_fator`, `progressao`, `promocao`, `capacitacao_titulacao`, `comissao_desenvolvimento`), com índices da chave e de `carga_inclusao_id`, `COMMENT ON COLUMN` nas colunas recebidas, permissões do papel do aplicativo e sem o bloqueio da conferência da DOF (R11; P10); faz passar T004
- [X] T018 [US6] Em `apps/api/src/esquema/esquema.sql`, ampliar o esquema `importacao` (data-model §4): colunas novas de `carga`, índice único parcial das situações ativas, tabelas `carga_arquivo`, `carga_progresso`, `carga_contagem`, `carga_cascata`, `versao_artefato`, `correspondencia_versao` e `correspondencia_item`, colunas novas de `carga_ocorrencia`, `motivo` opcional no formato `base18`, `carga_alteracao.tabela` aceitando as tabelas novas, gatilhos de imutabilidade com a exceção da R24
- [X] T019 [US6] Em `apps/api/src/esquema/esquema.sql`, criar o esquema `preparo` (data-model §5: 18 tabelas `UNLOGGED`, colunas comuns, uma coluna tipada por campo, sensíveis em `*_cifrado`, CPF também em `cpf_hash`), a função `preparo.atualizar_estatisticas()` `SECURITY DEFINER`, a extensão de `nucleo.atualizar_estatisticas()` às tabelas novas e as permissões do papel do aplicativo; com T018 faz passar T005 (a) a (e)
- [X] T020 [US6] Em `apps/api/src/esquema/esquema.sql`, trocar `revisar_vinculo_do_historico` por gatilho por comando, com tabela de transição, que atualiza cada vínculo afetado uma vez por comando (R11); faz passar T005 (f) sem mudar os testes de revisão de DOF existentes
- [X] T021 [US6] Atualizar `specs/000-baseline/data-model.md` no mesmo PR (data-model §9): colunas novas de §2 e §3, tamanhos de `situacao`, `nivel` e `referencia`, matrícula do SIARH por vínculo, marca de valor calculado recebido, obrigatoriedade de `historico_financeiro.valor` (D3), regra de `evento_*` e as tabelas de `importacao` e `preparo`; faz passar T009
- [X] T022 [P] [US6] Manter a importação de 6 tabelas e o pull atuais funcionando sobre o esquema novo: em `apps/api/src/importacao/carga/gravacao-carga.ts` (ou pelo padrão da coluna no esquema), gravar `formato = 'pacote6'`; nenhuma outra mudança de comportamento; faz passar T012
- [X] T023 [P] [US6] Em `apps/api/src/servidores/busca-servidores.ts` e `apps/api/src/servidores/detalhe-servidor.ts`, buscar também por `vinculo.matricula_siarh` e devolvê-la como a matrícula 2 do vínculo quando preenchida (senão `nucleo.matricula.matricula_2`, como hoje), sem mudar o contrato da tela nem a aparência (FR-010); faz passar T010
- [X] T024 [US6] Em `apps/api/src/setup/recriar-banco.ts`, acrescentar ao passo de verificação das pré-condições a recusa, sem mudar nada, quando há carga ativa ou linha no `preparo`, com a mensagem do motivo (Q11); faz passar T011
- [X] T025 [P] [US6] Atualizar `docs/DADOS_SISDOC.md` (§1.1: contagens da versão 1 do de-para; matrícula do SIARH por vínculo) e acrescentar em `docs/OPERACAO.md`, seção "Troca do banco da Produção", a subseção "Troca da fatia 1 da spec 003", no padrão da troca da fatia 3 da spec 002: o que muda, pré-condição (Produção sem servidores nem documentos; se houver, parar e pedir nova decisão), o que se perde, refazer as quatro aprovações de modelo e conferir com `npm run verificar-instalacao`. Sem endereço nem caminho do servidor

### Fim da fatia 1

- [X] T026 [US6] Verificação da fatia 1: `npm run build`; suíte completa com `node scripts/executar-testes.cjs --exclude "tests/visual/**"`, um processo por vez; `npm run lint`, `npm run formatar:conferir` e `npm run typecheck`; nenhuma entrada nova em `eslint-suppressions.json`; `tests/modelos-oficiais.test.ts` verde (PDF idêntico); auditoria visual com `npm run test:visual` **sem mudar a linha de base** (a busca e a ficha não podem mudar de aparência)
- [ ] T027 [US6] Abrir o PR da fatia 1, com os testes escritos antes do código, a linha de base de T001, as diferenças da fonte de T002, as contagens da versão 1 do de-para e o resultado do ensaio da troca; `CHANGELOG.md` atualizado; nenhum dado pessoal, segredo ou detalhe da Produção; CI verde em Linux e Windows
- [ ] T028 [US6] **Pausa**: pedir e aguardar a confirmação explícita do responsável antes do merge (a fatia 13 da spec 002 está fora da autorização automática). Só com ela: merge do PR na `main`. A Produção **não** recebe a fatia pela atualização normal: ela entra só por T029
- [ ] T029 [US6] **Produção — troca do esquema por `npm run recriar-banco` (D1)**, só com a **confirmação explícita do responsável na hora** (separada da confirmação do merge), seguindo `docs/OPERACAO.md` ("Troca do banco da Produção" e a subseção de T025): (1) conferir a pré-condição (sem servidores nem documentos; nenhuma carga ativa); se não valer, parar e pedir nova decisão; (2) anotar o commit de retorno; (3) **backup**: o comando faz o `pg_dump -Fc`, restaura-o num PostgreSQL temporário, compara as contagens e exporta os usuários; guardar a pasta do backup e as chaves de cifra e HMAC fora do repositório, até o responsável decidir o descarte; (4) rodar o `recriar-banco` e seguir as confirmações do terminal; (5) **conferir o health** (`/api/v1/health` = 200 pelo endereço oficial), uma rota privada sem sessão (401), os usuários preservados, o esquema igual ao `esquema.sql` e `npm run verificar-instalacao`; refazer as quatro aprovações de modelo (`npm run aprovar-modelo`); (6) **registrar** data, versão, commit e resultado das conferências nas notas da release da fatia 1, sem endereço, caminho do servidor ou dado pessoal; publicar a tag e a release. A importação continua desligada (sem o bloco `importacao` ou com `base18Liberada: false`)

**Checkpoint fatia 1**: esquema fechado na Produção; nenhuma fatia seguinte muda o esquema.

---

## Phase 3: Fatia 2 — Recebimento, leitor em fluxo e processo filho (US1)

**Cobre**: FR-001 a FR-007, FR-022 (ordem), FR-044 (cancelar a conferência), FR-046, FR-052 (fonte comum), FR-062 e FR-063 (rotas novas), FR-064 (resumo do pacote e versões), FR-067; US1 cenas 1, 2, 4 e 6; decisões D7, D8 e D11; contracts/pacote-zip.md, importacoes-api.md §1–§3, §5, §6, configuracao.md, cli-importacao-base.md.

**Goal**: `POST /admin/importacoes` com o corpo em fluxo para o disco; leitor de ZIP e CSV em fluxo; regras do pacote; preparo carregado com `unnest`; conferência no processo filho, com pulso, cancelamento, exclusividade e recuperação ao subir; bloco `importacao` e liberação (R22).

**Teste independente**: enviar um ZIP sintético das 18 planilhas por `POST /admin/importacoes` e ver 202, os arquivos reconhecidos com a planilha, o preparo carregado e o pacote apagado; enviar ZIPs inválidos e ver a recusa com a regra e o arquivo; o núcleo não muda.

### Testes da fatia 2 (escrever primeiro; devem falhar)

- [X] T030 [US1] Criar `tests/apoio/base18-sintetica.ts` _(NOVO)_: gerador determinístico (semente fixa) das 18 planilhas para algumas centenas de servidores fictícios, a partir de `planilhas.ts`, com CPFs de `tests/apoio/dados-sinteticos.ts`; monta o ZIP em fluxo numa pasta temporária (com ou sem manifesto, com pastas e `__MACOSX/`); oferece funções para injetar um caso de cada regra; nunca lê a base fictícia
- [X] T031 [P] [US1] Criar `tests/apoio/ambiente-importacao-base.ts` _(NOVO)_: sobe cluster descartável e serviço com o bloco `importacao` (diretório de pacotes temporário, `base18Liberada: true`, `ambiente: "teste"`), usuários admin, analista e coordenador fictícios, espera a carga chegar a uma situação (o pré-registro das correspondências de teste X3–X6 e das marcações de evento entra com as regras que as usam, na fatia 3)
- [X] T032 [P] [US1] Criar `tests/importacao-base-configuracao.test.ts` _(NOVO)_: o bloco `importacao` aceita os padrões de [contracts/configuracao.md](contracts/configuracao.md) §1 e recusa `diretorioPacotes` relativo, dentro do repositório ou dentro de `pdf.diretorio`, `memoriaProcessoMb` fora de 256–2048, `pausaEntreLotesMs` fora de 0–5000, `retencaoDescartadasDias` fora de 30–365 (o banco recusa apagar antes de 30 dias), `ambiente` fora de `producao`/`teste` e campo desconhecido; `base18Liberada` vale `false` por padrão; sem o bloco, o serviço sobe e a importação aparece como "não configurada"
- [X] T033 [P] [US1] Criar `tests/importacao-base-zip-fluxo.test.ts` _(NOVO)_. Disparam a recusa, com a regra e o arquivo e com o preparo vazio: bit de criptografia (senha), método diferente de 0 e 8, disco múltiplo, taxa declarada acima de 100:1 (D7), soma dos tamanhos declarados acima do limite (injetado pequeno no teste), bytes reais acima do declarado (bomba), CRC-32 errado e ZIP truncado. Não disparam: ZIP válido com entradas armazenadas e deflate, ZIP64 (tamanhos e deslocamentos pelo campo extra 0x0001), arquivos dentro de pasta, `.DS_Store` e `__MACOSX/` ignorados (FR-002, FR-004). O leitor usa leitura posicional e não carrega o ZIP inteiro: a memória fica abaixo de um teto fixado no teste
- [X] T034 [P] [US1] Criar `tests/importacao-base-csv-fluxo.test.ts` _(NOVO)_: caractere UTF-8 partido entre dois pedaços, BOM só no início, LF e CRLF, aspas RFC 4180 e cabeçalho em outra ordem são lidos certo, com o número da linha física (cabeçalho = 1) (FR-003, FR-038); dispara e não dispara: fora de UTF-8 (P4), arquivo vazio ou sem cabeçalho (P4), coluna do dicionário ausente (G1), coluna a mais (G2: aviso e coluna ignorada), linha com número de campos diferente do cabeçalho (G3: a linha é rejeitada e a seguinte continua), limite de linhas por arquivo (injetado; recusa assim que é excedido e o arquivo no limite passa; FR-007); propriedade com fast-check: para textos gerados e cortes aleatórios, o analisador incremental dá os mesmos registros de `apps/api/src/arquivos/csv.ts`; contrapressão: o leitor não pede o pedaço seguinte antes de o consumidor liberar o lote
- [X] T035 [P] [US1] Criar `tests/importacao-base-pacote.test.ts` _(NOVO)_, com um caso que dispara e um que não para cada regra: P1 (nome fora da lista, com o nome na recusa; US1 cena 2), P2 (falta planilha não financeira; nenhum ano do financeiro; falta ano do financeiro que já existe no banco, até a P16), P3 (mesma planilha ou mesmo ano em pastas diferentes), P5 (manifesto com linhas ou SHA-256 diferentes; manifesto igual aceita e a data de corte vem dele, ignorando a do envio; FR-006), data de corte (ausente sem manifesto, inválida ou posterior ao envio: recusa antes da leitura; válida passa; FR-005; US1 cena 6), formato antigo (núcleo com registro gravado pelo pacote de 6 tabelas recusa; sem eles passa; D11). Em toda recusa: `motivo_recusa` com a regra e o arquivo, sem dado pessoal; preparo vazio; nada gravado no núcleo (FR-004)
- [X] T036 [P] [US1] Criar `tests/importacao-base-recebimento.test.ts` _(NOVO)_: `POST /api/v1/admin/importacoes` com `application/octet-stream` responde 202 `{ id, situacao: 'conferindo' }` e a carga chega a `conferida` com `carga_arquivo` listando cada arquivo e a planilha reconhecida (US1 cena 1) e as linhas no preparo; o pacote é gravado com nome aleatório no diretório configurado e **apagado** ao fim da leitura, na recusa, no cancelamento e na falha (FR-067); ao subir, a API apaga arquivo que não pertença a conferência ativa; 413 acima do limite (injetado), 415 sem o tipo, 422 com a regra e o arquivo para recusa do diretório central, 403 `nao_liberada` com `base18Liberada: false` (D8); analista e coordenador recebem 403 (FR-062); a carga registra canal `arquivo`, modo `completa`, formato `base18`, responsável, data de corte, `manifesto`, SHA-256 do pacote e as versões do de-para, do catálogo e das correspondências, e `versao_artefato` é gravada só na primeira conferência de cada versão (FR-064, FR-032); auditoria `importacao_enviada` com tamanho e SHA-256, sem nome de arquivo do usuário (FR-063); `GET /admin/importacoes` e `GET /admin/importacoes/{id}` seguem os schemas de [contracts/importacoes-api.md](contracts/importacoes-api.md) §2–§3, com 404 para id inexistente e 400 para id que não é UUID
- [X] T037 [P] [US1] Criar `tests/importacao-base-concorrencia.test.ts` _(NOVO)_: segundo envio com carga `conferindo` → 409 com `{ id, situacao, fase }`, e sem carga ativa → 202 (FR-046); uma `conferida` vira `descartada` (`substituida`) com o envio novo e o preparo é esvaziado; `POST /cancelar` na conferência → `descartada` (`cancelada`), pacote apagado e preparo vazio, em até 1 minuto (FR-044); `POST /descartar` só em `conferida` (409 nas demais); ao subir a API, carga `conferindo` sem pulso vira `descartada` (`parada_do_servico`), e `gravando` ou `desfazendo` sem pulso há mais de 2 minutos vira `interrompida` (estado preparado direto no banco do teste; R1); processo filho encerrado à força no meio da leitura deixa a carga recuperável do mesmo modo; a conferência continua com a tela fechada: a situação lida de novo mostra o progresso atualizado (US1 cena 4, parte da API)
- [X] T038 [P] [US1] Criar `tests/importacao-base-preparo.test.ts` _(NOVO)_: o escritor grava lotes de 5.000 linhas com `unnest` tipado e só lê o lote seguinte depois do `INSERT` anterior (R4, R6); o preparo é esvaziado no início de cada conferência; `preparo.atualizar_estatisticas()` roda depois de cada planilha; nenhuma linha vai para o preparo antes de o pacote passar pelas regras do pacote (FR-022, ordem)
- [X] T039 [P] [US1] Criar `tests/importacao-base-memoria.test.ts` _(NOVO)_: conferência de um pacote sintético com 200 mil lançamentos gerados em fluxo; as amostras de `process.memoryUsage()` enviadas pelo processo filho ficam abaixo do teto fixado no teste e nenhum arquivo inteiro fica na memória (SC-004, parte de memória)
- [X] T040 [P] [US1] Criar `tests/importacao-base-cli.test.ts` _(NOVO)_: `npm run importacao-base -- --conferir` recusa `--pacote` dentro do repositório, exige `--usuario` de administrador ativo, sem `base18Liberada` só roda com `importacao.ambiente = "teste"`, mostra fase, progresso por planilha e contagens sem valor de campo e sai com 0, 2 ou 3 conforme [contracts/cli-importacao-base.md](contracts/cli-importacao-base.md) §3; `--situacao`, `--cancelar` e `--ajuda` respondem como o contrato
- [X] T041 [P] [US1] Criar `tests/importacao-base-volume.test.ts` _(NOVO; só com `SISDOC_TESTE_VOLUME=1`)_, com 1 milhão de lançamentos sintéticos gerados em fluxo direto para o ZIP: a conferência (leitura e preparo) termina com o processo filho abaixo de 768 MB de memória residente e o progresso atualizado a cada 30 s ou menos (a gravação entra na fatia 5); e o fluxo agendado `.github/workflows/volume.yml` _(NOVO)_, em Linux e Windows, que roda só esse teste

### Implementação da fatia 2

- [X] T042 [P] [US1] Acrescentar o bloco `importacao` em `packages/contratos/src/configuracao.ts` (Zod, padrões e faixas de contracts/configuracao.md §1) e, em `apps/api/src/configuracao.ts`, conferir `diretorioPacotes` absoluto, fora do repositório e fora de `pdf.diretorio`, como já se faz com `pdf.diretorio`; o instalador (`apps/api/src/setup/instalador.ts`) cria o diretório com permissão só do usuário do serviço; faz passar T032
- [X] T043 [P] [US1] Criar `packages/contratos/src/importacao-base/carga-base.ts` e `packages/contratos/src/importacao-base/manifesto.ts` _(NOVOS)_: schemas das rotas de [contracts/importacoes-api.md](contracts/importacoes-api.md) §1–§3, §5 e §6 e do `manifesto.csv` de [contracts/pacote-zip.md](contracts/pacote-zip.md) §4; exportar em `packages/contratos/src/index.ts`
- [X] T044 [US1] Criar `apps/api/src/importacao/base/recebimento/corpo-fluxo.ts` e `apps/api/src/importacao/base/recebimento/limpeza-pacotes.ts` _(NOVOS)_: corpo em fluxo para arquivo com nome UUID e permissão restrita, SHA-256 calculado no caminho, corte no primeiro byte acima do limite (D7), remoção ao fim da leitura e, ao subir, dos arquivos órfãos (R2; FR-067); o tempo máximo de requisição continua o padrão do Node (300 s) até a medição de T052 mostrar se o envio precisa de mais (o Node só permite ampliar para o servidor inteiro)
- [X] T045 [P] [US1] Criar `apps/api/src/importacao/base/leitura/zip-fluxo.ts` _(NOVO)_, só com `node:fs` e `node:zlib`: fim e diretório central por leitura posicional, ZIP64, recusa de disco múltiplo, senha, método e taxa, soma declarada contra o limite antes de ler, `createInflateRaw` com contagem dos bytes reais e CRC-32 por `zlib.crc32` (R3); faz passar T033
- [X] T046 [P] [US1] Criar `apps/api/src/importacao/base/leitura/csv-fluxo.ts` _(NOVO)_, derivado de `apps/api/src/arquivos/csv.ts`: `TextDecoder` com `fatal` e `stream`, BOM, `;`, LF/CRLF, aspas, linha física por registro, campos pelo nome do cabeçalho (G1, G2, G3), limite de linhas, SHA-256 e contagem no fluxo, contrapressão (R4); faz passar T034
- [X] T047 [US1] Criar `apps/api/src/importacao/base/leitura/manifesto.ts`, `apps/api/src/importacao/base/leitura/regras-pacote.ts` e `apps/api/src/importacao/base/leitura/fonte-pacote.ts` _(NOVOS)_: P1–P3 sobre o diretório central, P4, P5, G1, data de corte e formato antigo (D11), com `motivo_recusa` sem dado pessoal; `fonte-pacote.ts` é a interface comum de arquivos do ZIP e da API (FR-052), com a implementação do ZIP nesta fatia; faz passar T035
- [X] T048 [P] [US1] Criar `apps/api/src/importacao/base/preparo/escritor-preparo.ts`, `apps/api/src/importacao/base/preparo/limpeza-preparo.ts` e `apps/api/src/importacao/base/preparo/estatisticas-preparo.ts` e `apps/api/src/importacao/base/linha/tipos-campo.ts` _(NOVOS)_: lotes de 5.000 com `unnest` de vetores tipados, contrapressão, `TRUNCATE` nos momentos de FR-067, `ANALYZE` pela função `SECURITY DEFINER`; nesta fatia, só a conversão dos formatos canônicos do dicionário (as regras da etapa (a) entram na fatia 3); faz passar T038
- [X] T049 [US1] Criar em `apps/api/src/importacao/base/execucao/` _(NOVOS)_: `processo-importacao.ts` (entrada do filho, pool próprio de 2 conexões, recebe só o id da carga e a tarefa), `orquestrador-importacao.ts` (`child_process.fork` com `--max-old-space-size` = `memoriaProcessoMb`, `os.setPriority` abaixo do normal, fases), `pulso-carga.ts`, `cancelamento-carga.ts`, `exclusividade-carga.ts` (409 pelo índice único; R14) e `recuperacao-ao-subir.ts` (R1); pool, relógio, `RegistroEventos` e `ProtetorDados` por injeção (Q9); logs só com identificadores, fase e contagens (Q13); faz passar T037 e T039
- [X] T050 [US1] Criar `apps/api/src/importacao/base/importacoes.controller.ts` e `apps/api/src/importacao/base/importacoes.service.ts` _(NOVOS)_ com `POST /admin/importacoes`, `GET /admin/importacoes`, `GET /admin/importacoes/{id}`, `POST .../cancelar` e `POST .../descartar`: ação `administrar_importacao`, liberação (R22), exclusividade, registro das versões em `versao_artefato` e na carga, auditoria `importacao_enviada`, `importacao_cancelada` e `importacao_descartada`; registrar em `apps/api/src/importacao/importacao.module.ts`; faz passar T036
- [X] T051 [P] [US1] Criar `apps/api/src/importacao/base/importacao-base.cli.ts` _(NOVO)_ e o script `importacao-base` em `package.json`, com `--conferir`, `--situacao`, `--cancelar` e `--ajuda` pela mesma entrada do processo filho (`--gravar` e `--desfazer` entram nas fatias 5 e 6; `--metricas` na fatia 10); faz passar T040
- [ ] T052 [US1] Medir a vazão do preparo com a base limpa na **máquina separada** com a mesma configuração da Produção, providenciada pelo responsável (D2), com `importacao.ambiente = "teste"` e `npm run importacao-base -- --conferir`; registrar no PR só a duração por fase e as linhas por segundo. Se leitura, etapa (a) e preparo passarem de 40 min, trocar o escritor por `COPY` com `pg-copy-streams`, com a justificativa no PR (R6). Se a máquina ainda não existir, pausar e pedir ao responsável; nunca medir no servidor da Produção

### Fim da fatia 2

- [X] T053 [US1] Verificação da fatia 2: `npm run build`; suíte completa com `node scripts/executar-testes.cjs --exclude "tests/visual/**"`, um processo por vez; `npm run lint`, `npm run formatar:conferir` e `npm run typecheck`; nenhuma entrada nova em `eslint-suppressions.json`; `tests/modelos-oficiais.test.ts` verde; nenhuma dependência nova, salvo a troca justificada de T052
- [X] T054 [US1] Abrir o PR da fatia 2, com os testes escritos antes do código, a medição de T052 só com números e `CHANGELOG.md` atualizado; nenhum dado pessoal, segredo ou detalhe da Produção; CI verde em Linux e Windows
- [X] T055 [US1] **Pausa**: pedir e aguardar a confirmação explícita do responsável antes do merge. Só com ela: merge na `main`, atualização da Produção pelo procedimento normal (parar os serviços, `git merge --ff-only`, `npm ci`, `npm run build`, iniciar e conferir o health) com a importação desligada (código inerte sem `base18Liberada`), tag e release com notas sem dado pessoal nem detalhe da Produção

**Checkpoint fatia 2**: pacote recebido, conferido quanto ao formato do pacote e carregado no preparo; nada gravado no núcleo.

---

## Phase 4: Fatia 3 — Formato, chaves, integridade, cascata e correspondências (US2; também US1 e US7)

**Cobre**: FR-011, FR-014, FR-020, FR-022 a FR-028, FR-035 (cascata da divergente), FR-038 (gravação da ocorrência), FR-064 (contagens), FR-065 (no preparo e na ocorrência); US2 cenas 1, 2 e 4; US7 cena 3; research R7 a R9.

**Goal**: etapa (a) completa no fluxo (G4–G13, N1–N38 da etapa, normalizações, cifragem no preparo); etapas (b) e (c) em SQL (K1–K25, N15); cascata com a causa raiz original e `carga_cascata`; etapa (f) X3–X6 pela junção com as correspondências; ocorrências e contagens por planilha gravadas.

**Teste independente**: conferir um pacote sintético com um caso injetado de cada regra das etapas (a), (b), (c) e (f): cada regra marca o seu caso no campo certo, nenhuma marca o caso limpo vizinho, cada linha da cascata aponta a causa raiz original e nenhuma ocorrência traz valor sensível em claro.

### Testes da fatia 3 (escrever primeiro; devem falhar)

- [X] T056 [P] [US2] Criar `tests/importacao-base-regras-linha-*.test.ts` _(NOVOS; um arquivo por grupo de planilhas: cadastro e vínculo, históricos e dossiê, financeiro, avaliação e carreira; até 300 linhas cada)_: para cada regra da etapa (a) — G2 a G13 (com G5a até a P15) e N1 a N38, exceto N15, N20, N23 e N37 — um caso que dispara e um que não, com o efeito do catálogo e o campo certo; obrigatório vazio rejeita (G5; FR-026); opcional com valor ilegível rejeita e opcional vazio passa (FR-025); entre os obrigatórios condicionais, só N7, N10 e N31 rejeitam ([medicao-regras-cr.md](medicao-regras-cr.md), decisão 2); `nivel`, `referencia` e `situacao` longos entram sem corte (G13; FR-016); regras de formato valem para todo campo preenchido, obrigatório ou não (FR-023). Títulos no padrão "`<código>` dispara" e "`<código>` não dispara", lidos pelo teste de cobertura
- [X] T057 [P] [US2] Criar `tests/importacao-base-normalizacao.test.ts` _(NOVO)_: cada normalização da lista fechada — G6 (data `dd/mm/aaaa`), G8 (decimal com vírgula nos padrões aceitos), G10 (espaços nas pontas), G11a (codificação recuperável sem resíduo), K1 (CPF com máscara), K2 (CPF sem os zeros à esquerda com dígito que confere) e K8a (`cod_pessoa` com zero à esquerda) — gera ocorrência `normalizada` com o valor original e o normalizado e grava o normalizado no preparo (US2 cena 2; FR-024); o caso vizinho que não se converte com segurança é rejeitado (data impossível, vírgula fora do padrão, resíduo de codificação, CPF com dígito errado); em campo sensível (CPF, nome, endereço, valor), o original e o normalizado vão só para as colunas cifradas, e as colunas em claro ficam vazias (FR-065; US2 cena 4); o preparo guarda os sensíveis cifrados e o CPF também em `cpf_hash` (R8)
- [X] T058 [P] [US2] Criar `tests/importacao-base-regras-chaves.test.ts` _(NOVO)_, um caso que dispara e um que não para: G4 (cópia exata: a cópia é rejeitada e a primeira entra), K3 a K7 (K4 e K5: mesma pessoa com dois `cod_pessoa`, ou o contrário, rejeita as duas linhas; K6: matrícula do SIARH repetida rejeita os dois vínculos; K7: matrícula do SIARH fora de 7 dígitos é aviso), K17 (chave repetida em linhas diferentes rejeita as duas), K19 a K21 (`numfunc` vazio, `numfunc` com dois CPFs, CPF com dois `numfunc`, `numfunc` + `numvinc` repetido), K24 e K25
- [X] T059 [P] [US2] Criar `tests/importacao-base-integridade.test.ts` _(NOVO)_, um caso que dispara e um que não para K8, K9, K10 a K16, K18, K22, K23 e N15: órfãos rejeitados (filho sem vínculo, membro da comissão sem vínculo, fator sem avaliação, lançamento sem evento); K11, K16 e K22 só avisam, sem cascata, e o valor recebido segue no preparo para ser gravado (FR-028); `cod_pessoa` que discorda do CPF deixa a linha com problema (FR-011); `ferias.movi_id` e `ato_funcional.id_ato` com o mesmo número geram `chave_carga` distintas e não colidem (FR-020)
- [X] T060 [P] [US2] Criar `tests/importacao-base-cascata.test.ts` _(NOVO)_: vínculo com matrícula do SIARH repetida aparece **uma vez** como causa, com a contagem das linhas filhas por planilha em `carga_cascata`, e cada filha aponta esse vínculo (US2 cena 1; FR-027); pessoa → vínculo → avaliação → fator aponta a pessoa, não a intermediária; evento rejeitado leva os lançamentos; fator rejeitado leva as notas; linha marcada `divergente` no preparo leva a cascata do mesmo jeito (FR-035); a cascata fica como vetor de números de linha por causa e por arquivo, não uma ocorrência por linha (R9); linha sem relação com a causa não entra na cascata
- [X] T061 [P] [US7] Criar `tests/importacao-base-regras-area.test.ts` _(NOVO)_, um caso que dispara e um que não para X3 a X6: código de `tipo_afastamento`, `ferias.status`, `cod_vinculo` ou `tipo_mudanca` sem correspondência na versão vigente rejeita a linha e entra nas pendências da área com o código e a contagem (US7 cena 3; FR-014); com correspondência, a linha passa com o valor do núcleo; sem nenhuma versão registrada de um tipo, todas as linhas do tipo são rejeitadas (P5); a carga grava a versão usada de cada tipo em `versoes_correspondencia` (FR-064)
- [X] T062 [P] [US2] Criar `tests/importacao-base-ocorrencias.test.ts` _(NOVO)_: cada ocorrência gravada tem planilha, arquivo (`lancamento_financeiro_<aaaa>.csv` no financeiro), linha física (cabeçalho = 1), regra, campo, efeito e, quando houver, a causa raiz (FR-038); `carga_contagem` tem por planilha lidas, normalizadas, rejeitadas diretas e em cascata e com aviso, e as lidas batem com as linhas dos arquivos (Teste independente da US1); as etapas (b), (c) e (f) leem só as linhas que passaram pelas anteriores (FR-022); os logs do serviço e do filho têm só identificadores, planilha, fase e contagens, nunca valor de campo (Q13; FR-065)
- [X] T063 [US2] Estender `tests/importacao-base-catalogo.test.ts` com a cobertura: toda regra `ativa` das etapas pacote, (a), (b), (c) e (f) (X3 a X6) tem um teste "dispara" e um "não dispara" entre os arquivos `tests/importacao-base-*.test.ts` (falha listando a regra que não tem os dois); o efeito de cada regra no catálogo é o observado nos testes; cada tipo de erro injetado da base suja (quadro da fonte detalhada) aponta uma regra existente do catálogo (contracts/depara-e-catalogo.md §3)

### Implementação da fatia 3

- [X] T064 [US2] Completar `apps/api/src/importacao/base/linha/tipos-campo.ts` (texto, inteiro, decimal, data, sim/não, UF, CPF, conforme o dicionário) e criar `apps/api/src/importacao/base/linha/cifragem-linha.ts` _(NOVO)_: cifra os campos de `CAMPOS_SENSIVEIS` com o `ProtetorDados` e calcula o `cpf_hash` com a chave `hmac` da instalação (R8)
- [X] T065 [P] [US2] Criar `apps/api/src/importacao/base/linha/normalizacoes/` _(NOVO)_, um arquivo por normalização (G6, G8, G10, G11a, K1, K2, K8a), cada uma devolvendo o normalizado ou a recusa, nunca um valor deduzido (princípio II; FR-024, FR-025); faz passar T057 com T067
- [X] T066 [P] [US2] Criar `apps/api/src/importacao/base/linha/regras/` _(NOVO)_, um arquivo por regra ou grupo, com G2 a G13 e N1 a N38 da etapa (a) (exceto N15, N20, N23 e N37), cada regra com o código e o efeito do catálogo
- [X] T067 [US2] Criar `apps/api/src/importacao/base/linha/etapa-linha.ts` _(NOVO)_: aplica a etapa (a) no fluxo, linha a linha, grava a linha tipada e cifrada no preparo com o estado `formato_ok` ou `rejeitada` e o resumo da linha bruta, e entrega as ocorrências em lote a `apps/api/src/importacao/base/regras/registro-ocorrencias.ts` _(NOVO)_ (sensíveis só nas colunas cifradas); faz passar T056
- [X] T068 [P] [US2] Criar `apps/api/src/importacao/base/regras/chaves/` _(NOVO)_, um comando SQL por regra ou grupo sobre o preparo: G4 (pelo resumo da linha bruta), K3 a K7, K17, K19 a K21, K24 e K25; faz passar T058
- [X] T069 [P] [US2] Criar `apps/api/src/importacao/base/regras/integridade/` _(NOVO)_: K8, K9, K10 a K16, K18, K22, K23 e N15, com aviso sem cascata em K11, K16 e K22; faz passar T059
- [X] T070 [US2] Criar `apps/api/src/importacao/base/regras/cascata.ts` _(NOVO)_: cascata em SQL na ordem da fonte detalhada (pessoa → vínculos pelo par `cod_pessoa`/CPF → 12 filhas pela matrícula do SIARH e a comissão pelo membro → fatores pela avaliação; evento → lançamentos; fator → notas), com a causa raiz original, a linha divergente descendo do mesmo jeito e o vetor de linhas em `carga_cascata` (R9); faz passar T060
- [X] T071 [P] [US7] Criar `apps/api/src/importacao/base/regras/area/` _(NOVO)_ com X3 a X6 por junção com `importacao.correspondencia_item` da versão vigente de cada tipo e a contagem das pendências por código; gravar as versões usadas em `importacao.carga.versoes_correspondencia`; faz passar T061
- [X] T072 [US2] Criar `apps/api/src/importacao/base/comparacao/contagens.ts` _(NOVO)_ com as contagens por planilha das etapas (a) a (f) em `carga_contagem` (a comparação com o banco entra na fatia 5); faz passar T062
- [X] T073 [US2] Em `apps/api/src/importacao/base/execucao/orquestrador-importacao.ts`, encadear pacote → (a) → (b) → (c) → (f), com `fase` e `carga_progresso` atualizados a cada etapa e cada etapa lendo só as linhas `formato_ok` que passaram pelas anteriores (FR-022); faz passar T063 com as demais

### Fim da fatia 3

- [ ] T074 [US2] Verificação da fatia 3: `npm run build`; suíte completa com `node scripts/executar-testes.cjs --exclude "tests/visual/**"`, um processo por vez; `npm run lint`, `npm run formatar:conferir` e `npm run typecheck`; nenhuma entrada nova em `eslint-suppressions.json`; `tests/modelos-oficiais.test.ts` verde
- [ ] T075 [US2] Abrir o PR da fatia 3, com os testes escritos antes do código, a lista de regras cobertas (dispara / não dispara) e `CHANGELOG.md` atualizado; nenhum dado pessoal, segredo ou detalhe da Produção; CI verde em Linux e Windows
- [ ] T076 [US2] **Pausa**: pedir e aguardar a confirmação explícita do responsável antes do merge. Só com ela: merge na `main`, atualização da Produção pelo procedimento normal (importação desligada) e tag e release com notas sem dado pessoal nem detalhe da Produção

**Notas da implementação da fatia 3**: as regras da etapa (b) ficam em `apps/api/src/importacao/base/regras/duplicidade/`, não em `regras/chaves/`, porque o `.gitignore` exclui toda pasta `chaves/` (proteção das chaves de segurança). a K3 roda na etapa (a), junto com K1 e K2, porque o preparo guarda o CPF
só cifrado e em HMAC e o dígito verificador não pode ser conferido em SQL; o código da ocorrência continua K3.
As etapas (f) usam a versão de cada correspondência fixada na carga quando ela foi criada (o número da versão
em `versoes_correspondencia`, como já gravava a fatia 2), e a versão nova vale para a carga seguinte. O
ambiente de teste registra as correspondências X3 a X6 da base sintética (pendente desde a T031).

**Checkpoint fatia 3**: conferência marca formato, chaves, integridade, cascata e correspondências, com a causa raiz; nada gravado no núcleo.

---

## Phase 5: Fatia 4 — Coerência e recálculo (US2; também US7)

**Cobre**: FR-012 (cruzamentos C6, C6a), FR-013 (C7, C8), FR-019 (X1, X2), FR-029, FR-030, FR-031; US2 cenas 3 e 5; [medicao-regras-cr.md](medicao-regras-cr.md) (decisões 1 a 6 e leituras adotadas); decisão D10.

**Goal**: C1 a C18, R1 a R7, N20, N23, X1, X2 e N37 condicionada, em SQL, com a regra "linha que falta porque foi rejeitada".

**Teste independente**: conferir um pacote sintético com um caso de cada regra C e R e os casos-limite da medição: cada regra avisa só no seu caso; a falta de uma linha rejeitada aponta a causa raiz; o recebido continua no preparo para ser gravado; "não recalculado" aparece com a causa raiz.

### Testes da fatia 4 (escrever primeiro; devem falhar)

- [ ] T077 [P] [US2] Criar `tests/importacao-base-coerencia-vinculo.test.ts` _(NOVO)_, um caso que dispara e um que não para C1 a C9 (com C6a): cada uma gera **aviso** e a linha continua (FR-029); C3 pela leitura adotada (o período seguinte que não começa no dia seguinte ao fim do anterior); C6 e C6a nos cruzamentos da comissão (FR-012); C7 (ato ↔ fato) e C8 (progressão e promoção ↔ histórico) (FR-013); "ativo" = `demitido = NÃO`
- [ ] T078 [P] [US2] Criar `tests/importacao-base-coerencia-avaliacao.test.ts` _(NOVO)_, um caso que dispara e um que não para C10 a C18: C10 com o interstício depois de uma anterior NEGADA ou AGUARDANDO contado do efeito dela ou, sem ele, do início; C11 pelo **fim** do gozo; C15 com os conjuntos de fatores {1 a 5} até 2019 e {2, 3, 4, 6, 7} a partir de 2020; C17 com a lista de campos da fonte (nascimento fica com a N1 e demissão com a N9)
- [ ] T079 [P] [US2] Criar `tests/importacao-base-linha-que-falta.test.ts` _(NOVO)_: quando existe linha rejeitada ou divergente da mesma matrícula (ou do mesmo `id_avaliacao`) na tabela da linha que falta, a regra C ou R não marca a falta e aponta essa linha como causa raiz; sem essa linha, a falta é marcada (FR-029; medição, decisão 3)
- [ ] T080 [P] [US2] Criar `tests/importacao-base-recalculo.test.ts` _(NOVO)_, um caso que dispara e um que não para R1 a R7, N20 e N23: recebido diferente do recalculado gera aviso com o esperado e o recebido, e o **recebido** continua no preparo para ser gravado (US2 cena 3; FR-030); R1 só recalcula com exatamente 5 fatores aceitos e nenhum rejeitado com o mesmo id; R4 com afastamento rejeitado com `suspende_estagio` SIM ou ilegível, e R6 e R7 com avaliação anual rejeitada na janela, dão "não recalculado" com a causa raiz (US2 cena 5); R5 e N30 com início em 29/02 dão 28/02 em ano não bissexto (45 casos sintéticos); R6 e R7 comparam os dois valores arredondados para 2 casas, metade para longe do zero (D10), sem tolerância, e estão marcadas `proposta` (FR-031); N20 e N23 rodam em toda linha `formato_ok`, inclusive as rejeitadas em cascata, sem mudar o efeito da rejeição (medição, decisão 1)
- [ ] T081 [P] [US7] Estender `tests/importacao-base-regras-area.test.ts`, um caso que dispara e um que não para: X1 (evento sem marcação vigente gera aviso; com marcação, não); X2 (marcação do pacote diferente da vigente gera aviso e vale a do SisDoc; igual, sem aviso) (FR-019); N37 não roda sem `base_ipam` aprovada e roda com ela (FR-031)
- [ ] T082 [US2] Estender `tests/importacao-base-catalogo.test.ts`: a cobertura "dispara / não dispara" passa a exigir também as etapas (d) e (e), X1, X2, N20, N23 e N37 (`condicionada`)

### Implementação da fatia 4

- [ ] T083 [US2] Criar `apps/api/src/importacao/base/regras/falta-rejeitada.ts` _(NOVO)_: o critério único da "linha que falta porque foi rejeitada", usado por todas as regras C e R (Q6); faz passar T079
- [ ] T084 [P] [US2] Criar `apps/api/src/importacao/base/regras/coerencia/` _(NOVO)_, um arquivo por regra ou grupo, com C1 a C18 (e C6a) em SQL sobre o preparo, todas como aviso e com as leituras de [medicao-regras-cr.md](medicao-regras-cr.md); faz passar T077 e T078
- [ ] T085 [P] [US2] Criar `apps/api/src/importacao/base/regras/recalculo/` _(NOVO)_ com R1 a R7, N20 e N23: `date + interval 'n years'` para R5 e N30, `round(numeric, 2)` para R6 e R7, recalculado só na ocorrência (`valor_novo` ou `valor_novo_cifrado`), nunca no preparo do núcleo (princípio III), e `nao_recalculado` com a causa raiz; faz passar T080
- [ ] T086 [P] [US7] Acrescentar em `apps/api/src/importacao/base/regras/area/` as regras X1 e X2 (junção com `nucleo.evento_marcacao` vigente) e N37 (só com `base_ipam` aprovada); faz passar T081
- [ ] T087 [US2] Em `apps/api/src/importacao/base/execucao/orquestrador-importacao.ts`, encadear as etapas na ordem (a) → (b) → (c) → (d) → (e) → (f), com N20 e N23 sobre toda linha `formato_ok`; faz passar T082

### Fim da fatia 4

- [ ] T088 [US2] Verificação da fatia 4: `npm run build`; suíte completa com `node scripts/executar-testes.cjs --exclude "tests/visual/**"`, um processo por vez; `npm run lint`, `npm run formatar:conferir` e `npm run typecheck`; nenhuma entrada nova em `eslint-suppressions.json`; `tests/modelos-oficiais.test.ts` verde
- [ ] T089 [US2] Abrir o PR da fatia 4, com os testes escritos antes do código, as leituras da medição citadas e `CHANGELOG.md` atualizado; nenhum dado pessoal, segredo ou detalhe da Produção; CI verde em Linux e Windows
- [ ] T090 [US2] **Pausa**: pedir e aguardar a confirmação explícita do responsável antes do merge. Só com ela: merge na `main`, atualização da Produção pelo procedimento normal (importação desligada) e tag e release com notas sem dado pessoal nem detalhe da Produção

**Checkpoint fatia 4**: as seis etapas do cruzamento interno completas (FR-022).

---

## Phase 6: Fatia 5 — Comparação, gravação em lotes, cancelamento e retomada (US3; também US4 e US6)

**Cobre**: FR-012, FR-013, FR-021, FR-033, FR-034, FR-035, FR-041 a FR-046, FR-049 a FR-051, FR-067; US3; US4 cenas 1, 2 e 4; US6 cenas 1 a 5; SC-003, SC-006; research R10 a R12 e R23; decisões D2, D3 e D4 (todas antes desta fatia).

**Goal**: comparação em SQL (chave, `hash_sensivel`, FR-021, removidas, divergentes); gravação por planilha na ordem de carga, em lotes transacionais, com progresso e pulso; período COMISSAO e classe do vínculo; histórico funcional só de três planilhas; cancelamento, interrupção, retomada e descarte sem mudanças; aviso na pré-conferência; medição dos lotes.

**Teste independente**: gravar um pacote sintético, cancelar uma segunda gravação no meio do financeiro e conferir que nenhum lote ficou pela metade; reenviar o pacote da interrompida e chegar às mesmas contagens de uma gravação sem interrupção; reenviar o pacote gravado e ver 100% de inalteradas sem carga nova.

### Testes da fatia 5 (escrever primeiro; devem falhar)

- [ ] T091 [P] [US4] Criar `tests/importacao-base-comparacao.test.ts` _(NOVO)_, com um caso que dispara e um que não para cada ação: `incluir`, `alterar` e `inalterada` pela chave depois da normalização (FR-033); `hash_sensivel` (mesmo conteúdo sensível → `inalterada`; sensível diferente → `alterar`; dois registros com o mesmo conteúdo sensível têm resumos diferentes); FR-021 (afastamento com o número do ato vazio no banco e preenchido no pacote → `alterar` com aviso e `chave_carga` atualizada, US4 cena 4; dois candidatos → `divergente`; nenhum → `incluir`); `removida` (registro ausente do pacote vira `removida` e nada é apagado; ausente porque a linha foi rejeitada ou divergente, sem `removida`; FR-034); `divergente` (`numfunc` de outra pessoa, matrícula do SIARH ou `id_funcionario` de outro vínculo, `cod_pessoa` de outro CPF), com a cascata e sem gravar (FR-035); conferir não muda o núcleo (contagem e resumo de conteúdo iguais antes e depois; US1 cena 3); contagens a incluir, alterar, inalteradas, divergentes e removidas em `carga_contagem` (FR-036)
- [ ] T092 [P] [US4] Criar `tests/importacao-base-reenvio.test.ts` _(NOVO)_: gravar um pacote sintético e reenviar o mesmo: 100% `inalterada`, inclusive as linhas normalizadas, as mesmas ocorrências, carga `descartada` com motivo `sem_mudancas` e nenhuma carga gravada (US4 cena 1; FR-045; SC-003); pacote com uma linha a mais não é descartado
- [ ] T093 [P] [US3] Criar `tests/importacao-base-gravacao.test.ts` _(NOVO)_: `POST /admin/importacoes/{id}/gravar` só com carga `conferida`, `resumoPacote` igual ao da carga e nenhuma carga gravada, interrompida ou desfeita depois do início da conferência; senão 409 "Confira o pacote de novo" (US3 cena 4; FR-041); grava por planilha na ordem de carga da fonte, em lotes, cada lote numa transação (FR-042); `carga_progresso` por planilha e por lote e o pulso atualizados (FR-043); incluídos com `carga_inclusao_id`, alterados com a imagem anterior cifrada em `carga_alteracao` e nenhuma linha em `carga_alteracao` para os incluídos (R13); ao fim, `gravada`, preparo vazio e pacote inexistente (FR-067); por planilha, registros gravados = linhas lidas − rejeitadas − divergentes (US6 cena 1); auditoria `importacao_gravacao_iniciada` e `importacao_gravada`; analista e coordenador 403
- [ ] T094 [P] [US6] Criar `tests/importacao-base-gravacao-historicos.test.ts` _(NOVO)_: efetivo com nomeação e exoneração em comissão → cargo efetivo no vínculo e período COMISSAO com início e fim (US6 cena 2); comissionado puro (`cod_vinculo` 4) → um SALARIO e um COMISSAO por período de `historico_cargo` (US6 cena 3); classe do período aberto vai para `vinculo.classe` (FR-012); nomeação sem exoneração em vínculo desligado → período sem fim, com aviso (P14); COMISSAO derivada sem `valor_salario` → valor vazio, com aviso (D3); só `historico_vinculo`, `ferias` e `afastamento_licenca` geram histórico funcional (FR-013); progressão com a linha correspondente em `historico_vinculo` → um único registro (US6 cena 4; DI-10); ato com origem DOSSIÊ FÍSICO guarda a origem como veio e aponta a referência da página, sem imagem nem `texto_ocr` (US6 cena 5; FR-017, FR-018); secretaria e local em colunas próprias e órgão vazio (D4); `tipo` dos históricos só com os valores atuais (FR-015)
- [ ] T095 [P] [US3] Criar `tests/importacao-base-documentos.test.ts` _(NOVO)_: DOF emitida antes da carga mantém o snapshot e o PDF depois de a carga alterar o vínculo dela (US3 cena 5; FR-049); rascunho aberto mostra "Dados mudaram", com a revisão subindo uma vez por lote pelo gatilho por comando; preparar, conferir e emitir DOF e DTC durante a gravação seguem normais (FR-050); busca e ficha respondem durante a gravação (FR-051, versão funcional; a meta do SC-005 é medida na fatia 10)
- [ ] T096 [P] [US3] Ampliar `tests/preconferencia-dof.test.ts` e criar `tests/dtc-aviso-carga.test.ts` _(NOVO)_: com carga `gravando`, a pré-conferência da DOF e da DTC tem o aviso `carga_em_andamento` com o texto de [contracts/preconferencia-aviso-carga.md](contracts/preconferencia-aviso-carga.md), sem bloquear; com `interrompida`, o aviso `carga_interrompida`; sem carga, nenhum dos dois (US3 cena 6; FR-050); `GET /api/v1/importacao/situacao` responde a todos os perfis
- [ ] T097 [P] [US3] Criar `tests/importacao-base-cancelamento.test.ts` _(NOVO)_: cancelar durante o financeiro para ao fim do lote em curso, deixa a carga `interrompida` com quem cancelou e quando, e cada lote está inteiro ou ausente (linhas com `carga_inclusao_id` = soma dos lotes concluídos em `carga_progresso`) (US3 cena 3; FR-044); processo filho encerrado à força no meio de um lote: o lote em curso não fica e a carga fica `interrompida` (`parada_do_servico`); falta de espaço simulada (erro `53100` injetado no escritor do lote) → `interrompida` (`falta_de_espaco`) sem lote pela metade; nos três casos, preparo esvaziado; caso que não dispara: gravação sem cancelamento termina `gravada`
- [ ] T098 [P] [US4] Criar `tests/importacao-base-retomada.test.ts` _(NOVO)_: reenviar o pacote de uma carga interrompida gera carga nova com `retoma_carga_id`, que grava só o que faltou, e as contagens finais batem com as de uma gravação sem interrupção (US4 cena 2; FR-045; SC-006); pacote diferente sobre uma interrompida é carga comum, sem `retoma_carga_id`, contra o banco como está
- [ ] T099 [P] [US6] Criar `tests/dtc-comissao-sem-valor.test.ts` _(NOVO)_: a DTC Comissionado com um período COMISSAO sem valor mostra "Não consta" nesse período; com valor, sai como hoje (os casos de `tests/modelos-oficiais.test.ts` continuam idênticos) (D3; plan.md "Riscos")
- [ ] T100 [US3] Estender `tests/importacao-base-volume.test.ts` à gravação do milhão de lançamentos: processo filho abaixo de 768 MB, progresso a cada 30 s ou menos e cada lote abaixo de 20 s na máquina do fluxo agendado

### Implementação da fatia 5

- [ ] T101 [US4] Criar em `apps/api/src/importacao/base/comparacao/` _(NOVOS)_ `chave-comparacao.ts`, `hash-sensivel.ts` (HMAC da chave do registro mais os sensíveis normalizados; R10), `componente-preenchido.ts` (FR-021), `removidas.ts` (anti-junção com as chaves de todas as linhas lidas) e `divergentes.ts` (FR-035), e ampliar `contagens.ts`; faz passar T091
- [ ] T102 [US3] Criar em `apps/api/src/importacao/base/gravacao/` _(NOVOS)_ `lotes-gravacao.ts` (faixas do preparo: 20.000 linhas no financeiro e nas notas de fator, 5.000 nas demais; uma transação por lote, com progresso e pulso), `progresso-gravacao.ts` e `imagens-anteriores.ts` (imagem anterior cifrada só dos alterados; R13)
- [ ] T103 [P] [US6] Criar `apps/api/src/importacao/base/gravacao/nucleo/` _(NOVO)_, um arquivo por planilha ou grupo: pessoa; vínculo (cargo efetivo, classe do período aberto, matrícula do SIARH); histórico funcional (só as três planilhas; `chave_carga`); histórico financeiro (SALARIO, COMISSAO de efetivo e de comissionado puro, período sem fim com aviso, valor vazio pela D3); atos e referências de dossiê; evento e lançamentos; avaliação e carreira (com `carga_inclusao_id` e `carga_id`); faz passar T094
- [ ] T104 [US3] Em `apps/api/src/importacao/base/execucao/`, acrescentar a tarefa `gravar`: lê o pedido de cancelamento entre lotes, trata `53100` e a queda da conexão como interrupção, esvazia o preparo ao fim, na interrupção e no descarte, faz o `ANALYZE` das tabelas tocadas, termina `descartada` (`sem_mudancas`) a conferência sem nada a incluir ou alterar e grava `retoma_carga_id` quando o pacote é o de uma interrompida não retomada nem desfeita (R11, R12); faz passar T097, T092 e T098
- [ ] T105 [US3] Em `apps/api/src/importacao/base/importacoes.controller.ts` e `importacoes.service.ts`, acrescentar `POST /admin/importacoes/{id}/gravar` (pré-condições e 409 com `motivoNaoGrava`; auditoria), `podeGravar` e `motivoNaoGrava` no detalhe, e `GET /api/v1/importacao/situacao` para todos os perfis, sem auditoria; faz passar T093
- [ ] T106 [P] [US3] Em `apps/api/src/documentos/preconferencia.ts`, `apps/api/src/documentos/verificacoes-preconferencia-dof.ts` e no ponto da DTC que lê a fonte (`apps/api/src/documentos/dtc/fonte-dtc.ts`), acrescentar os avisos `carga_em_andamento` e `carga_interrompida` sem bloqueio, ao lado do aviso de idade dos dados, com os códigos no contrato da pré-conferência em `packages/contratos/src/` (R23); faz passar T096 e T095
- [ ] T107 [P] [US6] Em `packages/calculo/src/adaptador-dtc.ts` (e no bloco do modelo em `packages/templates/src/dtc/`, se for preciso), tratar o período COMISSAO sem valor como "Não consta", sem mudar a saída dos casos com valor (D3); faz passar T099
- [ ] T108 [P] [US3] Em `apps/api/src/importacao/base/importacao-base.cli.ts`, acrescentar `--gravar <id> --usuario <matrícula> --confirmar <SHA-256>` (mesma regra do diálogo; código de saída 4 na interrupção)
- [ ] T109 [US3] Medir a duração dos lotes com a base limpa na **máquina separada** (D2), com `importacao.ambiente = "teste"`, nunca na Produção: cada lote abaixo de 20 s (SC-006); ajustar só o tamanho dos lotes se preciso e registrar no PR só os números. Se a medição pedir partição do financeiro ou índice novo, parar e pedir decisão ao responsável (mudança de esquema, nova troca)

### Fim da fatia 5

- [ ] T110 [US3] Verificação da fatia 5: `npm run build`; suíte completa com `node scripts/executar-testes.cjs --exclude "tests/visual/**"`, um processo por vez; `npm run lint`, `npm run formatar:conferir` e `npm run typecheck`; nenhuma entrada nova em `eslint-suppressions.json`; `tests/modelos-oficiais.test.ts` e `tests/nome-pdf.test.ts` verdes (PDF idêntico); auditoria visual com `npm run test:visual` sem mudar a linha de base (o aviso novo só aparece com carga ativa, que os cenários existentes não têm)
- [ ] T111 [US3] Abrir o PR da fatia 5, com os testes escritos antes do código, a medição de T109 só com números, as decisões D3 e D4 aplicadas e `CHANGELOG.md` atualizado; nenhum dado pessoal, segredo ou detalhe da Produção; CI verde em Linux e Windows
- [ ] T112 [US3] **Pausa**: pedir e aguardar a confirmação explícita do responsável antes do merge. Só com ela: merge na `main`, atualização da Produção pelo procedimento normal (importação desligada) e tag e release com notas sem dado pessoal nem detalhe da Produção

**Checkpoint fatia 5**: MVP técnico completo — enviar, conferir, gravar, cancelar e retomar pela API e pela CLI.

---

## Phase 7: Fatia 6 — Desfazer em escala (US5; também US4)

**Cobre**: FR-045 (ordem do desfazer), FR-047, FR-048; US4 cena 3; US5; SC-007 (funcional); research R13; [contracts/importacoes-api.md](contracts/importacoes-api.md) §7.

**Goal**: pré-checagem (retomada, carga posterior, documentos), remoção por `carga_inclusao_id` e restauração das imagens anteriores, em lotes, no processo filho, com progresso, motivo e retomada do desfazer incompleto.

**Teste independente**: gravar um pacote sintético num banco descartável, desfazer e conferir que o banco voltou ao estado anterior, com contagens e resumo de conteúdo idênticos por tabela.

### Testes da fatia 6 (escrever primeiro; devem falhar)

- [ ] T113 [P] [US5] Criar `tests/importacao-base-desfazer.test.ts` _(NOVO)_: desfazer a carga inicial devolve o núcleo ao estado anterior, com as mesmas contagens e o mesmo resumo de conteúdo por tabela, inclusive as tabelas novas (US5 cena 1; FR-047); os alterados voltam à imagem anterior; a remoção segue a ordem inversa (lançamentos primeiro, pessoa por último); `desfazendo` com progresso por planilha e lote e pulso; termina `desfeita` com quem, quando e o motivo; motivo com menos de 5 ou mais de 500 caracteres → 400; auditoria `importacao_desfazer_pedido` (sem o motivo) e `importacao_desfeita`; desfazer parado no meio (filho encerrado) volta a `interrompida` (`desfazer_incompleto`) e, pedido de novo, termina igual; desfazer de uma interrompida sem retomada funciona; analista e coordenador 403
- [ ] T114 [P] [US5] Criar `tests/importacao-base-desfazer-conflitos.test.ts` _(NOVO)_, com um caso que recusa (409 com `conflitos`) e um que deixa passar para cada checagem de [contracts/importacoes-api.md](contracts/importacoes-api.md) §7: situação diferente de `gravada` ou `interrompida`; carga de retomada não desfeita (indica a retomada; desfeita a retomada, a interrompida passa; US4 cena 3; FR-045); carga posterior ainda gravada que alterou o mesmo vínculo (indica a carga a desfazer antes; US5 cena 3); DOF ou DTC, emitida ou em rascunho, ligada a pessoa ou vínculo incluídos pela carga (só identificadores; US5 cena 2; FR-048); `podeDesfazer` e `motivoNaoDesfaz` na lista e no detalhe aplicam as checagens 1 e 2

### Implementação da fatia 6

- [ ] T115 [US5] Criar `apps/api/src/importacao/base/desfazer/pre-checagem-desfazer.ts` _(NOVO)_ com as quatro checagens, na ordem do contrato, e a lista de conflitos só com identificadores; faz passar T114
- [ ] T116 [P] [US5] Criar `apps/api/src/importacao/base/desfazer/remocao-inclusoes.ts` _(NOVO)_: remove `WHERE carga_inclusao_id = X`, em lotes, na ordem inversa à de carga, idempotente
- [ ] T117 [P] [US5] Criar `apps/api/src/importacao/base/desfazer/restauracao-alterados.ts` _(NOVO)_: decifra a imagem anterior de `carga_alteracao` e restaura cada registro alterado, em lotes, idempotente
- [ ] T118 [US5] Acrescentar a tarefa `desfazer` em `apps/api/src/importacao/base/execucao/` (progresso, pulso, interrupção como `desfazer_incompleto`) e a rota `POST /admin/importacoes/{id}/desfazer` em `importacoes.controller.ts` e `importacoes.service.ts`, com `podeDesfazer` e `motivoNaoDesfaz` na lista e no detalhe; faz passar T113
- [ ] T119 [P] [US5] Em `apps/api/src/importacao/base/importacao-base.cli.ts`, acrescentar `--desfazer <id> --usuario <matrícula> --motivo "<texto>"` (código de saída 3 na recusa)

### Fim da fatia 6

- [ ] T120 [US5] Verificação da fatia 6: `npm run build`; suíte completa com `node scripts/executar-testes.cjs --exclude "tests/visual/**"`, um processo por vez; `npm run lint`, `npm run formatar:conferir` e `npm run typecheck`; nenhuma entrada nova em `eslint-suppressions.json`; `tests/modelos-oficiais.test.ts` verde
- [ ] T121 [US5] Abrir o PR da fatia 6, com os testes escritos antes do código e `CHANGELOG.md` atualizado; nenhum dado pessoal, segredo ou detalhe da Produção; CI verde em Linux e Windows
- [ ] T122 [US5] **Pausa**: pedir e aguardar a confirmação explícita do responsável antes do merge. Só com ela: merge na `main`, atualização da Produção pelo procedimento normal (importação desligada) e tag e release com notas sem dado pessoal nem detalhe da Produção

**Checkpoint fatia 6**: toda carga gravada ou interrompida pode ser desfeita, ou é recusada com o conflito.

---

## Phase 8: Fatia 7 — Relatório por causa raiz (US2; também US7)

**Cobre**: FR-036 a FR-040, FR-062, FR-063, FR-065; SC-008 (API), SC-011 (sintético); research R17 e R24; decisão D6; [contracts/relatorio-ocorrencias.md](contracts/relatorio-ocorrencias.md).

**Goal**: rotas de ocorrências, causas, linhas da cascata e CSV em fluxo; "O que fazer" do catálogo; contagens por regra; limpeza das descartadas; auditoria das consultas.

**Teste independente**: conferir um pacote sintético com causas e cascatas conhecidas e chegar, pela API, a cada causa raiz uma vez, com a contagem da cascata; baixar o CSV e achar uma linha por ocorrência e uma por linha de cascata; nenhum valor sensível da massa sintética em claro.

### Testes da fatia 7 (escrever primeiro; devem falhar)

- [ ] T123 [P] [US2] Criar `tests/importacao-base-relatorio.test.ts` _(NOVO)_: `GET /admin/importacoes/{id}/ocorrencias` com filtros `planilha`, `regra`, `efeito` e `causa` validados contra o catálogo (valor fora da lista → 400), cursor e `limite` de 1 a 100 (fora → 400) (FR-039); cada item traz `oQueFazer` do catálogo, `causaRaiz`, original e normalizado, esperado e recebido e `naoRecalculado` (FR-038), e `cascata` só na raiz; `GET .../causas` devolve cada causa **uma vez**, da maior cascata para a menor, com a cascata por planilha (FR-037; SC-008); `GET .../causas/{ocorrenciaId}/linhas` pagina as linhas da cascata só com número de linha e chave não sensível; o detalhe da carga traz as contagens por planilha e `porRegra` (FR-036); o relatório de uma carga gravada é reaberto igual depois (FR-040); auditoria `importacao_ocorrencias_consultadas` com a carga e os filtros (FR-063)
- [ ] T124 [P] [US2] Criar `tests/importacao-base-relatorio-csv.test.ts` _(NOVO)_: `GET .../ocorrencias.csv` com `;`, UTF-8 com BOM e as colunas na ordem do contrato; uma linha por ocorrência e uma por linha de cascata, com a causa raiz preenchida; os mesmos filtros da lista; nome `ocorrencias-<id da carga>.csv`; gerado em fluxo, sem arquivo no servidor e com memória constante para 100 mil linhas de cascata sintéticas; auditoria `importacao_ocorrencias_baixadas` com o número de linhas
- [ ] T125 [P] [US2] Criar `tests/importacao-base-privacidade.test.ts` _(NOVO)_: com a massa sintética e valores sensíveis injetados em casos de normalização, rejeição e recálculo (CPF, nome, nomes dos pais, nascimento, endereço, e-mail, telefone, salário e valor de lançamento), varrer as respostas da API (lista, detalhe, ocorrências, causas, linhas), o CSV, os logs do serviço e do processo filho e a tabela de auditoria procurando cada valor em claro: nenhum encontrado, e "valor omitido" onde o campo é sensível (SC-011, versão sintética; FR-065); valores não sensíveis (datas fora da pessoa, notas, dias, códigos) aparecem
- [ ] T126 [P] [US7] Em `tests/permissoes.test.ts`, provar que `administrar_importacao` é só do admin e que analista e coordenador recebem 403 em todas as rotas `/admin/importacoes*`, inclusive ocorrências, causas, linhas e CSV (US7 cena 6; FR-062)
- [ ] T127 [P] [US2] Criar `tests/importacao-base-retencao.test.ts` _(NOVO)_, com relógio injetado: as ocorrências de carga `descartada` há mais de `retencaoDescartadasDias` (30 por padrão; D6) são apagadas pela limpeza ao subir e na diária, e metadados, contagens e resumo do pacote ficam; descartada há menos dias fica; ocorrências de carga `gravada`, `interrompida` ou `desfeita` nunca são apagadas (R24)

### Implementação da fatia 7

- [ ] T128 [P] [US2] Criar `packages/contratos/src/importacao-base/relatorio.ts` _(NOVO)_ com os schemas de [contracts/relatorio-ocorrencias.md](contracts/relatorio-ocorrencias.md) §1–§3; exportar em `packages/contratos/src/index.ts`
- [ ] T129 [US2] Criar em `apps/api/src/importacao/base/relatorio/` _(NOVOS)_ `consulta-ocorrencias.ts`, `causas-raiz.ts` e `linhas-cascata.ts`: paginação por cursor, "O que fazer" do catálogo pela regra e "valor omitido" para todo campo de `CAMPOS_SENSIVEIS` (nenhum valor cifrado é decifrado); faz passar T123 e T125
- [ ] T130 [P] [US2] Criar `apps/api/src/importacao/base/relatorio/csv-ocorrencias.ts` _(NOVO)_: CSV em fluxo a partir de um cursor do banco, expandindo o vetor de `carga_cascata`; faz passar T124
- [ ] T131 [US2] Em `apps/api/src/importacao/base/importacoes.controller.ts`, acrescentar as rotas de ocorrências, causas, linhas da cascata e CSV, com `administrar_importacao` e as auditorias de FR-063; faz passar T126
- [ ] T132 [P] [US2] Criar `apps/api/src/importacao/base/relatorio/limpeza-descartadas.ts` _(NOVO)_ e agendá-la ao subir a API e a cada dia, com o relógio injetado; faz passar T127

### Fim da fatia 7

- [ ] T133 [US2] Verificação da fatia 7: `npm run build`; suíte completa com `node scripts/executar-testes.cjs --exclude "tests/visual/**"`, um processo por vez; `npm run lint`, `npm run formatar:conferir` e `npm run typecheck`; nenhuma entrada nova em `eslint-suppressions.json`; `tests/modelos-oficiais.test.ts` verde
- [ ] T134 [US2] Abrir o PR da fatia 7, com os testes escritos antes do código e `CHANGELOG.md` atualizado; nenhum dado pessoal, segredo ou detalhe da Produção; CI verde em Linux e Windows
- [ ] T135 [US2] **Pausa**: pedir e aguardar a confirmação explícita do responsável antes do merge. Só com ela: merge na `main`, atualização da Produção pelo procedimento normal (importação desligada) e tag e release com notas sem dado pessoal nem detalhe da Produção

**Checkpoint fatia 7**: relatório completo pela API, com a causa raiz e sem dado sensível.

---

## Phase 9: Fatia 8 — Área Dados na web; correspondências e marcações (US7; também US1, US2, US3 e US8)

**Cobre**: FR-019 (registro das marcações), FR-039 (tela), FR-056 a FR-061; US1 cenas 3, 4 e 5; US3 cena 1; US7; US8 cena 2; SC-008, SC-009 (tela); research R16 e R19; [contracts/rotas-web.md](contracts/rotas-web.md), [contracts/correspondencias-e-marcacoes.md](contracts/correspondencias-e-marcacoes.md), importacoes-api.md §8.

**Goal**: `apps/web/src/dados/` (Importar planilhas, Importações realizadas, Pendências para a área, Atualização automática); rotas de correspondências, marcações e pendências da área; modelos fictícios das 18 planilhas; saída de `apps/web/src/transferencia/`.

**Teste independente**: com uma carga sintética que rejeita linhas de um código de afastamento sem correspondência, ver a pendência, registrar a correspondência pela tela, reenviar e ver as linhas entrarem; contar até 5 cliques para importar e até 2 para chegar à linha de um problema.

### Testes da fatia 8 (escrever primeiro; devem falhar)

- [ ] T136 [P] [US7] Criar `tests/importacao-base-correspondencias.test.ts` _(NOVO)_: `POST /admin/correspondencias` grava uma versão nova completa e imutável, com referência de 3 a 200 caracteres e de 1 a 200 itens sem código repetido; valor fora dos tipos atuais → 400 (FR-015); 201 com a versão; `GET /admin/correspondencias?tipo=` devolve a vigente e as anteriores; auditoria `correspondencia_registrada` (US7 cena 4; FR-059); `GET /admin/eventos?semMarcacao=` com `linhasAfetadas`; `PUT /admin/eventos/{codEvento}/marcacao` encerra a vigente (`substituida_em`) e grava a nova com quem e quando (US7 cena 2; FR-019), 404 para evento que nenhuma carga gravou, auditoria `evento_marcado`; `GET /admin/importacoes/pendencias-area` com códigos sem correspondência, eventos sem marcação e marcações divergentes (FR-058); Teste independente da US7 pela API: pendência → correspondência registrada → reenvio → linhas entram e a carga grava a versão nova; analista e coordenador 403
- [ ] T137 [P] [US1] Criar `tests/importacao-base-modelos.test.ts` _(NOVO)_: `GET /admin/importacoes/modelos/{planilha}.csv` e `modelos/{grupo}.zip` têm o cabeçalho do dicionário e só linhas fictícias geradas por `scripts/gerar-modelos-importacao.cjs` (FR-057); planilha ou grupo fora da lista → 404; sem auditoria
- [ ] T138 [P] [US1] Criar `tests/interface-dados-importar.test.ts` _(NOVO; Playwright, API simulada, dados fictícios)_: passo 1 com os 4 cartões, os arquivos, as colunas obrigatórias e "Baixar modelo" (US1 cena 5; FR-056); campo "Data de corte"; envio; passo 2 com os arquivos reconhecidos e o progresso por planilha (US1 cena 1); fechar a tela e voltar pela rota com `carga` reabre o passo com o progresso (US1 cena 4); ao fim, resumo em frases e totais por planilha (US1 cena 3; FR-039); "Cancelar conferência"; "Gravar" abre um diálogo próprio com os totais a incluir, alterar, rejeitadas e removidas, e Esc fecha sem gravar (US3 cena 1; FR-041); progresso da gravação por planilha e lote, lido a cada 5 s só com a carga ativa e a aba visível (SC-009); importar em até 5 cliques (SC-008); sem a liberação, "A importação da base ainda não foi liberada"; sem o bloco, "não configurada"
- [ ] T139 [P] [US7] Criar `tests/interface-dados-importacoes.test.ts` _(NOVO)_: lista com canal, situação no feminino, responsável, data, totais e problemas na linha (US7 cena 1; FR-058); "Desfazer" só onde `podeDesfazer`, com diálogo que pede o motivo e mostra os conflitos da recusa; detalhe com as abas Resumo (frases, totais, por regra), Problemas (filtros por planilha, regra e efeito, CSV), Causas (uma vez cada, cascata por planilha) e Versões (canal, modo, responsável, data de corte, resumo do pacote, versões do de-para, do catálogo e das correspondências; US7 cena 5); da lista à planilha e à linha de um problema em até 2 cliques (SC-008); aba Pendências com "Registrar nova versão" e "Marcar", com a referência da aprovação
- [ ] T140 [P] [US8] Criar `tests/interface-dados-atualizacao.test.ts` _(NOVO)_: situação em frases e "Atualizar agora"; sem configuração, frase explicativa, link "Importar planilhas" e a instrução técnica recolhida em "Para a equipe de TI" (US8 cena 2; FR-060)
- [ ] T141 [P] [US7] Em `tests/rotas-web.test.ts` e `tests/lgpd-navegador.test.ts`: rotas e títulos de [contracts/rotas-web.md](contracts/rotas-web.md) §1, só com UUID, planilha, regra, efeito e aba na URL; analista e coordenador veem "Sem acesso" (US7 cena 6); nenhum CPF, nome, matrícula ou data de corte em URL, título ou armazenamento do navegador; textos pelo glossário da spec 002 (FR-061)
- [ ] T142 [P] [US7] Criar `tests/visual/cenarios-dados.ts` e `tests/visual/fixtures-dados.ts` _(NOVOS)_ e registrá-los em `tests/visual/cenarios.ts`: cada tela nova em 1366x768, 1024x768 e zoom de 150% e 200%; os cenários `importacao`, `importacao-cargas` e `sincronizacao` de `tests/visual/cenarios-dtc-admin.ts` passam a apontar as telas novas; todos os demais cenários continuam iguais à linha de base

### Implementação da fatia 8

- [ ] T143 [US7] Criar `packages/contratos/src/importacao-base/correspondencias.ts` e `apps/api/src/importacao/base/correspondencias/` _(NOVOS)_ com as rotas de [contracts/correspondencias-e-marcacoes.md](contracts/correspondencias-e-marcacoes.md) §2–§5, a recusa de valor fora dos tipos atuais e as auditorias; faz passar T136
- [ ] T144 [P] [US1] Atualizar `scripts/gerar-modelos-importacao.cjs` para gerar no build os modelos das 18 planilhas a partir de `planilhas.ts`, com dados fictícios, e acrescentar a rota `GET /admin/importacoes/modelos/...`; faz passar T137
- [ ] T145 [P] [US7] Reescrever `apps/web/src/infraestrutura/importacao.api.ts` para as rotas `/admin/importacoes`, `/admin/correspondencias`, `/admin/eventos` e `pendencias-area`, com os schemas de `@sisdoc/contratos`
- [ ] T146 [US1] Criar `apps/web/src/dados/importar/` _(NOVO)_: assistente em 3 passos (cartões, envio em fluxo, progresso, resumo, diálogo de gravação, cancelar), com o passo e a carga na rota; faz passar T138
- [ ] T147 [US7] Criar `apps/web/src/dados/importacoes/` _(NOVO)_: lista, detalhe com as quatro abas, problemas, causas, versões, pendências, diálogo de desfazer e `resumo-carga.ts` (frases a partir das contagens); faz passar T139
- [ ] T148 [P] [US8] Criar `apps/web/src/dados/atualizacao/` _(NOVO)_ a partir de `apps/web/src/transferencia/atualizacao/`, com a situação em frases e o estado "não configurada"; faz passar T140
- [ ] T149 [US7] Em `apps/web/src/aplicacao/rotas.ts`, `telas-rota.ts`, `titulos-rota.ts` e `permissoes-rota.ts`, apontar as rotas da área Dados para `apps/web/src/dados/` com os parâmetros do contrato; faz passar T141
- [ ] T150 [US7] Remover `apps/web/src/transferencia/` e substituir `tests/interface-cargas.test.ts` e `tests/referencias-transferencia*.test.ts` pela cobertura equivalente nos testes `tests/interface-dados-*.test.ts`, listando no PR cada caso antigo e o caso novo que o cobre (sem perder caso)
- [ ] T151 [US7] Rodar `npm run test:visual`, revisar as capturas e regerar `tests/visual/baseline.json` **só** para as telas novas e para os três cenários trocados de T142; qualquer outra diferença é defeito a corrigir, não linha de base nova; faz passar T142

### Fim da fatia 8

- [ ] T152 [US7] Verificação da fatia 8: `npm run build`; suíte completa com `node scripts/executar-testes.cjs --exclude "tests/visual/**"`, um processo por vez; `npm run lint`, `npm run formatar:conferir` e `npm run typecheck`; nenhuma entrada nova em `eslint-suppressions.json`; `tests/modelos-oficiais.test.ts` verde; auditoria visual com `npm run test:visual` passando, com as telas existentes iguais à linha de base
- [ ] T153 [US7] Abrir o PR da fatia 8, com os testes escritos antes do código, as capturas das telas novas, a tabela de cobertura de T150 e `CHANGELOG.md` atualizado; nenhum dado pessoal, segredo ou detalhe da Produção; CI verde em Linux e Windows
- [ ] T154 [US7] **Pausa**: pedir e aguardar a confirmação explícita do responsável antes do merge (ele também revisa as capturas das telas novas). Só com ela: merge na `main`, atualização da Produção pelo procedimento normal (importação desligada) e tag e release com notas sem dado pessoal nem detalhe da Produção

**Checkpoint fatia 8**: a área Dados da spec 002 (US7) funciona de ponta a ponta para o admin.

---

## Phase 10: Fatia 9 — Canal API e retirada do pacote de 6 tabelas e do pull antigo (US8)

**Cobre**: FR-052 a FR-055, FR-060; SC-010; research R18; decisões D5 e D9; [contracts/api-siarh.md](contracts/api-siarh.md).

**Goal**: cliente do manifesto e dos arquivos; execução agendada e manual pela mesma conferência; atalho do pacote idêntico; disjuntor e situação; retirada do pacote de 6 tabelas, do pull por pessoa, do leitor XLSX da importação e da CLI antiga, com a cobertura equivalente na base; `limitePagina` aceito e ignorado; documentos.

**Teste independente**: servir a mesma massa sintética pela API simulada e por ZIP e comparar relatório e contagens: iguais, com a carga do canal `api`.

### Testes da fatia 9 (escrever primeiro; devem falhar)

- [ ] T155 [US8] Criar `tests/apoio/api-siarh-simulada.ts` _(NOVO)_: serve `GET /v1/base/manifesto` e `GET /v1/base/arquivos/{nome}` a partir de uma pasta temporária gerada pelo teste, com falhas programáveis (5xx, 429 com `Retry-After`, 401, resposta fora do contrato, tempo sem dados)
- [ ] T156 [P] [US8] Criar `tests/importacao-base-api.test.ts` _(NOVO)_: a mesma massa pela API simulada e por ZIP gera o mesmo relatório e as mesmas contagens, e a carga é `api` (US8 cena 1; SC-010; FR-052); manifesto obrigatório no canal; linhas ou SHA-256 diferentes do manifesto recusam (P5); até 3 repetições por arquivo em falha de rede, tempo limite, 5xx e 429 (com `Retry-After` até 60 s), e nenhuma em 401, 403 ou resposta fora do contrato; pacote idêntico, com as mesmas versões e sem carga posterior, termina "sem mudanças" sem baixar nenhum arquivo, e com uma versão nova de correspondência baixa e confere (R18); com mudanças, grava sem o diálogo, em lotes, como canal `api`; sem nada a incluir ou alterar, mesmo com avisos repetidos, não grava carga (D5; FR-054); com outra carga ativa, não começa e registra "não começou: carga em andamento" (US8 cena 3; FR-046); 5 falhas seguidas suspendem, e o pedido manual recebe 409 com o horário de liberação
- [ ] T157 [P] [US8] Reescrever `tests/sincronizacao.test.ts` e `tests/sincronizacao-configuracao.test.ts` para o canal novo: `GET /sincronizacao/situacao` para todos os perfis, com `motivoNaoIniciada`; `POST /admin/sincronizacoes` com `{}` (sem o campo `tipo`); configuração com `limitePagina` continua válida e o campo é ignorado; `horarios` aceito (D9); auditoria `atualizacao_solicitada`, `atualizacao_concluida` e `atualizacao_falhou` sem dado pessoal; o aviso de dados possivelmente desatualizados continua (FR-054)
- [ ] T158 [P] [US8] Estender `tests/interface-dados-atualizacao.test.ts`: a frase "não começou: carga em andamento", a suspensão depois de falhas e "Atualizar agora" sem escolha de tipo
- [ ] T159 [P] [US8] Em `tests/modulos-api.test.ts`, provar que `/admin/cargas` e o pull por pessoa não existem mais (404) e que as rotas novas existem
- [ ] T160 [US8] Antes de retirar, listar no PR cada caso de `tests/importacao.test.ts`, `tests/importacao-falhas.test.ts`, `tests/importacao-motor.test.ts`, `tests/importacao-volume.test.ts`, `tests/mapeamento-sincronizacao.test.ts`, `tests/leitura-planilhas*.test.ts` e `tests/recursos-cli.test.ts` e o teste novo da base que o cobre; caso sem equivalente ganha teste novo antes da retirada

### Implementação da fatia 9

- [ ] T161 [P] [US8] Em `packages/contratos/src/sincronizacao.ts` e `packages/contratos/src/configuracao.ts`: `limitePagina` aceito e ignorado, `tipo` fora do pedido manual, `motivoNaoIniciada` na situação, `horarios` e o padrão de `timeoutMs` de [contracts/api-siarh.md](contracts/api-siarh.md) §3
- [ ] T162 [US8] Reescrever `apps/api/src/sincronizacao/cliente-api.ts` para o manifesto e o download dos arquivos em fluxo para o diretório de pacotes, com as repetições do contrato, e criar a implementação API de `apps/api/src/importacao/base/leitura/fonte-pacote.ts`
- [ ] T163 [US8] Em `apps/api/src/sincronizacao/execucao-pull.ts`, `agenda-pull.ts`, `situacao-pull.ts` e `estado-pull.ts`, executar pela mesma conferência e gravação da base: exclusividade, atalho do pacote idêntico, gravação sem confirmação com mudanças, nada gravado sem mudanças (D5), horário diário (D9), disjuntor e `motivoNaoIniciada` sobre `importacao.pull_estado`; faz passar T156 e T157
- [ ] T164 [P] [US8] Em `apps/web/src/dados/atualizacao/`, mostrar `motivoNaoIniciada` e a suspensão em frases e tirar a escolha de tipo de "Atualizar agora"; faz passar T158
- [ ] T165 [US8] Retirar o pacote de 6 tabelas: as rotas `/admin/cargas` e os arquivos de `apps/api/src/importacao/` fora de `base/` (pacote, planilhas, carga e desfazer antigos), mantendo `importacao.module.ts` só com a base; e os contratos de `packages/contratos/src/` que ficarem sem uso (`carga.ts`, `rotulos-carga.ts`), conferido por busca de uso (FR-055)
- [ ] T166 [P] [US8] Retirar o pull por pessoa: `apps/api/src/sincronizacao/mapeamento-sincronizacao.ts`, `item-pull.ts` e o que só eles usam, conferido por busca de uso (FR-053)
- [ ] T167 [P] [US8] Retirar a CLI antiga (`apps/api/src/importacao/importacao.cli.ts`, `argumentos-cli.ts`, `recursos-cli.ts` e o script `importacao` do `package.json`) e o leitor XLSX da importação (`apps/api/src/arquivos/xlsx-leitura.ts` e o que só ele usa). Se `apps/api/src/arquivos/csv.ts` e `zip-leitura.ts` ficarem sem uso, retirá-los e fazer a propriedade de T034 comparar com um oráculo mínimo em `tests/apoio/` (cópia do analisador atual), sem perder casos
- [ ] T168 [US8] Retirar os testes listados em T160 e os auxiliares de `tests/apoio/` usados só por eles, depois de conferir que a cobertura equivalente está verde
- [ ] T169 [P] [US8] Atualizar `docs/DADOS_E_IMPORTACAO.md`, `docs/ARQUITETURA.md` e `docs/INSTALACAO.md` (§11, bloco `sincronizacao`: `horarios`, `limitePagina` ignorado; bloco `importacao`) e marcar `specs/000-baseline/contracts/api-pull.md` e `specs/000-baseline/contracts/layout-carga.md` como substituídos por esta spec

### Fim da fatia 9

- [ ] T170 [US8] Verificação da fatia 9: `npm run build`; suíte completa com `node scripts/executar-testes.cjs --exclude "tests/visual/**"`, um processo por vez; `npm run lint`, `npm run formatar:conferir` e `npm run typecheck`; nenhuma entrada nova em `eslint-suppressions.json`; `tests/modelos-oficiais.test.ts` verde; auditoria visual com `npm run test:visual` (a tela de atualização com a frase nova é o único cenário que pode mudar; revisar e regerar só ele)
- [ ] T171 [US8] Abrir o PR da fatia 9, com os testes escritos antes do código, a tabela de cobertura de T160 e `CHANGELOG.md` atualizado; nenhum dado pessoal, segredo ou detalhe da Produção; CI verde em Linux e Windows
- [ ] T172 [US8] **Pausa**: pedir e aguardar a confirmação explícita do responsável antes do merge. Só com ela: merge na `main`, atualização da Produção pelo procedimento normal (a configuração atual, com `limitePagina`, continua válida; importação desligada) e tag e release com notas sem dado pessoal nem detalhe da Produção

**Checkpoint fatia 9**: importação única; o pacote de 6 tabelas e o pull antigo não existem mais.

---

## Phase 11: Fatia 10 — Aceite com a base fictícia, metas e ativação das regras (todas as histórias)

**Cobre**: SC-001 a SC-012; FR-068; research R20 a R22; [quickstart.md](quickstart.md) §9 a §11; decisões D2 e D8.

**Goal**: montador do pacote único da base fictícia, teste de aceite, medidor de disponibilidade e métricas da CLI; aceite e metas na máquina separada; ajustes de desempenho sem mudar o esquema; `ativacao-regras.md` com o teste de cada regra contra a amostra real; liberação na Produção só com a confirmação do responsável.

**Teste independente**: na máquina separada, o aceite da base limpa, da suja e do reenvio passa com as contagens do SC-001 ao SC-003 e do SC-011; as metas do SC-004 ao SC-009 ficam dentro dos limites; cada regra do catálogo tem o resultado registrado contra a amostra real.

### Testes da fatia 10 (escrever primeiro; devem falhar)

- [ ] T173 [P] [US1] Criar `tests/montar-pacote-base-ficticia.test.ts` _(NOVO)_, com 7 ZIPs sintéticos gerados pelo teste: `scripts/montar-pacote-base-ficticia.cjs` produz um ZIP único com as 18 planilhas; recusa destino dentro do checkout (dispara) e aceita fora (não dispara); recusa ZIPs de origem com a mesma planilha duas vezes; não imprime conteúdo de linha
- [ ] T174 [US2] Criar `tests/aceite-base-ficticia.test.ts` _(NOVO)_: pula sem `SISDOC_BASE_FICTICIA_LIMPA`, `SISDOC_BASE_FICTICIA_SUJA` e `SISDOC_BASE_FICTICIA_GABARITO` (no CI, só pula); recusa caminho dentro do checkout; sobe banco descartável e registra as correspondências de teste X3–X6 e as marcações; **SC-001** (limpa, banco vazio: zero rejeições, normalizações e divergentes; avisos só X1 com 28 eventos e os DIV de `docs/BASE_FICTICIA.md` §5, cada um pela regra indicada; N37 fora); **SC-002** (suja, banco vazio: 100% dos 47.335 erros injetados detectados pela regra do tipo e no campo certo; toda outra marcação é cascata atribuída à causa raiz, aviso DIV conhecido ou vítima de chave alterada atribuída pelo `valor_original` do gabarito — as 4.881 da medição de 11/12/2026, [medicao-regras-cr.md](medicao-regras-cr.md), decisão 3 —; nenhuma marcação sem causa; contagens das regras C e R comparadas com as da medição); **SC-003** (reenvio da limpa: 100% `inalterada` e nenhuma carga gravada); **SC-011** (varredura da API, do CSV, dos logs e da auditoria com os valores sensíveis das duas bases). A saída imprime **só contagens**
- [ ] T175 [P] [US3] Criar `tests/medir-disponibilidade.test.ts` _(NOVO)_: `scripts/medir-disponibilidade.cjs` contra um serviço descartável faz busca e ficha com N operadores virtuais em intervalos aleatórios, calcula o percentil 95 e os erros, grava um JSON só com números e não imprime nem grava os termos de busca (R20)
- [ ] T176 [P] [US3] Estender `tests/importacao-base-cli.test.ts`: `--metricas <json>` grava duração por fase, pico de memória residente e de heap com amostras a cada 5 s, intervalo máximo do progresso, total e duração máxima dos lotes e contagens por planilha e por regra, sem dado pessoal ([contracts/cli-importacao-base.md](contracts/cli-importacao-base.md) §2); caminho dentro do repositório é recusado

### Implementação da fatia 10

- [ ] T177 [P] [US1] Criar `scripts/montar-pacote-base-ficticia.cjs` _(NOVO)_: reúne os 7 ZIPs da base fictícia num pacote único por base (limpa e suja), fora do repositório, recusando destino dentro do checkout; faz passar T173
- [ ] T178 [P] [US3] Criar `scripts/medir-disponibilidade.cjs` _(NOVO)_: operadores virtuais (padrão 10), termos sorteados do próprio banco de teste e nunca impressos, percentil 95 e erros num JSON fora do repositório; faz passar T175
- [ ] T179 [US3] Acrescentar `--metricas` em `apps/api/src/importacao/base/importacao-base.cli.ts`, com a amostragem de memória enviada pelo processo filho; faz passar T176
- [ ] T180 [P] [US1] Criar `specs/003-importacao-base-18/ativacao-regras.md` _(NOVO)_ com uma linha por regra do catálogo v1 (regra, data, linhas da amostra, marcações, conclusão), todas pendentes; o arquivo nunca recebe valor de campo nem linha da amostra

### Aceite, metas e ativação (máquina separada, D2; nunca a Produção)

- [ ] T181 [US2] Na máquina separada, montar os pacotes com T177 e rodar `tests/aceite-base-ficticia.test.ts` com as três variáveis apontando para a base **fora do repositório**: base limpa, base suja (com a atribuição das 4.881 vítimas de chave alterada pelo gabarito) e reenvio. Registrar no PR só as contagens. Falha: procurar a causa, corrigir com teste sintético que reproduza o caso e repetir, sem afrouxar o critério
- [ ] T182 [US3] Na máquina separada, com `importacao.ambiente = "teste"`, medir pelo [quickstart.md](quickstart.md) §10, com `--metricas` e `scripts/medir-disponibilidade.cjs` durante cada tarefa: SC-004 (conferir ≤ 2 h, gravar ≤ 4 h, processo filho ≤ 768 MB), SC-005 (95% das buscas e fichas ≤ 3 s, sem erro, durante conferir, gravar e desfazer), SC-006 (cancelar no financeiro para em ≤ 1 min; retomada igual à gravação sem interrupção), SC-007 (desfazer ≤ 4 h; contagens e resumo de conteúdo iguais aos de antes) e SC-009 (progresso ≤ 30 s). Arquivos de métricas fora do repositório; no PR, só os números
- [ ] T183 [US3] Aplicar os ajustes de desempenho que T182 pedir, sem mudar o esquema: tamanho dos lotes, `pausaEntreLotesMs`, `work_mem` e `maintenance_work_mem` da sessão do filho; repetir a medição. Se a meta só couber com índice, partição ou tabela nova, parar e pedir decisão ao responsável (mudança de esquema, nova troca)
- [ ] T184 [US1] Testar cada regra do catálogo contra a **amostra real** fornecida pela área (tratada como dado pessoal, fora do repositório, apontada por variável de ambiente), na máquina separada, e registrar em `specs/003-importacao-base-18/ativacao-regras.md` só regra, data, linhas da amostra, marcações e conclusão (SC-012; FR-068; gate da constituição). Regra que falhar volta para revisão da spec: parar e relatar ao responsável, sem ajustar a regra por conta própria
- [ ] T185 [US1] Escrever no PR da fatia 10 o relatório de aceite só com números: SC-001 a SC-012, cada um com o limite, o medido e o resultado, e a situação de `ativacao-regras.md`

### Fim da fatia 10

- [ ] T186 [US1] Verificação da fatia 10: `npm run build`; suíte completa com `node scripts/executar-testes.cjs --exclude "tests/visual/**"`, um processo por vez; `npm run lint`, `npm run formatar:conferir` e `npm run typecheck`; nenhuma entrada nova em `eslint-suppressions.json`; `tests/modelos-oficiais.test.ts` verde; conferir que nenhum arquivo da base fictícia, da amostra real ou de métricas entrou no repositório (`git status` e busca pelos nomes)
- [ ] T187 [US1] Abrir o PR da fatia 10, com os testes escritos antes do código, o relatório de T185 e `CHANGELOG.md` atualizado; nenhum dado pessoal, segredo ou detalhe da Produção; CI verde em Linux e Windows
- [ ] T188 [US1] **Pausa**: pedir e aguardar a confirmação explícita do responsável antes do merge. Só com ela: merge na `main`, atualização da Produção pelo procedimento normal **com a importação ainda desligada** e tag e release com notas sem dado pessoal nem detalhe da Produção
- [ ] T189 [US1] **Produção — liberação (D8)**: só depois de `ativacao-regras.md` completo (SC-012) e com a **confirmação explícita do responsável na hora**, acrescentar o bloco `importacao` com `base18Liberada: true` na configuração da Produção, reiniciar pelo procedimento normal e conferir o health. Sem a confirmação, a chave fica desligada
- [ ] T190 [US3] **Produção — primeira carga real**: escrita no banco da Produção, só com a **confirmação explícita do responsável na hora**: conferir que não há carga ativa, que o núcleo não tem registros do pacote de 6 tabelas (D11) e que o backup do dia existe; enviar e conferir; mostrar ao responsável o relatório (só números); gravar só com nova confirmação dele; acompanhar até `gravada` e registrar o resultado nas notas, só com números

**Checkpoint fatia 10**: aceite e metas cumpridos; regras ativadas com registro; liberação decidida pelo responsável.

---

## Phase 12: Polish & Cross-Cutting Concerns

**Purpose**: documentação final, consistência entre artefatos e revisão das obrigações da constituição.

- [ ] T191 [P] Atualizar `docs/OPERACAO.md` com a operação da importação da base (envio, conferência, gravação, cancelamento, desfazer, retenção, CLI `importacao-base`, falhas comuns) e `docs/ROADMAP.md` (frente E concluída), sem endereço, caminho do servidor ou dado pessoal
- [ ] T192 Rodar os roteiros §1 a §8 de [quickstart.md](quickstart.md) num só ciclo, um processo por vez, e corrigir o que divergir do texto (no código ou no quickstart, conforme o caso)
- [ ] T193 [P] Rodar `/speckit-analyze` sobre spec, plano e tarefas e resolver as inconsistências que ele apontar
- [ ] T194 [P] Conferir Q1 a Q13 em `apps/api/src/importacao/base/`, `apps/web/src/dados/` e nos testes novos: arquivos até 300 linhas, funções até 60, nenhum nome genérico, logs só com identificadores e `eslint-suppressions.json` sem entrada nova desde a fatia 1
- [ ] T195 [P] Revisão LGPD final (princípio VII): nenhum campo sensível em URL, título, armazenamento do navegador, log, auditoria, CSV ou ocorrência; pacote e preparo vazios fora de uma conferência ou gravação; base fictícia e amostra real fora do repositório
- [ ] T196 Conferir as tarefas exigidas pela constituição: dicionário atualizado (T021), cada regra testada contra amostra real antes da ativação (T184), divergências registradas como ocorrência sem corrigir o dado (aviso, divergente, removida; princípio II), acesso mínimo aos dados pessoais (T195). Documento novo ou alterado conferido contra dossiê real: não se aplica (nenhum modelo muda; o PDF fica idêntico)

---

## Dependencies & Execution Order

### Dependências entre fatias

- **Setup (Fase 1)**: sem dependência.
- **Fatia 1 (Fase 2)**: depende do Setup. **Bloqueia todas as demais**: é a única com mudança de esquema (R15), e a Produção a recebe por `recriar-banco` antes de qualquer carga real (D1).
- **Fatia 2**: depende da 1 (esquema, `planilhas.ts`, catálogo). Decisões D7, D8 e D11 aplicadas.
- **Fatia 3**: depende da 2 (preparo carregado, orquestrador, processo filho).
- **Fatia 4**: depende da 3 (estado das linhas, cascata, "linha rejeitada" para a regra da linha que falta). D10 aplicada.
- **Fatia 5**: depende da 4 (conferência completa antes de comparar e gravar). D2, D3 e D4 decididas antes dela.
- **Fatia 6**: depende da 5 (`carga_inclusao_id` e imagens anteriores gravadas).
- **Fatia 7**: depende da 3 (ocorrências e cascata gravadas) e da 5 (contagens da comparação no detalhe). Pode ser desenvolvida em paralelo com a 6, mas o merge segue a ordem do plano. D6 aplicada.
- **Fatia 8**: depende da 5, da 6 e da 7 (as telas chamam gravar, desfazer e o relatório). As rotas de correspondências e marcações nascem nela.
- **Fatia 9**: depende da 5 (gravação) e da 8 (tela de atualização e saída de `transferencia/`; a retirada do pacote de 6 tabelas só acontece depois que a tela nova existe). D5 e D9 aplicadas.
- **Fatia 10**: depende de todas. Liberação e primeira carga real dependem do SC-012 e da confirmação do responsável.
- **Polish (Fase 12)**: depende da fatia 10.

### Dentro de cada fatia

- Testes escritos e falhando antes da implementação (Q7).
- Contratos (`packages/contratos`) antes da API; API antes da web.
- Tarefas que editam o mesmo arquivo (por exemplo, `esquema.sql` na fatia 1 e `orquestrador-importacao.ts` nas fatias 3 e 4) ficam em sequência.
- Verificação → PR com CI verde → pausa para a confirmação do responsável → merge. Na fatia 1, depois do merge, a troca por `recriar-banco`, com confirmação própria.

### Paralelismo

- Tarefas `[P]` de uma fatia podem rodar juntas (arquivos diferentes, sem dependência pendente).
- Os testes de uma fatia marcados `[P]` podem ser escritos ao mesmo tempo; a execução da suíte completa é sempre **um processo por vez**.
- Entre fatias, o único paralelismo real é a fatia 7 com a 6, em branches separados.

---

## Parallel Example: fatia 1

```bash
# Testes, juntos, depois de T004:
Task: "T005 tests/esquema-importacao-base.test.ts"
Task: "T006 tests/importacao-base-depara.test.ts"
Task: "T007 tests/importacao-base-versoes.test.ts"
Task: "T008 tests/importacao-base-catalogo.test.ts"
Task: "T010 tests/servidores-matricula-siarh.test.ts"
# Depois de planilhas.ts (T013):
Task: "T014 packages/contratos/src/importacao-base/depara.ts"
Task: "T015 packages/contratos/src/importacao-base/catalogo-regras.ts"
Task: "T023 apps/api/src/servidores/busca-servidores.ts e detalhe-servidor.ts"
```

## Parallel Example: fatia 2

```bash
Task: "T033 tests/importacao-base-zip-fluxo.test.ts"
Task: "T034 tests/importacao-base-csv-fluxo.test.ts"
Task: "T035 tests/importacao-base-pacote.test.ts"
Task: "T036 tests/importacao-base-recebimento.test.ts"
# Implementação independente:
Task: "T045 leitura/zip-fluxo.ts"
Task: "T046 leitura/csv-fluxo.ts"
Task: "T048 preparo/escritor-preparo.ts"
Task: "T042 bloco importacao"
```

## Parallel Example: fatia 3

```bash
Task: "T056 tests/importacao-base-regras-linha-*.test.ts"
Task: "T057 tests/importacao-base-normalizacao.test.ts"
Task: "T058 tests/importacao-base-regras-chaves.test.ts"
Task: "T059 tests/importacao-base-integridade.test.ts"
Task: "T061 tests/importacao-base-regras-area.test.ts"
# Regras em pastas separadas:
Task: "T068 regras/chaves/"
Task: "T069 regras/integridade/"
Task: "T071 regras/area/"
```

## Parallel Example: fatia 4

```bash
Task: "T077 tests/importacao-base-coerencia-vinculo.test.ts"
Task: "T078 tests/importacao-base-coerencia-avaliacao.test.ts"
Task: "T080 tests/importacao-base-recalculo.test.ts"
# Depois de T083:
Task: "T084 regras/coerencia/"
Task: "T085 regras/recalculo/"
Task: "T086 regras/area/ (X1, X2, N37)"
```

## Parallel Example: fatia 5

```bash
Task: "T091 tests/importacao-base-comparacao.test.ts"
Task: "T094 tests/importacao-base-gravacao-historicos.test.ts"
Task: "T097 tests/importacao-base-cancelamento.test.ts"
Task: "T096 tests/preconferencia-dof.test.ts e tests/dtc-aviso-carga.test.ts"
Task: "T099 tests/dtc-comissao-sem-valor.test.ts"
# Implementação em áreas separadas:
Task: "T103 gravacao/nucleo/"
Task: "T106 documentos/preconferencia.ts"
Task: "T107 packages/calculo/src/adaptador-dtc.ts"
```

## Parallel Example: fatias 6 e 7

```bash
# Fatia 6:
Task: "T116 desfazer/remocao-inclusoes.ts"
Task: "T117 desfazer/restauracao-alterados.ts"
# Fatia 7:
Task: "T123 tests/importacao-base-relatorio.test.ts"
Task: "T124 tests/importacao-base-relatorio-csv.test.ts"
Task: "T125 tests/importacao-base-privacidade.test.ts"
Task: "T127 tests/importacao-base-retencao.test.ts"
```

## Parallel Example: fatia 8

```bash
Task: "T138 tests/interface-dados-importar.test.ts"
Task: "T139 tests/interface-dados-importacoes.test.ts"
Task: "T140 tests/interface-dados-atualizacao.test.ts"
Task: "T136 tests/importacao-base-correspondencias.test.ts"
# Depois da API (T143) e do cliente (T145):
Task: "T148 apps/web/src/dados/atualizacao/"
Task: "T144 scripts/gerar-modelos-importacao.cjs"
```

## Parallel Example: fatias 9 e 10

```bash
# Fatia 9, depois de T160:
Task: "T166 sincronizacao/mapeamento-sincronizacao.ts e item-pull.ts"
Task: "T167 CLI antiga e leitor XLSX"
Task: "T169 docs/"
# Fatia 10:
Task: "T177 scripts/montar-pacote-base-ficticia.cjs"
Task: "T178 scripts/medir-disponibilidade.cjs"
Task: "T180 specs/003-importacao-base-18/ativacao-regras.md"
```

---

## Implementation Strategy

### MVP (fatias 1 a 5)

1. Setup e fatia 1: esquema fechado, troca na Produção por `recriar-banco` com confirmação (D1).
2. Fatias 2, 3 e 4: conferência completa (US1 e US2), sem gravar nada.
3. Fatia 5: comparação, gravação em lotes, cancelamento, retomada e reenvio (US3, US4, US6).
4. **Parar e validar**: com a API e a CLI, enviar, conferir, gravar, cancelar, retomar e reenviar um pacote sintético; o MVP cobre as três histórias P1 (US1, US2 e US3).
5. O MVP fica **inerte na Produção** (`base18Liberada` desligada) até a fatia 10: não há carga real sem o desfazer (fatia 6), o relatório consultável (fatia 7) e o SC-012.

### Entrega incremental

1. Fatia 1 → esquema na Produção, área de importação desligada.
2. Fatias 2 a 4 → conferência completa, testável pela CLI no servidor de teste.
3. Fatia 5 → gravação (MVP técnico).
4. Fatia 6 → rede de segurança: desfazer em escala (US5).
5. Fatia 7 → relatório por causa raiz pela API (US2 completa).
6. Fatia 8 → área Dados na web (US7 e a parte de tela de US1, US3 e US8); primeira entrega visível ao admin.
7. Fatia 9 → canal API (US8) e importação única (sai o pacote de 6 tabelas).
8. Fatia 10 → aceite, metas e ativação; liberação e primeira carga real só com a confirmação do responsável.

Cada fatia vai para a Produção pela atualização normal, com a importação desligada, depois da confirmação do responsável; nenhuma delas muda o esquema.

### Equipe em paralelo

Com mais de uma pessoa, depois da fatia 5: uma segue a fatia 6 e outra a fatia 7, em branches separados, com merge na ordem do plano. Dentro de cada fatia, as tarefas `[P]` se dividem por arquivo.

---

## Notes

- `[P]` = arquivo diferente, sem dependência pendente; `[USn]` liga a tarefa à história da spec.
- Confirmar que cada teste falha pelo motivo esperado antes de implementar.
- Fazer commit por tarefa ou grupo lógico, com `npm run lint` e `npm run formatar:conferir` antes de cada commit (Q12).
- As pendências externas (P1, P3 a P16, lotação, comissões, API do SIARH) seguem como dependência, conforme research R25; nenhuma tarefa decide significado de dado no lugar da área.
- As decisões marcadas "a confirmar" na spec continuam assim; mudar uma delas é revisão da spec, não tarefa nova.
