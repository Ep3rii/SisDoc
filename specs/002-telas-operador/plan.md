# Implementation Plan: Telas do SisDoc para a eficiência do operador

**Branch**: `002-telas-operador` | **Date**: 2026-11-27 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `/specs/002-telas-operador/spec.md`

## Summary

Reformular as telas do SisDoc conforme a [auditoria visual de 27/11/2026](../../docs/auditoria/auditoria-visual-2026-11-27.md)
e as Clarifications da spec:

- busca no cabeçalho, sem lista de pessoas sem termo, e ficha com rota e abas;
- assistente da DOF em 3 etapas, com uma gravação e no máximo um motivo;
- tela única de revisão e emissão em fila;
- DTC em tela única, com o motivo da devolução visível;
- Início com pendências por perfil;
- Documentos emitidos e auditoria com busca no servidor;
- área Dados.

As regras de negócio mudam junto:

- o admin só consulta;
- o coordenador confere, devolve e emite;
- o analista confere e emite o próprio documento, com conferência opcional e registro
  literal da conferência ("Conferida pelo autor", "Conferida por X" ou "Emitida sem
  conferência");
- a DTC ganha encaminhamento;
- o primeiro salvamento dispensa o motivo.

Abordagem técnica: [research.md](research.md). O banco não muda, com **uma exceção decidida**:
analista emitir (B1) e DTC encaminhada (B2) esbarram em duas funções de gatilho do banco
(`esquema.sql:756-758` e `:778`). Elas ficam isoladas na fatia 3, que troca essas funções no
`esquema.sql` e vai para a Produção pelo `recriar-banco`, conforme decisão do responsável de
27/11/2026 ([contracts/bloqueio-banco.md](contracts/bloqueio-banco.md)). Todas as outras fatias
vão pelo procedimento normal de atualização, sem mudança no banco (SC-010).

## Technical Context

**Language/Version**: TypeScript 5.9 sobre Node.js 24.20.0 (`.nvmrc`)

**Primary Dependencies**:

- NestJS 12 (API), React 19 + Vite (web), Zod 4 (contratos em `packages/contratos`);
- `pg` 8, sem ORM;
- pacotes internos `@sisdoc/calculo` (motor puro, inalterado; roda também no navegador para
  os totais ao vivo), `@sisdoc/templates` (inalterado: o PDF não muda) e `@sisdoc/contratos`;
- nenhuma dependência nova: sem roteador nem biblioteca de UI.

**Storage**:

- PostgreSQL 16 com o esquema único `apps/api/src/esquema/esquema.sql`, **sem mudança**,
  salvo o pacote B1/B2 da fatia 3, decidido em 27/11/2026;
- dados pessoais cifrados pela proteção de dados existente;
- no navegador, só identificadores ([data-model.md](data-model.md), seção 5).

**Testing**:

- Vitest + embedded-postgres (clusters descartáveis), fast-check;
- Playwright para as telas (`tests/interface-*.test.ts`) e para a auditoria visual
  (`tests/visual/`, 1366x768, 1024x768 e zoom de 150% e de 200%), com axe-core 4.11;
- execução por `node scripts/executar-testes.cjs`; CI em Linux e Windows.

**Target Platform**:

- servidor Windows (WinSW) e Linux (systemd), atrás do Caddy;
- navegadores desktop já suportados, a partir de 1024 px.

**Project Type**: aplicação web (monólito modular: API + web + pacotes compartilhados)

**Performance Goals**:

- busca de servidores, listas, Documentos emitidos e contadores: menos de 1 s com cerca de
  35 mil pessoas e 200 ou mais emissões sintéticas;
- prévia e totais do assistente: menos de 200 ms por alteração, com cálculo no navegador;
- auditoria filtrada: menos de 2 s numa janela de 92 dias;
- nenhuma busca enquanto o operador digita (cada busca é auditada).

**Constraints**:

- sem mudança no banco e sem nova aprovação de modelo (SC-010), salvo B1/B2 na fatia 3
  (decidido em 27/11/2026);
- cada fatia vai para a Produção sozinha, sem indisponibilidade além da compilação;
- 1024 px e zoom de 150% a 200% sem rolagem horizontal da página;
- WCAG 2.2 AA como meta;
- nenhum CPF ou nome em URL, título ou armazenamento do navegador;
- rascunhos existentes abrem sem perda (FR-014);
- nenhum teste com banco ou configuração reais. `C:\SisDoc` (Produção) não é tocado.

**Scale/Scope**:

- cerca de 3 usuários hoje, até 64 simultâneos testados;
- 26 telas no inventário da auditoria, cerca de 30 arquivos da web e 12 da API;
- 10 endpoints novos (3 deles só com B2) e cerca de 10 alterados;
- cerca de 20 suítes de teste afetadas.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

Fonte: `.specify/memory/constitution.md` (v1.0.1; o check desta feature foi feito nessa versão,
e a emenda 2.0.0 está só proposta). Marque cada gate como ✅ (cumpre),
❌ (viola: justificar em *Complexity Tracking*) ou N/A (com motivo).

| # | Princípio | Pergunta de verificação | Status |
| --- | --- | --- | --- |
| I | Fonte única: o banco local | A feature lê só o banco local, sem presumir sistema legado de origem? Integração externa é só leitura/link e tem spec própria? | ✅ Só telas e leitura do banco local. A área Dados reorganiza a importação que já existe; o assistente da base de 18 tabelas depende de spec própria (fatia 13). O campo de origem dos atos e as referências de dossiê que a base traz entram pela importação única (decisão DI-7 de 04/12/2026; emenda 2.0.0 proposta dos princípios I e VI), tratados na spec própria |
| II | O sistema não corrige o dado | Nenhuma correção, complementação ou inferência automática? Divergências viram pendência (`001-registro-divergencias`) com referência ao registro? | ✅ Nenhum dia, data ou cargo é preenchido sem ação do operador (FR-012). Vazio só vira zero com a confirmação que já existe. Sugestões automáticas ficam fora (D6). As telas só sinalizam, e a importação só aponta problemas |
| III | O que é calculado não se armazena | Nada derivado (idade, tempo de serviço, mapa anual, vigente, salário base vigente) é persistido? "Vigente" = `data_fim` vazia? Regras de cálculo com exemplos numéricos na spec? | ✅ Situações exibidas, contadores, a indicação da conferência e totais ao vivo são derivados na leitura. A indicação da conferência ("pelo autor", "por coordenador" ou "sem conferência") não é gravada em lugar nenhum: sai de `documento.criado_por/conferido_por/conferido_em` e `emissao.emitido_por/emitido_em` ([data-model.md](data-model.md) §2.4; a revisão do plano tirou o campo `conferencia.houve` que iria para o snapshot). Nenhum somatório financeiro novo (FR-009). O motor de cálculo não muda |
| IV | Matrícula + vínculo é a chave | Todo histórico funcional/financeiro é tratado por `matricula` + `numero_vinculo`? Soma de vínculos, se houver, é declarada no documento? | ✅ A ficha e os documentos continuam por vínculo; a rota da ficha leva o `vinculoId`; nenhuma soma de vínculos |
| V | O documento reflete o banco e declara seus limites | Saída determinística? Campos vazios seguem a regra do dicionário? Documento avisa histórico possivelmente incompleto? Modelo de documento tem spec com campos, fonte e cálculo? | ✅ O PDF, os templates (`packages/templates`) e o snapshot da emissão não mudam: mesmos dados, mesmo documento. Toda emissão, inclusive a direta, continua presa a uma aprovação formal (`emissao_aprovacao`). Os avisos de limite continuam, uma vez por tela (FR-022). O aviso de modelo sem aprovação aparece antes da revisão. Gate "documento alterado conferido contra dossiê real": N/A, nenhum modelo muda |
| VI | Dossiê físico fora das três tabelas | Dossiês digitalizados ficam fora da importação e das tabelas, no máximo com link? | N/A Nada de dossiê nesta feature. As referências de dossiê da importação única (DI-7; emenda 2.0.0 proposta do princípio VI) ficam na spec própria |
| VII | Dados pessoais com acesso mínimo | Dados pessoais (CPF, RG, título, PIS/PASEP, bancários, endereço, dependentes) só onde necessários? Emissão registrada (quem, quando, matrícula, vínculo)? | ✅ A busca exige termo também na API (R10). CPF mascarado nos resultados (D8). Nada pessoal em URL, título ou armazenamento. O motivo da devolução é lido só por participantes, com auditoria. A auditoria e os contadores não devolvem `detalhes`, `ip` nem nome em claro. **Emissão registrada**: quem emitiu (`emissao.emitido_por`, `assinaturas.emitente`), quando (`emissao.emitido_em`) e para qual matrícula e vínculo (`emissao.documento_id` → `documento.pessoa_id/vinculo_id`; `matricula` no snapshot), sem mudança, também na emissão direta. A conferência literal (pelo autor, por coordenador ou sem conferência, com quem e quando) é lida de `documento.criado_por/conferido_por/conferido_em`, `emissao.emitido_por/emitido_em` e `assinaturas.conferente`, que já existem. Ninguém é gravado como emitente no lugar de outro: por isso a emissão pelo analista espera B1 |

**Restrições de modelagem**: ✅ nenhuma coluna, tipo, tamanho ou obrigatoriedade muda, e
`specs/000-baseline/data-model.md` fica intacto. O pacote B1/B2 da fatia 3 (decidido em
27/11/2026) troca só corpos de função e cria uma trigger, sem tocar no dicionário.

**Gates de fluxo**: ✅ a spec não tem `[NEEDS CLARIFICATION]`. D1 a D4 foram respondidas em
27/11/2026; D5 a D10 seguem o padrão marcado na spec. O plano encontrou decisões novas
(B1, B2 e P1 a P9, em [research.md](research.md)). Nenhuma é sobre o significado de um dado:
são regras de fluxo e de interface. B1 e B2 foram decididos em 27/11/2026 e ficam na fatia 3;
P1 foi aceita e P9 ficou absorvida pela conferência literal na mesma data; cada P* restante
tem padrão recomendado e indica a fatia que o usa.

**Re-check pós-design**: ✅ o desenho de [data-model.md](data-model.md) e dos
[contratos](contracts/) mantém todos os gates. Não há violação da constituição a justificar.
O único desvio é da **spec** (SC-010, na fatia 3) e está tratado como exceção decidida pelo
responsável, não como complexidade.

**Decisões do responsável depois da análise (27/11/2026)**:

- P1 aceita: o termo de busca fica só na memória da aba; o F5 na tela de resultados pede
  "Faça a busca de novo" (FR-001, FR-002; fatia 6);
- o analista também confere o próprio documento, DOF e DTC. Sai o 409 que o plano previa
  para o analista que confere a própria DOF (R14), e sai a regra derivada "houve conferência
  = `conferido_por ≠ criado_por`". No lugar, a emissão mostra a conferência literal:
  "Conferida pelo autor", "Conferida por X" ou "Emitida sem conferência", derivada na leitura
  (FR-015b; [contrato](contracts/permissoes-e-emissao.md) §6; fatia 2);
- ajustes de texto da análise aplicados na spec, no plano e nas tarefas.

**Revisão crítica (27/11/2026)**: conferido contra o código do worktree. Correções feitas nos
artefatos:

- o snapshot da emissão deixa de ganhar o campo `conferencia`, porque já grava
  `assinaturas.conferente`, e o campo guardaria um valor derivado;
- o SQL proposto para B1 passa a ler o autor no `SELECT` da função, que não tinha `d`
  visível na condição;
- o motivo informado na criação é gravado, não descartado;
- a lista de bypasses do admin foi completada (`interacoes.ts`, cópias);
- SC-006, SC-009, SC-010, FR-028 e os casos-limite ganharam fatia explícita;
- os casos de teste do admin que continuam válidos (consulta, cancelamento e exclusão) não
  são mais invertidos.

## Project Structure

### Documentation (this feature)

```text
specs/002-telas-operador/
├── spec.md
├── plan.md                              # este arquivo
├── research.md                          # decisões R1–R14, bloqueios B1/B2, pendências P1–P9
├── data-model.md                        # entidades consumidas, estados, matriz antes/depois
├── quickstart.md                        # roteiros de validação
├── contracts/
│   ├── permissoes-e-emissao.md          # matriz, escopo, emissão direta, registro da conferência
│   ├── bloqueio-banco.md                # mudança mínima B1/B2 (decidida: recriar-banco)
│   ├── dtc-encaminhamento-e-devolucao.md
│   ├── listas-documentos.md             # flags de ação, elegibilidade, quem devolveu
│   ├── rascunho-dof-gravacao.md         # criação sem motivo e gravação única
│   ├── emitidos-busca.md
│   ├── pendencias.md                    # /pendencias, /recentes, /admin/painel
│   ├── auditoria.md
│   ├── servidores-busca.md
│   └── rotas-web.md
├── checklists/requirements.md
└── tasks.md                             # gerado por /speckit-tasks
```

### Source Code (repository root)

```text
packages/contratos/src/
├── permissoes.ts            # NOVO: matriz única (a API reexporta)
├── pendencias.ts            # NOVO: pendências, recentes, painel do admin
├── frases-auditoria.ts      # NOVO: código → frase
├── emissao.ts               # emitir (emissão direta), consultaEmissoes, paginaEmissoes, situacao com conferência (snapshot sem mudança)
├── dtc.ts                   # emitirDtc, ultimaDevolucaoDtc (snapshot sem mudança)
├── rascunho-dof.ts          # criar sem motivo; salvarRascunhoDofSchema; nomes neutros de encaminhamento
├── lista-documentos.ts      # campos novos por item
├── servidores.ts            # q obrigatório; cpfMascarado
└── autenticacao.ts          # filtros e itens da auditoria
apps/api/src/
├── seguranca/               # permissoes.ts (reexporta), usuarios.ts (auditoria filtrada, CSV)
├── documentos/              # emissao-dof.ts, dtcs.ts, rascunhos.ts, consulta-dof.ts, consulta-dtc.ts,
│                            # lista-documentos.ts (CTE compartilhado), emissoes.ts (+ GET /emissoes),
│                            # pendencias.ts (NOVO), interacoes.ts, *.controller.ts
├── servidores/servidores.ts # sem listagem sem termo; CPF mascarado
├── esquema/esquema.sql      # SEM MUDANÇA (só com B1/B2)
└── aplicacao.ts             # redirecionamentos legados mantidos
apps/web/src/
├── aplicacao/               # rotas.ts (Rota discriminada), app.tsx (useRota, menu, título, "Sem acesso")
├── compartilhado/           # estado-conteudo, dialogo-confirmacao, paginacao, abas, previa-documento, estilos.css
├── cadastro/                # busca-global, servidores (resultados), ficha em abas (detalhe, referencias, documentos-servidor)
├── inicio/                  # NOVO: pendências, painel do admin, continuar de onde parei
├── dof/                     # assistente em 3 etapas (use-editor-dof, calculo, blocos, processo, concluir)
├── revisao/                 # NOVO: tela de revisão e fila (substitui conferidos-dof, emissao-em-lote)
├── dtc/                     # tela única em etapas (editor + documento)
├── documentos/              # listas, emitidos (era historico), exclusão
├── dados/                   # importar, importações realizadas, atualização automática (era transferencia/)
└── administracao/           # usuários (diálogos), auditoria filtrada
tests/
├── permissoes.test.ts, emissao.test.ts, dtc.test.ts, fundacao.test.ts, encaminhamento-dof.test.ts,
│   contratos.test.ts, referencias-transferencia.test.ts            # adaptados
├── interface-*.test.ts                                              # adaptados às rotas e componentes
├── rotas-web.test.ts, lgpd-navegador.test.ts, pendencias.test.ts,
│   emissoes-busca.test.ts, auditoria-filtros.test.ts, fluxos-cliques.test.ts   # NOVOS
└── visual/                  # fixtures com a matriz real; cenários das rotas novas; baseline regerado
```

**Structure Decision**: mantém o monólito modular. Não há projeto nem pacote novo. As pastas
novas da web são `inicio/`, `revisao/` e `dados/`; `dados/` substitui `transferencia/`. Os
arquivos novos da API ficam em módulos que já existem. Saem, quando as fatias que os
substituem estiverem prontas:

- `apps/web/src/dtc/busca-servidor.tsx` ("Selecionar servidor");
- a lista de 50 vínculos de `cadastro/servidores.tsx`;
- `dof/conferidos-dof.tsx` e `documentos/emissao-em-lote.tsx`, absorvidos pela revisão e
  pela fila.

## Fatias de entrega

A ordem é a da seção 7 da auditoria, reordenada pelas Clarifications. As regras de negócio
(matriz, emissão pelo analista, DTC com encaminhamento, motivo dispensado na criação) entram
logo depois das correções imediatas, porque mudam o que as telas seguintes mostram.

Cada fatia:

- é um PR próprio;
- vai para a Produção pelo procedimento normal (`npm run build` e reinício), sem migração de
  banco. **Exceção: a fatia 3** muda o `esquema.sql` e vai pelo `npm run recriar-banco`, por
  decisão do responsável de 27/11/2026;
- deixa verdes as suítes que tocar;
- não quebra as fatias seguintes.

A web decide os botões pela matriz única e pelas flags `acoes` da API. Por isso, ligar uma
permissão (por exemplo, `emitir` para o analista na fatia 3) faz o botão aparecer sem
mudar a tela.

| # | Fatia | Histórias e requisitos | Depende de |
| --- | --- | --- | --- |
| 1 | Correções imediatas | US1 (cena 1, parte: o termo continua no campo; cena 2), FR-005, FR-032, FR-035 (fixtures), SC-005 parcial | — |
| 2 | Regras de negócio sem banco: admin só consulta, coordenador confere, devolve e emite, analista confere o próprio documento, emissão direta, registro literal da conferência, motivo dispensado na criação | US3 (cena 7), FR-011, FR-015a (parte), FR-015b, FR-035, SC-007 | 1 |
| 3 | Analista emite; DTC com encaminhamento (muda o `esquema.sql`; Produção pelo `recriar-banco`) | US3 (cena 6), US4 (cena 3), FR-013, FR-015a (resto) | 2 |
| 4 | Textos, rótulos, estados e componentes | FR-028, FR-030, FR-031, FR-033 (inclui o nome da DOF, D7), FR-034, US8 (cena 1) | 1, 2 (a descrição dos perfis lê a matriz criada na fatia 2) |
| 5 | Motivo da devolução da DTC e colunas das filas | US4 (cenas 1 e 4), FR-017, FR-021, SC-008 | 2 (e 4, para os componentes) |
| 6 | Rotas e menu | FR-001 a FR-004, US1 (cenas 4 e 5) | 4 |
| 7 | Ficha em abas e históricos em tabela | US1 (cena 3), FR-006 a FR-009, SC-003 | 6 |
| 8 | Início "Minhas pendências", painel do admin e "Continuar de onde parei" | US5, FR-003 (contadores), FR-023, FR-024 | 2, 6 |
| 9 | Documentos emitidos e Auditoria com busca no servidor | US6, US8 (cena 2), FR-025, FR-026, FR-029, SC-004 | 4, 6 |
| 10 | Assistente da DOF em 3 etapas, com gravação única | US2, FR-010 a FR-014, SC-001 | 2, 4, 6 |
| 11 | Revisão e fila de emissão | US3 (cenas 1 a 5), FR-015 a FR-019, SC-002 | 2, 10 (3 para o analista) |
| 12 | DTC em tela única | US4 (cena 2), FR-020, FR-022 | 5, 10, 11 (3 para encaminhar) |
| 13 | Dados: importação em 3 passos | US7, FR-027 | 6 + **spec da importação única da base de 18 tabelas** (a criar a partir de `docs/DADOS_E_IMPORTACAO.md`; decisões do responsável tomadas em 04/12/2026; emenda 2.0.0 da constituição; base fictícia de 04/12/2026 disponível para os testes) |

### Cobertura transversal e casos-limite

| Item | Onde é atendido |
| --- | --- |
| SC-006 (1024x768 e zoom de 150% e de 200% nas telas do inventário da auditoria, seção 4) | Em cada fatia que muda tela: o cenário visual da tela entra ou é atualizado em `tests/visual/cenarios.ts` no mesmo PR, e o baseline é regerado. A cobertura total fecha com a fatia 13 (Dados) |
| SC-009 (90% dos operadores na primeira tentativa) | Sessão com operadores depois das fatias 7 a 12, na instalação de teste com dados fictícios, combinada com o responsável |
| SC-010 (sem mudança no banco) | Todas as fatias, exceto a 3 (bloqueio B1/B2, com pacote próprio). `tests/esquema-baseline.test.ts` verde em cada PR |
| Sessão expirada no meio da edição | Fatia 6 (volta ao hash depois do login; aviso de saída) |
| Rascunho aberto em duas abas ou por duas pessoas | Fatias 10 e 12 (409 de revisão divergente, nunca sobrescrita silenciosa) |
| Documento que muda de situação enquanto está aberto | Fatias 11 e 12: o 409 da API (revisão ou estado) recarrega o documento e esconde a ação inválida |
| Fila interrompida | Fatia 11 |
| PDF que falhou, em todo lugar onde o documento aparece | Fatia 4 (estado único e listas), fatia 5 (aba Documentos da ficha), fatia 9 (Documentos emitidos) e fatia 11 (revisão e resumo da fila) |
| Perfil sem permissão numa rota restrita | Fatia 6 ("Sem acesso") |
| Busca com 11 dígitos; CPF com dígito errado | Comportamento atual da busca, mantido na fatia 1 (validação de `buscarServidoresQuerySchema`) |

### Fatia 1 — Correções imediatas

- **API**:
  - `q` obrigatório em `GET /servidores`; sem `q`, 400 sem `itens`;
  - `cpfMascarado` no lugar de `cpf` na busca ([servidores-busca](contracts/servidores-busca.md)).
- **Web**:
  - CSS `:disabled` para `.secundario`, `.perigo` e o seletor de `estilos.css:155`, e o motivo
    do bloqueio em texto ao lado;
  - Início sem lista: "Busque por nome, CPF ou matrícula";
  - o termo continua no campo, e "Voltar aos resultados" usa memória;
  - `nowrap` em datas, CPF, matrícula e número;
  - saem "Emitir PDF · após conferir" (`calculo-dof.tsx:241`) e a aba Encaminhadas das DTCs;
  - "Nova DTC" sem tipo escondido no filtro;
  - mensagem de "sem vínculo"; grafia "SisDoc";
  - "Copiar como rascunho" abre o rascunho criado;
  - "Tentar de novo" no erro de Cargas;
  - colar a senha e `autoComplete` correto.
- **Testes**:
  - `tests/visual/fixtures.ts:167-169` passa a usar `perfilPermiteAcao` real;
  - adaptar `fundacao.test.ts:1557-1566`, `referencias-transferencia.test.ts:299-333`,
    `interface-ajustes-visuais.test.ts:74-75`, `interface-rascunhos.test.ts:691` e
    `visual/cenarios.ts:14-18, 33`;
  - novo teste "Início não chama `/servidores` sem termo";
  - regerar o baseline visual.
- **Pronto quando**:
  - `GET /servidores` sem `q` responde 400 sem dados;
  - o Início não faz nenhuma requisição de pessoas;
  - as capturas não mostram "Cancelar" ao coordenador;
  - os botões desabilitados passam no axe e na captura.

### Fatia 2 — Regras de negócio sem banco

- **API**:
  - matriz em `packages/contratos/src/permissoes.ts`, com os valores da fatia 2;
  - leitura e escrita separadas em `linha()`; saem os bypasses do admin;
  - emissão direta (`rascunho → conferido → emitido` numa transação) para quem a matriz e o
    banco já aceitam (coordenador no próprio documento ou no encaminhado a ele);
  - `autorNome`, `conferencia` (`autor`, `coordenador` ou `sem_conferencia`),
    `conferidoPorNome` e `conferidoEm` em `situacaoEmissao`, derivados na leitura; snapshot
    **sem mudança** (já grava `assinaturas.conferente`); `detalhes.direta` na auditoria da
    emissão direta;
  - 409 na emissão direta com encaminhamento aberto;
  - o analista confere a própria DOF e a própria DTC (sem o 409 que o plano previa); conferir
    documento de outro autor → 404. A DOF conferida pelo autor sem encaminhamento aparece em
    Conferidas para os coordenadores (R14);
  - criação da DOF sem motivo, com `blocos` e `processo` opcionais;
  - flags `acoes` nas listas;
  - `/notificacoes/declaracoes` devolve zero nas filas para o admin.

  Contratos: [permissoes-e-emissao](contracts/permissoes-e-emissao.md),
  [rascunho-dof-gravacao](contracts/rascunho-dof-gravacao.md) §1 e
  [listas-documentos](contracts/listas-documentos.md).
- **Web**:
  - botões por matriz e flags (`app.tsx:191-194`, `lista-documentos.tsx`, `dtc/documento.tsx`,
    `conferidos-dof.tsx`);
  - o admin vê os documentos só para leitura;
  - "Conferir" para o autor (analista ou coordenador) no próprio documento;
  - "Emitir agora" para o coordenador no próprio documento, confirmado num diálogo próprio com
    o resumo do documento (FR-031; a fatia 4 troca esse diálogo pelo componente único);
  - linha "Conferida pelo autor em dd/mm/aaaa", "Conferida por X em dd/mm/aaaa" ou "Emitida
    sem conferência" na emissão;
  - criação da DOF sem campo de motivo.
- **Testes**:
  - `permissoes.test.ts` com a matriz nova;
  - inverter os casos do admin que editam, conferem, devolvem ou emitem
    (`emissao.test.ts:728-798`, trechos de `dtc.test.ts:556-586, 783-956, 991-1104` e de
    `fundacao.test.ts:2509-4032`), mantendo os de consulta, cancelamento e exclusão
    (`emissao.test.ts:799-891` continua);
  - `prepararConferida` sem o ramo do admin;
  - novos casos:
    - emissão direta do coordenador, com registro "Emitida sem conferência";
    - emissão depois da conferência de outro coordenador ("Conferida por X");
    - documento conferido pelo autor em ato próprio e emitido depois, por outra pessoa,
      aparece como "Conferida pelo autor" (absorve a P9);
    - a regra do "mesmo ato" separa a emissão direta da conferência anterior pelo autor
      (`conferido_em` contra `emitido_em`; [data-model.md](data-model.md) §2.4);
    - recusa com encaminhamento aberto;
    - idempotência da emissão direta;
    - criação sem motivo grava "Criação do rascunho de DOF."; com motivo, grava o informado;
    - analista confere a própria DOF (200) e a própria DTC (200); conferir documento de
      outro autor → 404;
    - admin recebe 403 em toda escrita de documento;
  - `interface-rascunhos.test.ts` e `interface-dtc.test.ts`: admin só leitura.
- **Pronto quando**:
  - nenhuma rota de escrita de documento aceita o admin;
  - a tela do admin não mostra Conferir, Emitir nem Devolver (US3 cena 7, SC-007);
  - toda emissão nova mostra a conferência literal (pelo autor, por coordenador ou sem
    conferência);
  - o analista confere a própria DOF;
  - a DOF nasce sem motivo, com o registro "criação do rascunho".

### Fatia 3 — Analista emite e DTC com encaminhamento (muda o esquema; Produção pelo `recriar-banco`)

- **Banco** (decidido em 27/11/2026): o pacote de [bloqueio-banco.md](contracts/bloqueio-banco.md)
  entra direto no `esquema.sql`, incluídos os dois itens opcionais (devolução por qualquer
  coordenador e endurecimento da D1). Não há script de atualização: a Produção recebe o esquema
  novo pelo `npm run recriar-banco` (backup verificado, usuários preservados e reversão já
  ensaiados). Depois, o responsável refaz o registro das aprovações dos modelos (`npm run
  aprovar-modelo` para cada tipo). É uma exceção explícita ao SC-010.
- **API**:
  - `emitir` = [analista, coordenador], e o analista emite só o próprio documento;
  - `POST /dtc/:id/encaminhar`, `/recolher` e `/devolver-encaminhamento`;
  - listas, contadores e `encaminhados` sem o filtro `tipo = 'DOF'`;
  - `PATCH /dtc/:id` bloqueado com encaminhamento aberto
    ([dtc-encaminhamento-e-devolucao](contracts/dtc-encaminhamento-e-devolucao.md) §4).
- **Web**:
  - "Emitir agora" aparece para o analista pela matriz;
  - aba Encaminhadas e "Enviar para conferência" na DTC.
- **Testes**:
  - `fundacao.test.ts` (gatilhos): analista autor aceito, analista não autor `23514`,
    encaminhamento de DTC, cargo protegido;
  - ensaio da troca (`tests/troca-producao.test.ts`) continua verde com o esquema novo. É
    condição para o merge: no CI, se o runner tiver PostgreSQL 16 completo, ou numa execução
    local registrada no PR (comando, data e tempos);
  - `emissao.test.ts:393-395` e `dtc.test.ts:582-584` passam a esperar sucesso para o autor
    e 404 para quem não é autor.
- **Pronto quando**: o analista emite o próprio documento, e a emissão registra
  "sem conferência" (US3 cena 6); a DTC vai à fila do coordenador escolhido e pode ser
  retirada (US4 cena 3).
- **Implantação**: janela curta com autorização explícita no momento da troca, seguindo
  `docs/OPERACAO.md` (seção da troca do banco). Como o banco da Produção ainda não tem
  servidores nem documentos, só se perdem a auditoria e o registro das aprovações de modelo,
  que é refeito logo depois.

### Fatia 4 — Textos, rótulos, estados e componentes

- **Web**:
  - glossário (seção 6 da auditoria);
  - nome da DOF igual ao do modelo aprovado, "Declaração de Ocorrências Funcionais", em
    todas as telas que nomeiam o documento por extenso (D7, FR-033);
  - `ROTULOS_COLUNAS_CARGA` e `ROTULOS_DTC`; situações no feminino;
  - legenda das siglas;
  - `<EstadoConteudo>`, `<DialogoConfirmacao>`, `usePaginacaoCursor` e `<Paginacao>`;
  - as 7 confirmações irreversíveis e o diálogo de "Emitir agora" da fatia 2 no
    `<DialogoConfirmacao>`;
  - "PDF falhou; nova tentativa automática" no estado único das listas;
  - "Dados de dd/mm hh:mm";
  - descrição dos perfis tirada da matriz; diálogos de usuário (US8 cena 1);
  - avisos unificados por situação; estado "modelo sem aprovação".
- **API**: nenhuma mudança.
- **Testes**:
  - testes de texto exato atualizados;
  - novos testes de `DialogoConfirmacao` (Esc, foco que volta) e de `usePaginacaoCursor`;
  - os papéis `status` e `alert` continuam (`visual/cenarios.ts:7-11`);
  - o PDF não muda (`modelos-oficiais.test.ts`, `nome-pdf.test.ts`).
- **Pronto quando**:
  - não sobra nenhum `window.confirm` em ação irreversível;
  - todo estado de lista usa o componente único;
  - as capturas mostram os textos do glossário.

### Fatia 5 — Motivo da devolução da DTC e colunas das filas

- **API**:
  - `GET /dtc/:id/ultima-devolucao`;
  - regra "só participantes" também na DOF;
  - `devolucao`, `encaminhamento`, `conferencia` e `emissao` (elegibilidade) nas listas.
- **Web**:
  - faixa "Devolvida por X em dd/mm: motivo" na DTC;
  - colunas "Devolvida por · em" e "Encaminhada a · desde";
  - selo dos inelegíveis;
  - filtro nas filas;
  - "Documentos do servidor" com linhas clicáveis e "PDF falhou; nova tentativa automática"
    na emissão cujo PDF falhou.
- **Testes**:
  - `dtc.test.ts`: leitura auditada, corrupção auditada, 403 para quem não participa e para o
    admin;
  - `encaminhamento-dof.test.ts`: a DOF com a mesma regra;
  - cenário visual "DTC devolvida".
- **Pronto quando**: 100% das devoluções de DOF e DTC mostram o motivo ao autor (SC-008), e
  cada leitura gera uma linha de auditoria.

### Fatia 6 — Rotas e menu

- **Web**:
  - `Rota` discriminada, `useRota()` e tabela de [rotas-web](contracts/rotas-web.md);
  - aliases mantidos;
  - `document.title` por tela; trilha;
  - "Sem acesso";
  - volta ao hash depois do login;
  - menu por objetivo, com subtítulos (Início, Servidores, DOFs, DTCs, Documentos emitidos,
    Dados, Administração);
  - lateral recolhível abaixo de 1280 px;
  - termo só na memória da aba (P1, aceita em 27/11/2026): nunca em armazenamento do
    navegador, URL ou título; Voltar e Avançar mantêm os resultados; o F5 em `#/servidores`
    mostra "Faça a busca de novo".
- **API**: nenhuma mudança (os redirecionamentos de `aplicacao.ts:37-40` continuam).
- **Testes**:
  - novo `rotas-web.test.ts`: ida e volta de todas as rotas e aliases, ordem UUID, lote, nova
    e aba;
  - novo `lgpd-navegador.test.ts` (SC-005);
  - adaptar `interface-rascunhos.test.ts:641-679`, `interface-cargas.test.ts:64`,
    `interface-usuarios.test.ts:70` e os cenários visuais.
- **Pronto quando**: F5 e Voltar mantêm ficha e aba, documento e etapa, e as áreas Dados e
  Administração (FR-001); Voltar e Avançar mantêm os resultados, e o F5 neles mostra "Faça a
  busca de novo" (exceção de FR-001); nenhum CPF, nome ou termo de busca aparece em URL,
  título ou armazenamento (FR-002).

### Fatia 7 — Ficha em abas e históricos em tabela

- **Web**:
  - faixa fixa com nome, CPF mascarado, seletor de vínculo, Nova DOF, Nova DTC ▾ e
    "a partir da última emitida";
  - abas Resumo, Histórico funcional, Histórico financeiro (Salário, Comissão e Vantagem, sem
    somatório), Dependentes e Documentos;
  - tabelas com filtro por tipo e rótulos legíveis;
  - a busca abre a ficha direto quando acha uma só pessoa.
- **API**: nenhuma mudança (referências e ficha atuais). A cópia "a partir da última emitida"
  usa `POST /documentos/:id/copia`.
- **Testes**: cenários visuais das 5 abas a 1366x768 e a 1024x768; contagem de rolagem do
  SC-003 (20 registros em até 2 telas).
- **Pronto quando**: o objetivo (a) cabe em até 4 cliques, sem rolagem longa.

### Fatia 8 — Início "Minhas pendências" e painel do admin

- **API**:
  - `GET /pendencias`, com o CTE de classificação compartilhado com a lista;
  - `GET /recentes`;
  - `GET /admin/painel` ([pendencias](contracts/pendencias.md)).
- **Web**:
  - cartões por perfil, que abrem o documento direto quando há um só;
  - contadores no menu;
  - aviso de modelo sem aprovação no cartão;
  - "Continuar de onde parei" em `localStorage`, só com identificadores;
  - painel do admin.
- **Testes**: novo `pendencias.test.ts` por perfil:
  - consistência com a lista para o próprio autor;
  - `unicoDocumentoId` só quando o total é 1;
  - admin com as filas `null`;
  - `modeloAprovado` falso sem aprovação.
  E um cenário visual por perfil.
- **Pronto quando**: US5 cenas 1 a 4; nenhum contador conta rascunho de terceiros como "meu".

### Fatia 9 — Documentos emitidos e Auditoria

- **API**:
  - `GET /emissoes` ([emitidos-busca](contracts/emitidos-busca.md));
  - filtros e itens novos em `GET /admin/auditoria` e `GET /admin/auditoria/exportacao`
    ([auditoria](contracts/auditoria.md));
  - mapa de frases.
- **Web**:
  - "Documentos emitidos" com busca, linhas de uma altura, "Baixar PDF" e "Mais ações" pelas
    flags;
  - diálogos de cancelar (admin) e excluir (número digitado);
  - "Exclusão em andamento";
  - auditoria com filtros, frase, nome e matrícula, e CSV.
- **Testes**:
  - novo `emissoes-busca.test.ts`, com mais de 200 emissões sintéticas: número, matrícula,
    matrícula 2, CPF, nome, período no limite do fuso, tipo, cancelada, escopo do analista,
    cursor sem repetição nem lacuna, exclusão pendente oculta, auditoria sem valores;
  - novo `auditoria-filtros.test.ts`: filtros, máscara mantida, sem `detalhes` nem `ip`,
    CSV com escape de `=+-@`, janela máxima;
  - `fluxos-cliques.test.ts`, objetivo (i): localizar e baixar uma emissão antiga por número e
    por matrícula em até 3 cliques (SC-004);
  - os testes de `/historico` continuam.
- **Pronto quando**: qualquer emissão é achada por número ou matrícula em até 3 cliques
  (SC-004), e a auditoria responde "quem fez isto" em até 3 cliques.

### Fatia 10 — Assistente da DOF

- **API**: `PATCH /documentos/:id/completo`, numa transação
  ([rascunho-dof-gravacao](contracts/rascunho-dof-gravacao.md) §2).
- **Web**:
  - 3 etapas (Lançamentos, Texto e processo, Concluir);
  - rodapé de uma linha;
  - Ctrl+S; indicador "não salvo";
  - totais ao vivo; tabela anual na largura toda, com legenda;
  - painel "Histórico funcional no período", só para leitura;
  - colar valores; prévia recolhível;
  - pendências com "Corrigir";
  - "Enviar para conferência", com o último coordenador sugerido, e "Emitir agora" pela
    matriz, confirmado no `<DialogoConfirmacao>` com o resumo do documento (FR-031);
  - rota `#/dofs/nova` → `#/dofs/{id}`.
- **Testes**:
  - gravação única: uma revisão, um motivo, `ajuste_campo` por campo, conflito de revisão;
  - rascunhos antigos (`ano_civil`, acumulado anterior, `ajustesCadastro`) abrem sem perda
    (FR-014);
  - `blocos-dof`, `processo` e `confirmacao-inicio-dof` verdes;
  - `fluxos-cliques.test.ts` (b): até 8 cliques, no máximo 1 motivo, 1 gravação.
- **Pronto quando**: SC-001 e US2 cenas 1 a 5.

### Fatia 11 — Revisão e fila de emissão

- **API**: nenhum endpoint novo. Usa a emissão direta e a elegibilidade das listas.
- **Web**:
  - `#/dofs/{id}/revisao` e `#/dtcs/{id}/revisao`, com prévia e painel de decisão
    (Conferir, Devolver ao autor em diálogo, Emitir confirmado no `<DialogoConfirmacao>` com
    o resumo do documento, FR-031);
  - "Emitir e abrir a próxima";
  - fila `#/dofs/lote` com "Revisei e autorizo: emitir" (a própria confirmação de cada
    documento, sem diálogo a mais), "Pular" e "Devolver";
  - inelegíveis visíveis com o motivo;
  - resumo com os PDFs; "PDF falhou; nova tentativa automática" na revisão e no resumo.
- **Testes**: `fluxos-cliques.test.ts` (c):
  - conferir em até 3 cliques a partir do Início;
  - fila de 10 em até 15 cliques, com uma autorização registrada por documento;
  - fila interrompida mantém o que foi emitido.
- **Pronto quando**: SC-002 e US3 cenas 1 a 5 (cena 6 com a fatia 3).

### Fatia 12 — DTC em tela única

- **Web**:
  - etapas Dados, Períodos, Cargos ou Documentação e Revisar, com rota;
  - grade com cabeçalho agrupado e coluna Ano fixa;
  - uma confirmação;
  - aviso do tipo uma vez;
  - "Emitir agora" e "Enviar para conferência" (com a fatia 3) ou o paliativo.
- **API**: nenhuma mudança (o `PATCH /dtc/:id` já grava tudo de uma vez).
- **Testes**: `interface-dtc.test.ts` reescrito; `fluxos-cliques.test.ts` (d) e (e).
- **Pronto quando**: US4 cenas 2 e 3; os cliques de (d) ficam dentro da meta da auditoria.

### Fatia 13 — Dados: importação em 3 passos (**depende da spec da importação da base de 18 tabelas**)

- Assistente Arquivo, Conferir e Gravar; Importações realizadas com problemas na linha e
  "Desfazer"; Atualização automática em frases.
- Pode ser adiantado nas fatias 4 e 6: textos, estados, a área Dados no menu e os cenários
  visuais da atualização automática configurada, atrasada e suspensa.
- O que depende do de-para e do cruzamento interno espera a **spec da importação única da
  base de 18 tabelas**, a criar com `/speckit-specify` a partir de
  [docs/DADOS_E_IMPORTACAO.md](../../docs/DADOS_E_IMPORTACAO.md) (seção "Importação única da
  base de 18 tabelas").
  A estrutura (18 tabelas em 5 módulos, um CSV por tabela, financeiro um arquivo por ano)
  está em [docs/DADOS_SISDOC.md](../../docs/DADOS_SISDOC.md), seção 5, e o formato, o de-para
  e o cruzamento interno em [docs/DADOS_E_IMPORTACAO.md](../../docs/DADOS_E_IMPORTACAO.md).
- A [base fictícia de 04/12/2026](../../docs/BASE_FICTICIA.md) (limpa com 100 mil
  servidores e suja com 10 mil e 47.335 erros injetados) serve para os testes de formato,
  chaves, volume e recall da spec própria. Ela mostrou que a carga atual não recebe a base:
  arquivos recusados por coluna fora do layout, 30% dos vínculos acima do tamanho de
  `nivel`, `referencia` ou `situacao`, três históricos sem `id` e volume acima do limite
  por tabela. O assistente precisa de cartões por grupo de tabelas, não por planilha.
- O responsável decidiu em 04/12/2026 (DI-1 a DI-11 em
  [docs/DADOS_SISDOC.md](../../docs/DADOS_SISDOC.md), seção 6): importação única das 18
  tabelas, por ZIP na tela Dados › Importar e pela futura API do SIARH, em segundo plano e
  em lotes; de-para para o núcleo ampliado; cruzamento interno; a linha com erro e a
  cascata não entram, com a causa raiz, e formato óbvio é normalizado com aviso. As
  decisões pedem a emenda 2.0.0 da constituição (princípios I, II, III e VI), aprovada antes
  da spec. Ficam abertas as pendências P1 a P16 (entre elas, confirmar que o `NÚMERO` da
  matrícula é o `numfunc`).
- A base é fictícia e não substitui a amostra real: pela constituição, toda regra de
  validação é testada contra amostra real antes de ser ativada (T178). Durante a
  transição, o formato antigo (pacote de 6 tabelas) continua na API e na CLI.

## Riscos

| Risco | Mitigação |
| --- | --- |
| A troca pela fatia 3 apagar dados que já existirem na Produção | Fazer a fatia 3 antes da primeira carga real; se já houver carga, nova decisão do responsável (o `recriar-banco` esvazia o banco) |
| Bypass do admin espalhado (`consulta-dof`, `consulta-dtc`, `rascunhos`, `lista-documentos`) deixar escrita aberta | Separar leitura e escrita em `linha()`; testes de 403 em toda rota de escrita com o admin |
| Tirar a consulta do admin junto com a escrita | Testes de leitura do admin (200) ao lado de cada 403 |
| Emissão sem conferência sair com o PDF que tem a linha de assinatura do coordenador | O modelo aprovado não muda (princípio V, SC-010): as linhas de assinatura já são em branco e a assinatura física segue o processo atual. Mudar o PDF exige nova aprovação, fora desta spec. A tela registra "Emitida sem conferência" |
| DOF conferida pelo próprio autor analista, sem encaminhamento, ficar sem quem a devolva entre as fatias 2 e 3 (o banco só aceita a devolução pelo coordenador autor ou destinatário) | Os coordenadores a veem em Conferidas e podem emiti-la; a fatia 3 inclui a devolução por qualquer coordenador (R14); a Produção não tem documentos até a fatia 3, que precede a primeira carga real |
| A regra do "mesmo ato" (emissão direta × conferência anterior pelo autor) depender das funções de tempo do PostgreSQL | `conferido_em` usa `clock_timestamp()` e `emitido_em` usa `now()` (`esquema.sql:1007, 1027, 1190`); teste da fatia 2 fixa os dois casos e falha se o padrão das colunas ou o código que as grava mudar |
| Emissão direta subir a revisão dentro da transação e confundir a idempotência | A resposta e o snapshot levam `revisao + 1`; a chave repetida devolve a mesma emissão; teste específico |
| `q` obrigatório quebrar o Início se API e web forem separadas | API e web no mesmo PR (fatia 1) |
| `replaceState` e `hashRota` incompletos apagarem parâmetros | Teste de ida e volta para todas as rotas; sai o `replaceState` de `app.tsx:182` |
| Remontagem da tela ao trocar aba ou etapa perder edição | Chave da tela = tela + id; sub-rota por `replaceState` |
| Gravação única quebrar rascunhos antigos ou zerar a confirmação do início | Passos internos reaproveitam as validações atuais; a confirmação só zera se o cálculo mudar; testes com rascunhos antigos |
| Auditoria filtrada só por período ficar lenta com o crescimento da tabela | Período obrigatório, busca binária de `id`, `statement_timeout`, sem polling auditado |
| Contadores auditados inflarem `seguranca.auditoria` | Sem auditoria e sem polling (P7) |
| Termo de busca perdido no F5 | Perda aceita pelo responsável em 27/11/2026 (P1); estado "Faça a busca de novo"; Voltar e Avançar mantêm os resultados |
| Textos da spec com número "DOF/AAAA/n" | P2: telas e filtros com o formato real `N° nP/aaaa` |

## Complexity Tracking

Sem violações da constituição a justificar. O desvio da **spec** na fatia 3 (SC-010) não é
complexidade de projeto: duas regras do banco impediam as decisões D1 e D3
([research.md](research.md) R3, R4, B1, B2; [contracts/bloqueio-banco.md](contracts/bloqueio-banco.md)).
O responsável decidiu em 27/11/2026 aplicar a mudança pelo `recriar-banco`.
