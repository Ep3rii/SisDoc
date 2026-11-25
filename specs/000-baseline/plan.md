# Implementation Plan: Banco do SisDoc recriado no modelo de dados alvo

**Branch**: `000-baseline` | **Date**: 2026-11-25 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `/specs/000-baseline/spec.md`

## Summary

Reescrever o esquema do banco no modelo de [docs/DADOS_SISDOC.md](../../docs/DADOS_SISDOC.md)
(pessoa por CPF → matrícula → vínculo → históricos funcional e financeiro; dependentes;
sem campo de origem), criado só pelo instalador oficial; reapontar busca, documentos e
cálculo para esse modelo sem mudar os resultados dos cálculos; unificar a importação em um
processo com dois canais (arquivo no layout do SisDoc e pull da API externa a cada 12 h,
configurável); remover o que dependia de origem (planilha legada, sincronização antiga,
tipos de importação antigos, edição manual de dado); e trocar o banco da Produção por um
comando guiado com backup verificado, preservação dos usuários e reversão ensaiada.

Abordagem técnica: [research.md](research.md). Contrato do banco: [data-model.md](data-model.md).

## Technical Context

**Language/Version**: TypeScript 5.x sobre Node.js 24.20.0 (`.nvmrc`)

**Primary Dependencies**: NestJS 12 (API), React 19 + Vite (web), Zod 4 (contratos em
`packages/contratos`), `pg` 8 (sem ORM), argon2, Playwright (PDF); pacotes internos
`@sisdoc/calculo` (motor puro, inalterado), `@sisdoc/templates`, `@sisdoc/contratos`

**Storage**: PostgreSQL 16; esquema único consolidado em `apps/api/src/esquema/esquema.sql`
(sem migrações); dados pessoais cifrados pela proteção de dados existente

**Testing**: Vitest + embedded-postgres (clusters descartáveis), fast-check, Playwright;
CI em Linux e Windows

**Target Platform**: servidor Windows (serviços WinSW) e Linux (systemd), atrás do Caddy

**Project Type**: aplicação web (monólito modular: API + web + pacotes compartilhados)

**Performance Goals**: busca < 1 s com ~35 mil pessoas / ~40 mil vínculos; carga de 40 mil
linhas por tabela sem erro; pull no intervalo com tolerância ≤ 5 min

**Constraints**: troca da Produção ≤ 30 min de indisponibilidade e reversão ≤ 30 min;
nenhum teste com banco/configuração reais; nada de dado pessoal fora do banco cifrado;
cálculos idênticos aos casos homologados

**Scale/Scope**: ~3 usuários hoje, até 64 simultâneos testados; mudança transversal —
21 arquivos da API consultam tabelas do `nucleo`, ~15 telas web afetadas, ~295 testes a adaptar

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

Fonte: `.specify/memory/constitution.md` (v1.0.0).

| # | Princípio | Pergunta de verificação | Status |
| --- | --- | --- | --- |
| I | Fonte única: o banco local | Lê só o banco local, sem presumir sistema legado? Integração externa só leitura e com spec? | ✅ Colunas de origem removidas (R2); a API é só leitura e está especificada nesta spec (FR-025–031, [api-pull](contracts/api-pull.md)) |
| II | O sistema não corrige o dado | Nenhuma correção/complementação/inferência? Divergência vira pendência com referência? | ✅ Carga só valida e rejeita; divergência e "removido" viram `carga_ocorrencia` com posição; edição manual removida (R7). A pendência formal completa é da spec `001-registro-divergencias` |
| III | O que é calculado não se armazena | Nada derivado persistido? Vigente = `data_fim` vazia? | ✅ Sem colunas derivadas; vigente derivado; regras de cálculo inalteradas com casos homologados como aceite |
| IV | Matrícula + vínculo é a chave | Históricos por `matricula` + `numero_vinculo`? | ✅ Chave natural do vínculo e FKs dos históricos e documentos (R1) |
| V | Documento reflete o banco e declara limites | Determinístico? Vazios pela regra? Avisa incompleto? Modelo com spec de campos/fonte/cálculo? | ✅ Só o cabeçalho muda, com tabela de campos/fontes/vazios na spec; nova versão de modelo com aprovação formal |
| VI | Dossiê físico fora das três tabelas | Dossiês fora da importação e tabelas? | ✅ Nada de dossiê nesta feature |
| VII | Dados pessoais com acesso mínimo | Dados pessoais só onde necessários? Emissão registrada? | ✅ Campos sensíveis novos cifrados (R4); relatórios de carga sem dado pessoal; registro de emissão mantido com matrícula e vínculo |

**Restrições de modelagem**: ✅ `data-model.md` criado como contrato; CPF só números e
único (HMAC); `tipo` dos históricos definido nesta spec; datas DATA; valores DECIMAL(15,2).

**Gates de fluxo**: ✅ spec sem `[NEEDS CLARIFICATION]`. Decisões R5 (eventos), R6
(períodos IPAM só do rascunho) e R7 (sem edição manual) confirmadas pelo responsável em
25/11/2026. PB/PV mapeados para os tipos novos `INCORPORACAO_PUBLICA` e
`INCORPORACAO_PRIVADA` (R6). ⚠️ Resta **(confirmar com a área)** se `LICENCA_PREMIO` cobre
a licença-prêmio contada como tempo (R6), antes da fatia 4; não bloqueia as fatias 1 a 3.

**Re-check pós-design**: ✅ o desenho de [data-model.md](data-model.md) e dos
[contratos](contracts/) mantém todos os gates; nenhuma violação a justificar.

## Project Structure

### Documentation (this feature)

```text
specs/000-baseline/
├── spec.md
├── plan.md                      # este arquivo
├── research.md                  # decisões R1–R12
├── data-model.md                # dicionário de dados contratual
├── quickstart.md                # roteiros de validação
├── contracts/
│   ├── layout-carga.md          # arquivos da importação (canal arquivo)
│   ├── api-pull.md              # API externa do pull (canal api)
│   ├── usuarios-e-instalacao.md # exportar usuários + setup com usuários
│   └── troca-producao.md        # roteiro guiado e reversão
├── checklists/requirements.md
└── tasks.md                     # gerado por /speckit-tasks
```

### Source Code (repository root)

```text
apps/api/src/
├── esquema/esquema.sql          # REESCRITO no modelo novo
├── setup/                       # instalador: importar usuários; exportar-usuarios; recriar-banco
├── servidores/                  # busca CPF→matrícula→vínculo, ficha, referências (históricos)
├── importacao/                  # importação única: pacote, validação, gravação, carga, desfazer
├── sincronizacao/               # pull: agendamento 12 h/horários, contrato novo → importação única
├── documentos/                  # DOF/DTC por matricula+numero_vinculo; prova de revisão nova
├── calculos/                    # leitura do vínculo no modelo novo (motor inalterado)
└── seguranca/                   # mantido
packages/
├── contratos/src/               # servidores, importacao, sincronizacao, historico reescritos
├── templates/src/               # cabeçalho v3 de DOF e DTCs (Matrícula/Vínculo/Situação, CPF titular/dependente)
└── calculo/                     # inalterado
apps/web/src/
├── cadastro/                    # busca e ficha por matrícula/vínculo; editor e histórico editável removidos
├── transferencia/               # tela da importação única (arquivo + situação do pull); Legado removido
└── dof/, dtc/, documentos/      # seleção de vínculo e cabeçalho novos
referencias/modelos-importacao/  # modelos sintéticos do layout novo
tests/                           # suítes adaptadas; apoio/ com dados sintéticos do modelo novo
docs/                            # INSTALACAO, OPERACAO, DADOS_E_IMPORTACAO, ARQUITETURA atualizados
```

**Structure Decision**: mantém o monólito modular existente; nenhum projeto ou pacote novo.
Remoções: `apps/api/src/importacao/{promocao-legado,planilha-legado,legado,...}`,
formatos antigos de importação e XML v1, `apps/web/src/transferencia/promocao-legado.tsx`,
`apps/web/src/cadastro/{editor-cadastro,historico-servidor,transferencia-historico,sugestoes-cadastro}.tsx`
e respectivos contratos e testes (R7, R11).

## Fatias de entrega

Cada fatia é completa (banco → contrato → API → tela → testes) e deixa a suíte verde.

| Fatia | Conteúdo | Histórias | Depende de |
| --- | --- | --- | --- |
| 1 | Esquema novo + dicionário + instalador (usuários importáveis, `exportar-usuarios`) + teste de estrutura | US1 | — |
| 2 | Importação única por arquivo: layout, validação, gravação, carga, desfazer, modelos sintéticos; remoção do Legado e formatos antigos | US4 | 1 |
| 3 | Busca CPF → matrícula → vínculo, ficha e referências pelos históricos; remoção da edição manual | US3 | 1, 2 (dados de teste) |
| 4 | Documentos e cálculo reapontados; prova de revisão nova; modelos v3 de cabeçalho | US5 | 3; confirmação da licença-prêmio (R6) |
| 5 | Pull da API: contrato novo, agendamento 12 h/horários, recuperação, aviso, integração na importação única | US6 | 2 |
| 6 | `recriar-banco` + ensaio da troca com reversão + documentação operacional | US2 | 1–5 |
| 7 | Execução na Produção (com autorização explícita e modelos v3 aprovados) | US2 | 6 |

A troca da Produção (US2, P1) é a **última** a executar: a Produção atual continua
funcionando até que todo o código do modelo novo esteja pronto e ensaiado.

## Riscos

| Risco | Mitigação |
| --- | --- |
| Regressão de cálculo ao reapontar documentos | Motor intocado; casos homologados como teste de aceitação (SC-006) |
| Emissão bloqueada após a troca até aprovar modelos v3 | Aprovar v3 antes da fatia 7; a troca só acontece depois |
| Perda de dado na troca | Backup verificado por restauração completa + configuração arquivada + reversão ensaiada |
| Remoção da edição manual surpreender operadores | Decisão R7 confirmada; comunicar aos operadores antes da troca |
| API real diferente do contrato esperado | Contrato isolado no cliente do pull; ajuste por spec quando a API real existir |

## Complexity Tracking

Sem violações da constituição a justificar.
