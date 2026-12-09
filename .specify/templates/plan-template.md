# Implementation Plan: [FEATURE]

**Branch**: `[###-feature-name]` | **Date**: [DATE] | **Spec**: [link]

**Input**: Feature specification from `/specs/[###-feature-name]/spec.md`

**Note**: This template is filled in by the `/speckit-plan` command; its definition describes the execution workflow.

## Summary

[Extract from feature spec: primary requirement + technical approach from research]

## Technical Context

<!--
  ACTION REQUIRED: Replace the content in this section with the technical details
  for the project. The structure here is presented in advisory capacity to guide
  the iteration process.
-->

**Language/Version**: [e.g., Python 3.11, Swift 5.9, Rust 1.75 or NEEDS CLARIFICATION]

**Primary Dependencies**: [e.g., FastAPI, UIKit, LLVM or NEEDS CLARIFICATION]

**Storage**: [if applicable, e.g., PostgreSQL, CoreData, files or N/A]

**Testing**: [e.g., pytest, XCTest, cargo test or NEEDS CLARIFICATION]

**Target Platform**: [e.g., Linux server, iOS 15+, WASM or NEEDS CLARIFICATION]

**Project Type**: [e.g., library/cli/web-service/mobile-app/compiler/desktop-app or NEEDS CLARIFICATION]

**Performance Goals**: [domain-specific, e.g., 1000 req/s, 10k lines/sec, 60 fps or NEEDS CLARIFICATION]

**Constraints**: [domain-specific, e.g., <200ms p95, <100MB memory, offline-capable or NEEDS CLARIFICATION]

**Scale/Scope**: [domain-specific, e.g., 10k users, 1M LOC, 50 screens or NEEDS CLARIFICATION]

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

Fonte: `.specify/memory/constitution.md` (v2.1.0). Marque cada gate como ✅ (cumpre),
❌ (viola: justificar em *Complexity Tracking*) ou N/A (com motivo).

| # | Princípio | Pergunta de verificação | Status |
|---|-----------|-------------------------|--------|
| I | Fonte única: o banco local | A feature lê só o banco local, sem presumir sistema legado de origem? Campo de origem só quando a própria fonte o traz, gravado como veio? Integração externa é só leitura/link e tem spec própria? | |
| II | O sistema não corrige o dado | Nenhuma correção, complementação ou inferência automática de conteúdo? Normalização só de formato, determinística, com aviso e valor original registrado? Divergências viram pendência (`001-registro-divergencias`) com referência ao registro? | |
| III | O que é calculado não se armazena | Nada derivado pelo SisDoc (idade, tempo de serviço, mapa anual, vigente, salário base vigente) é persistido? Valor calculado recebido da origem é gravado como tal e conferido por recálculo? "Vigente" = `data_fim` vazia? Regras de cálculo com exemplos numéricos na spec? | |
| IV | Matrícula + vínculo é a chave | Todo histórico funcional/financeiro é tratado por `matricula` + `numero_vinculo`? Soma de vínculos, se houver, é declarada no documento? | |
| V | O documento reflete o banco e declara seus limites | Saída determinística? Campos vazios seguem a regra do dicionário? Documento avisa histórico possivelmente incompleto? Modelo de documento tem spec com campos, fonte e cálculo? | |
| VI | Dossiê físico: só referências | As imagens dos dossiês ficam fora da importação e das tabelas, só com referência ou link? | |
| VII | Dados pessoais com acesso mínimo | Dados pessoais (CPF, RG, título, PIS/PASEP, bancários, endereço, dependentes) só onde necessários? Emissão registrada (quem, quando, matrícula, vínculo)? | |
| Q | Qualidade de código (Q1–Q13) | Os arquivos novos ou alterados cabem nos limites (300 linhas por arquivo, 60 por função, 2 níveis de aninhamento, uma classe por arquivo)? Tarefas começam pelo teste (TDD)? Dependências injetadas? Erros com contexto e logs estruturados sem dado pessoal? Algum arquivo da dívida (`eslint-suppressions.json`) tocado pela feature sai mais limpo do que entrou? | |

**Restrições de modelagem**: mudanças de coluna/tipo/tamanho/obrigatoriedade atualizam
`specs/000-baseline/data-model.md` no mesmo PR; CPF só números e único; `tipo` dos históricos
só muda por spec; datas como DATA; valores monetários DECIMAL(15,2).

**Gates de fluxo**: nenhum `[NEEDS CLARIFICATION]` aberto na spec; clarificações sobre
significado de dado respondidas pela área responsável (gestão de pessoas, folha, previdência).

## Project Structure

### Documentation (this feature)

```text
specs/[###-feature]/
├── plan.md              # This file (/speckit-plan command output)
├── research.md          # Phase 0 output (/speckit-plan command)
├── data-model.md        # Phase 1 output (/speckit-plan command)
├── quickstart.md        # Phase 1 output (/speckit-plan command)
├── contracts/           # Phase 1 output (/speckit-plan command)
└── tasks.md             # Phase 2 output (/speckit-tasks command - NOT created by /speckit-plan)
```

### Source Code (repository root)
<!--
  ACTION REQUIRED: Replace the placeholder tree below with the concrete layout
  for this feature. Delete unused options and expand the chosen structure with
  real paths (e.g., apps/admin, packages/something). The delivered plan must
  not include Option labels.
-->

```text
# [REMOVE IF UNUSED] Option 1: Single project (DEFAULT)
src/
├── models/
├── services/
├── cli/
└── lib/

tests/
├── contract/
├── integration/
└── unit/

# [REMOVE IF UNUSED] Option 2: Web application (when "frontend" + "backend" detected)
backend/
├── src/
│   ├── models/
│   ├── services/
│   └── api/
└── tests/

frontend/
├── src/
│   ├── components/
│   ├── pages/
│   └── services/
└── tests/

# [REMOVE IF UNUSED] Option 3: Mobile + API (when "iOS/Android" detected)
api/
└── [same as backend above]

ios/ or android/
└── [platform-specific structure: feature modules, UI flows, platform tests]
```

**Structure Decision**: [Document the selected structure and reference the real
directories captured above]

## Complexity Tracking

> **Fill ONLY if Constitution Check has violations that must be justified**

| Violation | Why Needed | Simpler Alternative Rejected Because |
|-----------|------------|-------------------------------------|
| [e.g., 4th project] | [current need] | [why 3 projects insufficient] |
| [e.g., Repository pattern] | [specific problem] | [why direct DB access insufficient] |
