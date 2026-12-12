# Contrato: de-para e catálogo de regras versionados (FR-008, FR-032, FR-064, FR-068)

Interface interna, mas contratual: é o que o responsável aprova por revisão de PR e o que cada
carga registra. Decisão em [research.md](../research.md) R16.

## 1. Onde ficam

| Artefato  | Arquivo                                                     | Conteúdo                                                                                                                                                                         |
| --------- | ----------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Planilhas | `packages/contratos/src/importacao-base/planilhas.ts`       | As 18 planilhas: nome do arquivo, grupo da tela, campos na ordem do dicionário, tipo, obrigatoriedade, tamanho e se é sensível                                                   |
| De-para   | `packages/contratos/src/importacao-base/depara.ts`          | `VERSAO_DEPARA` e, por planilha e campo: destino (`tabela.coluna`), `so_cruzamento` ou `por_correspondencia` (tipo da correspondência)                                           |
| Catálogo  | `packages/contratos/src/importacao-base/catalogo-regras.ts` | `VERSAO_CATALOGO` e, por regra: código, etapa (`pacote`, `a` a `f`), planilhas, campo, condição (texto), efeito, "O que fazer", situação (`ativa`, `proposta` ou `condicionada`) |

`proposta`: R6 e R7, até a P7. `condicionada`: N37, que só roda com `base_ipam` aprovada. Regras
ligadas a pendências sem decisão (art. 39 da P12; DIV-17 da P7) não entram no catálogo.

## 2. Regras de versionamento

- Mudou o conteúdo, muda a versão. Um teste (`tests/importacao-base-versoes.test.ts`) guarda o
  SHA-256 de cada versão e falha se o conteúdo mudar com a mesma versão.
- Na primeira conferência de uma versão, a API grava em `importacao.versao_artefato` tipo, versão,
  SHA-256 e conteúdo em JSON. A tabela é imutável.
- Cada carga registra `versao_depara`, `versao_catalogo` e a versão de cada correspondência
  (FR-064). O detalhe da carga mostra as três ([importacoes-api.md](importacoes-api.md), seção 3).

## 3. Testes que o contrato exige

| Teste                     | O que confere                                                                                                                                                               |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Cobertura do de-para      | Cada um dos 214 campos do dicionário (`docs/DADOS_SISDOC.md`, seção 5) tem exatamente um destino, `so_cruzamento` ou `por_correspondencia`; registra as contagens da versão |
| Destinos existem          | Cada `tabela.coluna` de destino existe no `esquema.sql`, com tamanho maior ou igual ao da regra G13                                                                         |
| Cobertura do catálogo     | Toda regra `ativa` ou `proposta` tem um teste que a dispara e um que não a dispara, com dados sintéticos                                                                    |
| Efeito por regra          | O efeito do catálogo é o da fonte detalhada (normaliza, rejeita, aviso, divergente, recusa)                                                                                 |
| Quadro de erros injetados | Cada tipo de erro da base suja aponta a regra do quadro da fonte detalhada                                                                                                  |

## 4. Ativação (FR-068, SC-012)

O resultado do teste de cada regra contra a amostra real é registrado em
`specs/003-importacao-base-18/ativacao-regras.md` (só regra, data, linhas da amostra, marcações,
conclusão; nenhum valor). Regra que falhar volta para revisão da spec. A liberação na Produção
depende desse registro completo ([research.md](../research.md) R22).
