# Implementation Plan: Importação única da base de 18 tabelas do SIARH

**Branch**: `003-importacao-base-18` | **Date**: 11/12/2026 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `/specs/003-importacao-base-18/spec.md`

## Summary

Trocar a importação de 6 tabelas por uma importação única da base de 18 tabelas do SIARH, que:

- recebe um ZIP com os 18 CSV (cerca de 1,5 GB descompactados e 19,8 milhões de lançamentos na
  base limpa) pela tela, ou o mesmo conjunto pela futura API do SIARH;
- confere o pacote inteiro antes de gravar: formato, chaves, integridade, coerência e recálculo
  (etapas a a f da fonte detalhada), com a causa raiz de cada cascata;
- compara cada linha com o banco (incluir, alterar, inalterada, divergente, removida);
- grava em segundo plano, em lotes, com progresso, cancelamento e retomada;
- desfaz milhões de registros;
- guarda num núcleo ampliado os 125 campos que hoje não têm destino;
- entrega a área Dados da spec 002 (US7): assistente em 3 passos, Importações realizadas e
  Atualização automática.

Abordagem técnica ([research.md](research.md)):

- a leitura é **em fluxo**: o pacote vai do corpo da requisição para o disco; o ZIP e o CSV são
  lidos em fluxo com `node:fs` e `node:zlib`, sem dependência nova;
- a etapa (a) roda em TypeScript, linha a linha, e grava num esquema de **preparo** do PostgreSQL
  (`UNLOGGED`); as etapas (b) a (f), a cascata e a comparação com o banco são **SQL** sobre o
  preparo;
- tudo roda num **processo filho** da API, um por vez, que conversa com a API pelo banco;
- a gravação é por **lotes curtos**, cada um numa transação;
- o desfazer marca os incluídos no próprio registro e guarda a imagem cifrada só dos alterados;
- todo o esquema muda **de uma vez na fatia 1**, de forma aditiva, e vai para a Produção só pelo
  `recriar-banco`, com confirmação explícita do responsável.

## Technical Context

**Language/Version**: TypeScript 5.9 sobre Node.js 24.20.0 (`.nvmrc`).

**Primary Dependencies**:

- NestJS 12 (API), React 19 + Vite (web), Zod 4 (contratos em `packages/contratos`);
- `pg` 8, sem ORM; `node:zlib` (inflate em fluxo e CRC-32) e `node:fs` para o ZIP;
- **nenhuma dependência nova**. Se a medição da fatia 2 mostrar que o `INSERT` com `unnest` não
  cabe na meta, a troca é por `COPY` com `pg-copy-streams`, com justificativa no PR (R6).

**Storage**:

- PostgreSQL 16, esquema único `apps/api/src/esquema/esquema.sql`, sem migrações;
- núcleo ampliado (colunas novas e 13 tabelas novas), esquema `importacao` ampliado e esquema
  `preparo` com tabelas `UNLOGGED` ([data-model.md](data-model.md));
- pacote recebido em `importacao.diretorioPacotes`, fora do repositório, só durante a leitura;
- dados pessoais cifrados pela proteção de dados existente, também no preparo.

**Testing**:

- Vitest + embedded-postgres (clusters descartáveis), fast-check; Playwright para as telas e a
  auditoria visual; execução por `node scripts/executar-testes.cjs`; CI em Linux e Windows;
- CI só com dados sintéticos gerados pelos testes; volume sintético num fluxo agendado
  (`SISDOC_TESTE_VOLUME=1`); aceite com a base fictícia fora do repositório, no servidor de teste
  (R21).

**Target Platform**:

- servidor Windows (WinSW) e Linux (systemd), atrás do Caddy; o mesmo servidor roda a Produção;
- navegadores desktop a partir de 1024 px (spec 002).

**Project Type**: aplicação web (monólito modular: API + web + pacotes compartilhados).

**Performance Goals** (SC-004, SC-005, SC-007, SC-009; R20):

- conferir a base limpa em até 2 h; gravar em até 4 h; desfazer em até 4 h;
- 95% das buscas e fichas em até 3 s durante as três tarefas, no expediente;
- progresso atualizado a cada 30 s ou menos; cancelamento efetivo em até 1 min.

**Constraints**:

- processo filho com pico de memória residente até 768 MB (heap até 512 MB); nenhum ano do
  financeiro inteiro na memória;
- uma importação pesada por vez (FR-046);
- pacote até 3 GB compactado e descompactado e até 10 milhões de linhas por arquivo (padrão, a
  confirmar; FR-007, P11);
- nenhum dado pessoal em claro em ocorrência, tela, CSV, log ou auditoria (FR-065);
- nada da base fictícia ou da amostra real no repositório;
- mudança de esquema na Produção só por `recriar-banco`, com confirmação explícita;
- nenhuma regra ativa na Produção sem teste contra amostra real (FR-068);
- Q1 a Q13 em todo arquivo novo ou alterado, sem dívida nova em `eslint-suppressions.json`.

**Scale/Scope**:

- 18 planilhas, 214 campos, cerca de 28 milhões de linhas na base limpa (19,8 milhões no
  financeiro e 4,7 milhões de notas de fator);
- cerca de 110 regras no catálogo (P, G, K, N, C, R, X);
- 13 tabelas novas e cerca de 70 colunas novas no núcleo; 7 tabelas novas e 3 ampliadas em
  `importacao`; 18 tabelas de preparo;
- cerca de 20 rotas novas da API, 4 telas novas da web e cerca de 30 arquivos de teste novos.

Nenhum item ficou como NEEDS CLARIFICATION: todos estão resolvidos em [research.md](research.md)
(R1 a R24) ou são dependência externa (R25). O que só o responsável decide está em "Decisões
abertas para o responsável", no fim deste arquivo.

## Constitution Check

_GATE: Must pass before Phase 0 research. Re-check after Phase 1 design._

Fonte: `.specify/memory/constitution.md` (v2.1.0). Marque cada gate como ✅ (cumpre),
❌ (viola: justificar em _Complexity Tracking_) ou N/A (com motivo).

### Antes do desenho (gate da Fase 0)

| #   | Princípio                                          | Status  | Justificativa                                                                                                                                                                                                                                                         |
| --- | -------------------------------------------------- | ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| I   | Fonte única: o banco local                         | ✅ PASS | A importação alimenta o banco local, e os documentos continuam lendo só ele. O único campo de origem é `ato_funcional.origem`, que a própria fonte traz, gravado como veio e fora de cálculo (FR-017). A API do SIARH é só leitura e tem contrato nesta spec (FR-053) |
| II  | O sistema não corrige o dado                       | ✅ PASS | Normalização só da lista fechada (FR-024), com ocorrência e valor original. Nada é completado nem deduzido (FR-025). Divergência vira ocorrência (aviso, divergente, removida), que faz o papel da pendência até a spec 001 existir                                   |
| III | O que é calculado não se armazena                  | ✅ PASS | Valores calculados recebidos são gravados como recebidos e conferidos por recálculo (FR-030); o recalculado só aparece na ocorrência. Nada derivado pelo SisDoc vai para o núcleo                                                                                     |
| IV  | Matrícula + vínculo é a chave                      | ✅ PASS | `matricula` = `numfunc`, `numero_vinculo` = `numvinc` (FR-010); todos os históricos e as tabelas novas são por vínculo                                                                                                                                                |
| V   | O documento reflete o banco e declara seus limites | ✅ PASS | Nenhum modelo de documento muda; documento emitido e snapshot não mudam (FR-049). Gate "documento conferido contra dossiê real": N/A, nenhum modelo muda                                                                                                              |
| VI  | Dossiê físico: só referências                      | ✅ PASS | `documento_digitalizado` entra só como referência, sem imagem; `texto_ocr` não é gravado (FR-018)                                                                                                                                                                     |
| VII | Dados pessoais com acesso mínimo                   | ✅ PASS | Campo sensível omitido em ocorrência, tela, CSV, log e auditoria (FR-065); pacote apagado (FR-067); só o admin opera (FR-062)                                                                                                                                         |
| Q   | Qualidade de código (Q1 a Q13)                     | ✅ PASS | A spec exige a reescrita dentro de Q1 a Q13, sem dívida nova (Assumptions). `apps/api/src/importacao` está sem dívida desde a R9                                                                                                                                      |

**Restrições de modelagem**: ✅ a spec manda atualizar `specs/000-baseline/data-model.md` no mesmo
PR da implementação (Dados e conformidade); CPF continua só números e único; `tipo` dos
históricos não muda (FR-015); datas como DATA e valores em DECIMAL(15,2).

**Gates de fluxo**: ✅ a spec não tem `[NEEDS CLARIFICATION]`; as Clarifications de 11/12/2026
foram respondidas pelo responsável. As questões de significado de dado continuam com a área
(P5, P7, P12, P14, P15 e a lotação), como dependência, sem decisão da equipe.

### Depois do desenho (re-check da Fase 1)

| #   | Princípio                 | Status  | O que o desenho faz                                                                                                                                                                                                                                                                        |
| --- | ------------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| I   | Fonte única               | ✅ PASS | `chave_carga` é a identidade da linha do pacote (planilha + `id` ou chave natural), exigida pela FR-020; não diz de que sistema legado veio o registro e não é usada por documento. Canal `api` só lê (GET)                                                                                |
| II  | Não corrige               | ✅ PASS | Normalização na etapa (a), só da lista fechada, com ocorrência `normalizada`. A FR-021 (componente da chave preenchido depois) é identificação do registro, com aviso, não mudança de conteúdo. A divergência fica como ocorrência com referência à planilha e à linha                     |
| III | Calculado não se armazena | ✅ PASS | Recebidos marcados no dicionário e por `COMMENT ON COLUMN`; recalculado só em `carga_ocorrencia`. "Referência pendente" (K16) é calculada na leitura, não gravada. Período COMISSAO e classe do vínculo são reorganização de fatos recebidos decidida pela DI-9 e pela FR-012, não cálculo |
| IV  | Matrícula + vínculo       | ✅ PASS | Todas as tabelas novas têm FK para `(matricula, numero_vinculo)`; a matrícula do SIARH só serve para achar o vínculo                                                                                                                                                                       |
| V   | Documento                 | ✅ PASS | PDF igual para os mesmos dados (`tests/modelos-oficiais.test.ts`); aviso de carga em andamento só na pré-conferência, sem bloqueio                                                                                                                                                         |
| VI  | Dossiê                    | ✅ PASS | `nucleo.documento_referencia` sem imagem nem texto do OCR                                                                                                                                                                                                                                  |
| VII | Dados pessoais            | ✅ PASS | Preparo com os campos sensíveis cifrados e CPF por HMAC; ocorrência com valor sensível só cifrado; pacote apagado ao fim da leitura; preparo esvaziado nos momentos de FR-067; logs com campos nomeados sem valor                                                                          |
| Q   | Qualidade                 | ✅ PASS | Uma regra por arquivo, injeção do pool, relógio, logger e protetor (Q9); arquivos de até 300 linhas (Q1); testes antes do código em cada fatia (Q7); `RegistroEventos` para logs (Q13)                                                                                                     |

**Re-check pós-design**: ✅ sem violação a justificar. Os pontos que exigem atenção estão em
Riscos: a troca do esquema na Produção (decisão D1) e o valor do período COMISSAO (decisão D3).

## Project Structure

### Documentation (this feature)

```text
specs/003-importacao-base-18/
├── spec.md
├── medicao-regras-cr.md          # medição das regras C e R (11/12/2026)
├── plan.md                       # este arquivo
├── research.md                   # decisões R1–R25
├── data-model.md                 # núcleo ampliado, importacao, preparo, situações, de-para
├── quickstart.md                 # roteiros: CI, volume sintético, aceite, metas
├── contracts/
│   ├── pacote-zip.md             # formato do ZIP, manifesto, regras do pacote, limites
│   ├── importacoes-api.md        # /admin/importacoes: enviar, situação, gravar, cancelar, desfazer
│   ├── relatorio-ocorrencias.md  # ocorrências, causas raiz, CSV, privacidade
│   ├── correspondencias-e-marcacoes.md
│   ├── api-siarh.md              # canal api, atualização automática, retirada do pull
│   ├── depara-e-catalogo.md      # versões e testes de cobertura
│   ├── rotas-web.md              # área Dados
│   ├── cli-importacao-base.md    # CLI de aceite e medição
│   ├── preconferencia-aviso-carga.md
│   └── configuracao.md           # bloco importacao de aplicacao.json
├── ativacao-regras.md            # (fatia 10) teste de cada regra contra amostra real, só números
├── checklists/
└── tasks.md                      # gerado por /speckit-tasks
```

### Source Code (repository root)

```text
packages/contratos/src/importacao-base/        # NOVO
├── planilhas.ts               # 18 planilhas, campos, grupos, CAMPOS_SENSIVEIS
├── depara.ts                  # VERSAO_DEPARA e destino de cada campo
├── catalogo-regras.ts         # VERSAO_CATALOGO, regras, efeitos, "O que fazer"
├── carga-base.ts              # schemas das rotas /admin/importacoes
├── relatorio.ts               # ocorrências, causas, contagens
├── correspondencias.ts        # tipos, versões, marcações
└── manifesto.ts               # manifesto do ZIP e da API
packages/contratos/src/configuracao.ts, sincronizacao.ts   # bloco importacao; limitePagina ignorado

apps/api/src/importacao/base/                  # NOVO (a pasta importacao/ antiga sai na fatia 9)
├── recebimento/               # corpo em fluxo para o disco, SHA-256, limites, limpeza
├── leitura/                   # zip-fluxo, csv-fluxo, manifesto, regras do pacote, fonte-pacote (ZIP ou API)
├── linha/                     # etapa (a): tipos de campo, normalizações, regras G e N
├── preparo/                   # escritor em lotes (unnest), índices, estatísticas, limpeza
├── regras/                    # um arquivo por regra ou grupo: chaves/, integridade/, cascata.ts,
│                              # coerencia/ (C1–C18), recalculo/ (R1–R7, N20, N23), area/ (X1–X6, N37)
├── comparacao/                # chave, FR-021, hash_sensivel, removidas, contagens
├── gravacao/                  # lotes, núcleo por planilha, imagens anteriores, progresso
├── desfazer/                  # pré-checagem, remoção e restauração em lotes
├── relatorio/                 # consulta paginada, causas, CSV em fluxo
├── execucao/                  # processo-importacao.ts (entrada do filho), orquestrador, pulso,
│                              # cancelamento, exclusividade, recuperação ao subir
├── correspondencias/          # versões e marcações de evento
├── importacoes.controller.ts, importacoes.service.ts, importacao-base.cli.ts
apps/api/src/sincronizacao/    # cliente do manifesto e dos arquivos; execução pela mesma conferência
apps/api/src/documentos/preconferencia.ts       # aviso de carga em andamento
apps/api/src/servidores/       # matrícula do SIARH como "matrícula 2" na busca e na ficha
apps/api/src/esquema/esquema.sql               # fatia 1: todo o esquema novo

apps/web/src/dados/                            # NOVO; substitui transferencia/ (spec 002)
├── importar/                  # assistente: cartões, envio, progresso, relatório, diálogo de gravação
├── importacoes/               # lista, detalhe, problemas, causas, versões, pendências, desfazer
└── atualizacao/               # situação em frases, "Atualizar agora"

scripts/
├── gerar-modelos-importacao.cjs               # modelos fictícios das 18 planilhas
├── montar-pacote-base-ficticia.cjs            # NOVO: 7 ZIPs → 1, fora do repositório
└── medir-disponibilidade.cjs                  # NOVO: p95 de busca e ficha (SC-005)

tests/
├── apoio/base18-sintetica.ts, api-siarh-simulada.ts, ambiente-importacao-base.ts   # NOVOS
├── esquema-nucleo-ampliado.test.ts, importacao-base-*.test.ts (cerca de 25)        # NOVOS
├── interface-dados-*.test.ts                                                       # NOVOS
├── aceite-base-ficticia.test.ts                # só com as variáveis da base (fora do repositório)
└── importacao*.test.ts, mapeamento-sincronizacao.test.ts, leitura-planilhas*.test.ts  # saem na fatia 9, com a cobertura equivalente nos novos
```

**Structure Decision**: mantém o monólito modular. O código novo fica no domínio `importacao`
(Q8), na subpasta `base/`, e a pasta antiga sai na fatia 9 junto com o pacote de 6 tabelas. A web
cria `apps/web/src/dados/`, como a spec 002 previu. Nenhum pacote, serviço ou dependência nova.

## Fatias de entrega

Regras comuns a todas as fatias:

- um PR por fatia, começando pelos testes que falham (Q7);
- suíte completa, `npm run lint` e `npm run formatar:conferir` passando; CI verde em Linux e
  Windows;
- nenhuma dívida nova em `eslint-suppressions.json`;
- auditoria visual nas fatias que mexem na web, sem mudar a linha de base das telas existentes;
- as fatias desta spec **não** estão na autorização R2–R10 do `CLAUDE.md`: merge, atualização da
  Produção, `recriar-banco` e qualquer escrita no banco da Produção pedem confirmação do
  responsável.

|   # | Fatia                                                                              | Histórias                      | Exige `recriar-banco` na Produção                  |
| --: | ---------------------------------------------------------------------------------- | ------------------------------ | -------------------------------------------------- |
|   1 | Esquema fechado: núcleo ampliado, `importacao`, `preparo`; de-para e catálogo v1   | US6 (estrutura)                | **Sim** (única troca; D1)                          |
|   2 | Recebimento e leitor em fluxo; processo filho                                      | US1                            | Não                                                |
|   3 | Etapas (a), (b), (c) e (f): formato, chave, referência, cascata e correspondências | US1, US2, US7 (X3–X6)          | Não                                                |
|   4 | Etapas (d) e (e): coerência C e recálculo R                                        | US2                            | Não                                                |
|   5 | Comparação com o banco e gravação em lotes, com cancelamento e retomada            | US3, US4, US6                  | Não                                                |
|   6 | Desfazer em escala                                                                 | US5                            | Não                                                |
|   7 | Relatório por causa raiz: consulta, filtros, CSV, privacidade                      | US2, US7                       | Não                                                |
|   8 | Área Dados na web; correspondências e marcações                                    | US1, US2, US3, US7, US8 (tela) | Não                                                |
|   9 | Canal API e retirada do pacote de 6 tabelas e do pull antigo                       | US8                            | Não                                                |
|  10 | Aceite com a base fictícia, metas e ativação das regras                            | todas                          | Não (a liberação e a carga real pedem confirmação) |

### Fatia 1 — Esquema fechado, de-para e catálogo

- **Entrega**: todo o esquema de [data-model.md](data-model.md) no `esquema.sql` (colunas novas,
  13 tabelas novas, `importacao` ampliada, `preparo`, gatilho do histórico por comando, função de
  estatísticas, permissões); `specs/000-baseline/data-model.md` atualizado; `planilhas.ts`,
  `depara.ts` e `catalogo-regras.ts` versão 1 em `packages/contratos`; busca e ficha mostrando a
  matrícula do SIARH como "matrícula 2"; `docs/DADOS_SISDOC.md` com as contagens da versão 1 do
  de-para.
- **Cobre**: FR-008, FR-009, FR-010 (estrutura), FR-013 (estrutura), FR-015, FR-016, FR-017,
  FR-018, FR-019 (estrutura), FR-020, FR-032 (versão), FR-066; Dados e conformidade.
- **Testes**: `esquema-nucleo-ampliado` (tabelas, colunas, tamanhos, restrições, comentários de
  valor recebido, permissões do papel do aplicativo); `importacao-base-depara` (214 campos, um
  destino cada, destinos existentes); `importacao-base-versoes` (SHA-256 por versão); dicionário ×
  esquema; suítes atuais de DOF, DTC, ficha, importação e pull sem mudança; PDF idêntico.
- **Produção**: exige `recriar-banco` com confirmação explícita (D1). É a única fatia com
  mudança de esquema.

### Fatia 2 — Recebimento e leitor em fluxo

- **Entrega**: `POST /admin/importacoes` com corpo em fluxo para `diretorioPacotes`; leitor de ZIP
  em fluxo (ZIP64, senha, taxa, CRC-32, limites); CSV incremental com contrapressão; regras P1 a
  P5, G1, G2, G3; manifesto; data de corte; escritor do preparo com `unnest`; processo filho com
  pulso, cancelamento da conferência e recuperação ao subir; exclusividade; bloco `importacao` da
  configuração e liberação (R22); medição da vazão do preparo (decide R6).
- **Cobre**: FR-001 a FR-007, FR-022 (ordem), FR-044 (conferência), FR-046, FR-052 (fonte
  comum), FR-064 (resumo do pacote), FR-067; US1 cenas 1, 2, 4 e 6.
- **Testes**: `importacao-base-zip-fluxo`, `-csv-fluxo` (com fast-check), `-pacote`,
  `-recebimento`, `-concorrencia`; memória do filho com 200 mil linhas sintéticas.
- **Produção**: sem `recriar-banco`; código inerte com a liberação desligada.

### Fatia 3 — Formato, chaves, integridade, cascata e correspondências

- **Entrega**: etapa (a) completa (G4 a G13, N1 a N38 da etapa, normalizações, cifragem no
  preparo); etapas (b) e (c) em SQL (K1 a K25, N15); cascata com causa raiz original e
  `carga_cascata`; etapa (f) X3 a X6 por junção com as correspondências; contagens por planilha;
  ocorrências gravadas.
- **Cobre**: FR-011, FR-014, FR-020, FR-022 a FR-028, FR-035 (cascata da divergente), FR-038
  (gravação da ocorrência), FR-065 (no preparo e na ocorrência); US2 cenas 1, 2 e 4; US7 cena 3.
- **Testes**: um caso que dispara e um que não para cada regra ativa (`-regras-linha`,
  `-regras-chaves`, `-integridade`, `-cascata`), cobertura do catálogo (`-catalogo`).
- **Produção**: sem `recriar-banco`.

### Fatia 4 — Coerência e recálculo

- **Entrega**: C1 a C18, R1 a R7, N20, N23, X1, X2 e N37 condicionada, em SQL, com as leituras de
  [medicao-regras-cr.md](medicao-regras-cr.md) e a regra "linha que falta porque foi rejeitada".
- **Cobre**: FR-012 (cruzamentos C6, C6a), FR-013 (C7, C8), FR-029, FR-030, FR-031, FR-019 (X1,
  X2); US2 cenas 3 e 5.
- **Testes**: `-coerencia` e `-recalculo`, com os casos-limite de 29/02, arredondamento de R6 e R7
  e não recalculado.
- **Produção**: sem `recriar-banco`.

### Fatia 5 — Comparação, gravação em lotes, cancelamento e retomada

- **Entrega**: comparação em SQL (chave, `hash_sensivel`, FR-021, removidas, divergentes);
  gravação por planilha na ordem de carga, em lotes transacionais, com progresso e pulso; período
  COMISSAO e classe do vínculo (FR-012); histórico funcional só de três planilhas (FR-013);
  cancelamento e interrupção; conferência válida para gravar; retomada; descarte sem mudanças; aviso
  na pré-conferência (R23); medição dos lotes.
- **Cobre**: FR-012, FR-013, FR-021, FR-033, FR-034, FR-035, FR-041 a FR-046, FR-049 a FR-051;
  US3; US4; US6 cenas 1 a 5; SC-003, SC-006.
- **Testes**: `-comparacao`, `-gravacao`, `-cancelamento` (cancelamento, queda do filho, falta de
  espaço simulada), `-retomada`, `preconferencia-dof` ampliado.
- **Produção**: sem `recriar-banco`.

### Fatia 6 — Desfazer em escala

- **Entrega**: pré-checagem (retomada, carga posterior, documentos), remoção por
  `carga_inclusao_id` e restauração das imagens anteriores, em lotes, no processo filho, com
  progresso, motivo e retomada do desfazer incompleto.
- **Cobre**: FR-045 (ordem), FR-047, FR-048; US4 cena 3; US5; SC-007 (funcional).
- **Testes**: `-desfazer` (estado idêntico, por contagem e resumo de conteúdo), `-desfazer-conflitos`.
- **Produção**: sem `recriar-banco`.

### Fatia 7 — Relatório por causa raiz

- **Entrega**: rotas de ocorrências, causas, linhas da cascata e CSV em fluxo; "O que fazer" do
  catálogo; contagens por regra; limpeza das descartadas (R24); auditoria das consultas.
- **Cobre**: FR-036 a FR-040, FR-062, FR-063, FR-065; US2; SC-008 (API), SC-011 (sintético).
- **Testes**: `-relatorio`, `-privacidade` (varre API, CSV, logs e auditoria), `permissoes`.
- **Produção**: sem `recriar-banco`.

### Fatia 8 — Área Dados na web

- **Entrega**: `apps/web/src/dados/` (Importar planilhas, Importações realizadas, Pendências para a
  área, Atualização automática), rotas, títulos, diálogos, resumo em frases, modelos fictícios;
  rotas de correspondências, marcações e pendências da área; saída de `transferencia/`.
- **Cobre**: FR-019 (registro), FR-039 (tela), FR-056 a FR-061; US1 cenas 3 e 5; US3 cena 1; US7;
  US8 cena 2; SC-008, SC-009 (tela).
- **Testes**: `interface-dados-*` (com contagem de cliques), `lgpd-navegador`, `-correspondencias`,
  cenários visuais novos.
- **Produção**: sem `recriar-banco`.

### Fatia 9 — Canal API e retirada do pull antigo

- **Entrega**: cliente do manifesto e dos arquivos, execução agendada e manual pela mesma
  conferência, atalho do pacote idêntico, disjuntor e situação; retirada do pacote de 6 tabelas,
  do pull por pessoa, do leitor XLSX da importação e da CLI antiga, com os testes deles
  substituídos pela cobertura equivalente da base; `limitePagina` aceito e ignorado; documentos
  (`docs/DADOS_E_IMPORTACAO.md`, `docs/ARQUITETURA.md`, contratos da 000-baseline marcados como
  substituídos).
- **Cobre**: FR-052 a FR-055, FR-060; US8; SC-010.
- **Testes**: `-api` (API simulada × ZIP), `interface-dados-atualizacao`.
- **Produção**: sem `recriar-banco`. A configuração da Produção continua válida.

### Fatia 10 — Aceite com a base fictícia, metas e ativação

- **Entrega**: `scripts/montar-pacote-base-ficticia.cjs`, `tests/aceite-base-ficticia.test.ts`,
  `scripts/medir-disponibilidade.cjs`, `--metricas` da CLI; relatório de aceite só com números;
  ajustes de desempenho que a medição pedir (lote, índices, `pausaEntreLotesMs`), sem mudar o
  esquema; `ativacao-regras.md` com o teste de cada regra contra a amostra real (SC-012).
- **Cobre**: SC-001 a SC-012; FR-068.
- **Testes**: aceite manual no servidor de teste (quickstart, seções 9 e 10); volume sintético no
  fluxo agendado.
- **Produção**: sem `recriar-banco`. Ligar `base18Liberada` e gravar a base na Produção exigem a
  confirmação do responsável, depois do SC-012.

### Cobertura dos requisitos por fatia

| Requisitos                                                | Fatia                                             |
| --------------------------------------------------------- | ------------------------------------------------- |
| FR-001 a FR-007                                           | 2                                                 |
| FR-008 a FR-010, FR-015 a FR-018, FR-020, FR-066          | 1 (estrutura), 3 e 5 (uso)                        |
| FR-011, FR-014, FR-022 a FR-028                           | 3                                                 |
| FR-012, FR-013                                            | 4 (cruzamentos) e 5 (gravação)                    |
| FR-019                                                    | 1, 4 e 8                                          |
| FR-021, FR-033 a FR-035, FR-041 a FR-046, FR-049 a FR-051 | 5                                                 |
| FR-029 a FR-031                                           | 4                                                 |
| FR-032                                                    | 1                                                 |
| FR-036 a FR-040                                           | 3 (gravação) e 7 (consulta)                       |
| FR-047, FR-048                                            | 6                                                 |
| FR-052 a FR-055                                           | 2 (fonte comum) e 9                               |
| FR-056 a FR-061                                           | 8                                                 |
| FR-062, FR-063                                            | 2 a 9 (cada rota nasce com permissão e auditoria) |
| FR-064                                                    | 2 e 3                                             |
| FR-065                                                    | 3 e 7                                             |
| FR-067                                                    | 2 e 5                                             |
| FR-068                                                    | 10                                                |

## Metas de desempenho e medição

Detalhe em [research.md](research.md) R20 e [quickstart.md](quickstart.md), seção 10.

- **Onde**: servidor de teste com a mesma configuração da Produção, que não é o servidor da
  Produção (D2), com `importacao.ambiente = "teste"`.
- **Como**: a CLI grava as métricas (duração por fase, pico de memória, intervalo do progresso,
  duração dos lotes); `scripts/medir-disponibilidade.cjs` mede o percentil 95 da busca e da ficha
  durante cada tarefa.
- **Orçamento da conferência**: leitura e preparo até 40 min; etapas (b) a (f) até 50 min;
  comparação até 20 min.
- **Quando**: a fatia 2 mede o preparo (e decide entre `unnest` e `COPY`); a fatia 5 mede os
  lotes; a fatia 10 mede tudo com a base limpa inteira.

## Riscos

| Risco                                                                                         | Mitigação                                                                                                                                                                                         |
| --------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A troca do esquema na Produção apagar dados que já existam lá                                 | O `recriar-banco` esvazia o banco por desenho; fazer a troca antes da primeira carga real e só com a confirmação do responsável (D1). Os dados voltam pela importação da base                     |
| Descobrir na fatia 5 ou na 10 que o esquema precisa mudar (partição do financeiro, índice)    | Medir cedo: a fatia 2 mede o preparo e a 5 os lotes. Tamanho de lote, pausa e parâmetros de sessão mudam sem troca; índice ou tabela nova é mudança de esquema e pede nova troca, com confirmação |
| Conferência ou gravação deixar a busca lenta (SC-005)                                         | Processo filho com prioridade baixa e memória limitada; `work_mem` da sessão limitado; lotes curtos; `pausaEntreLotesMs`; medição com `medir-disponibilidade.cjs`                                 |
| Disco cheio no meio (preparo, núcleo e índices somam alguns GB)                               | Conferência confere o espaço livre antes de começar; falta de espaço deixa a carga `interrompida` sem lote pela metade (FR-044); o preparo é esvaziado                                            |
| Cascata enorme sem as correspondências da área (P5)                                           | Cascata compacta (R9); relatório por causa raiz; a pendência da área mostra o código e a contagem                                                                                                 |
| Atualização automática pesando 2 h a cada 12 h                                                | Atalho do pacote idêntico (R18) e horário fora do expediente (D9)                                                                                                                                 |
| Configuração existente com `limitePagina` impedir o serviço de subir                          | Campo aceito e ignorado por uma versão (R18)                                                                                                                                                      |
| Período COMISSAO sem valor quebrar a DTC Comissionado                                         | Decisão D3 antes da fatia 5; teste da DTC com período sem valor                                                                                                                                   |
| Valores sensíveis vazarem por um caminho novo (log, erro do banco, CSV)                       | Lista única de campos sensíveis; teste de varredura com as duas bases (SC-011); logs só com campos nomeados (Q13); erro do banco nunca repassado com valores                                      |
| Diferença de resultado entre Python (medição) e SQL nas regras C e R                          | Testes por regra com os casos-limite da medição; o aceite compara as contagens com as de [medicao-regras-cr.md](medicao-regras-cr.md)                                                             |
| Upload de centenas de MB cair por tempo limite                                                | Tempo de requisição ampliado só nesta rota; envio pela rede interna                                                                                                                               |
| `pg_dump` do `recriar-banco` levar dados do preparo, se rodar no meio de uma conferência      | O preparo só tem dados durante uma conferência ou gravação; a troca exige não haver carga ativa (a checagem entra no passo de verificação do `recriar-banco`)                                     |
| A matrícula 2 dos documentos continuar vazia para a base (a matrícula do SIARH é por vínculo) | Documentos não mudam nesta spec; a ficha e a busca mostram a do vínculo; o uso nos documentos fica para as specs das frentes (P10, P2)                                                            |

## Complexity Tracking

Sem violações da constituição a justificar. As escolhas que acrescentam peças (processo filho,
esquema `preparo`, coluna `chave_carga`) estão justificadas em [research.md](research.md) R1, R5 e
R10 e não violam nenhum princípio nem regra de qualidade.

## Decisões do responsável

**Decididas em 11/12/2026:** o responsável aceitou as onze recomendações abaixo (D1 a D11). D2:
as metas são medidas numa máquina separada, com a mesma configuração da Produção, providenciada
pelo responsável. D1 continua exigindo confirmação explícita na hora da troca. As marcadas
"a confirmar" seguem assim.

| #   | Decisão                                                                                                                                                                                                                                                           | Recomendação                                                                                                                                                                     | Até quando                                   |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| D1  | **Quando a Produção recebe o esquema novo.** (a) `recriar-banco` logo depois da fatia 1, e as fatias 2 a 10 vão pela atualização normal, com a importação desligada; ou (b) a Produção fica na versão atual até o fim, e uma só troca acontece depois da fatia 10 | **(a)**: uma troca, num ponto conhecido, antes de qualquer carga real; as fatias seguintes seguem o procedimento normal. Exige confirmação explícita na hora, como toda troca    | Antes do merge da fatia 1                    |
| D2  | **Servidor de teste das metas** (SC-004, SC-005, SC-007)                                                                                                                                                                                                          | Uma máquina separada com a mesma configuração da Produção (CPU, memória, disco, parâmetros do PostgreSQL). Não usar o servidor da Produção                                       | Antes da fatia 5 (primeira medição de lotes) |
| D3  | **Valor do período COMISSAO** derivado de `historico_vinculo` quando a linha da nomeação não traz `valor_salario` (campo opcional na base)                                                                                                                        | Permitir valor vazio só nesse período, com aviso na carga, e a DTC Comissionado tratar o vazio como "Não consta". Não inventar valor nem rejeitar o fato                         | Antes da fatia 5                             |
| D4  | **Secretaria e local do vínculo**: o dicionário manda `cod_unidade`/`unidade` para `codigo_orgao`/`orgao`, mas a spec diz que a base não traz órgão e que a pré-conferência da DOF fica bloqueada                                                                 | Seguir a spec: secretaria e local em colunas próprias, órgão vazio, até a pendência de lotação ser respondida. Mudar depois é só uma versão nova do de-para, sem mudar o esquema | Antes da fatia 5                             |
| D5  | **Execução da atualização automática sem mudanças, mas com os mesmos avisos** (a FR-054 diz "sem mudanças e sem ocorrências"; a FR-045 diz que o reenvio não grava carga)                                                                                         | Não gravar carga quando não há nada a incluir ou alterar, mesmo com avisos repetidos; registrar o resultado só na situação                                                       | Antes da fatia 9                             |
| D6  | **Retenção das ocorrências de conferências descartadas**                                                                                                                                                                                                          | 30 dias; metadados e contagens ficam para sempre                                                                                                                                 | Antes da fatia 7                             |
| D7  | **Limites técnicos do pacote** além da FR-007: ZIP compactado até 3 GB e taxa de compressão acima de 100:1 como "anômala"                                                                                                                                         | Adotar como padrão, a confirmar, junto com a P11                                                                                                                                 | Antes da fatia 2                             |
| D8  | **Mecanismo de liberação**: chave `importacao.base18Liberada` desligada na Produção até o SC-012                                                                                                                                                                  | Adotar; a chave é ligada pelo responsável depois do registro em `ativacao-regras.md`                                                                                             | Antes da fatia 2                             |
| D9  | **Horário padrão da atualização automática**, já que uma conferência completa leva até 2 h                                                                                                                                                                        | Um horário diário fora do expediente, em vez do intervalo de 12 h                                                                                                                | Antes da fatia 9                             |
| D10 | **Arredondamento das médias** em R6 e R7 ("arredondados para 2 casas"): metade para cima (longe do zero) ou metade para o par                                                                                                                                     | Metade para longe do zero, que é o `round` do PostgreSQL e a regra usual de nota; confirmar junto com a P7                                                                       | Antes da fatia 4                             |
| D11 | **Mistura com cargas do pacote de 6 tabelas**: a primeira carga da base recusa um núcleo que tenha registros gravados pelo pacote antigo (R15), porque as chaves dos históricos são diferentes e o SC-001 parte de banco vazio ou recriado                        | Adotar; as cargas antigas podem ser desfeitas antes, ou o banco recriado                                                                                                         | Antes da fatia 2                             |
