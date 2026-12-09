<!--
Sync Impact Report
- Versão: 2.0.0 → 2.1.0 (MINOR: acrescenta a seção "Qualidade de código")
- Situação: PROPOSTA de emenda, para o PR que altera este arquivo. Vale quando o PR for aprovado.
- Justificativa: pedido do responsável em 09/12/2026 de aplicar rigorosamente uma política de
  Clean Code, valendo para todo código novo ou editado, com o legado refatorado em fatias e a
  verificação automática por ESLint e Prettier no CI.
- Princípios alterados: nenhum.
- Seções acrescentadas: "Qualidade de código" (regras Q1 a Q13).
- Templates e documentos (2.1.0):
  ✅ .specify/templates/plan-template.md: linha "Q" no Constitution Check e versão citada
  ✅ docs/QUALIDADE_CODIGO.md: como cada regra é verificada, a dívida registrada e as fatias
     de refatoração do legado
  ✅ eslint.config.mjs, .prettierrc.json, eslint-suppressions.json e .github/workflows/ci.yml
- Relatório da emenda anterior (2.0.0), mantido para referência:
  - Versão: 1.0.1 → 2.0.0 (MAJOR: redefine os princípios I, II, III e VI)
  - Situação: aprovada no PR #19 (merge 5a0b6aa2, 04/12/2026).
  - Justificativa: decisões do responsável de 04/12/2026 sobre a importação única da base de 18
    tabelas (DI-1 a DI-11 em docs/DADOS_SISDOC.md, seção 6). A base foi construída a partir da
    documentação extraída do SIARH e traz campo de origem nos atos, referências a dossiês
    digitalizados e valores calculados prontos; a decisão também manda normalizar formatos óbvios.
  - Princípios alterados:
    I. Fonte única: o banco local → admite o campo de origem que a própria fonte traz como dado
       do registro (ex.: ato_funcional.origem), gravado como veio (DI-7). O uso dele (exibir,
       filtrar, cálculo) fica para a spec da importação.
       Revê a decisão de 25/11/2026 ("sem campo de origem").
    II. O sistema não corrige o dado → admite normalização de FORMATO determinística, com aviso e
       valor original registrado; continua proibido corrigir, completar ou inferir conteúdo (DI-4).
    III. O que é calculado não se armazena → distingue valor calculado recebido da origem
       (armazenado como dado de origem e conferido por recálculo) de valor derivado pelo SisDoc
       (continua não armazenado) (DI-5).
    VI. Dossiê físico fora das três tabelas → "Dossiê físico: só referências". As imagens
       continuam fora; a importação pode trazer referências às páginas e a origem dos atos (DI-7).
       O texto do OCR não é tratado na emenda: depende da pendência P4.
  - Seções acrescentadas ou removidas: nenhuma.
- Templates e documentos:
  ✅ .specify/templates/plan-template.md: perguntas dos gates I, II, III e VI e versão citada
  ✅ .specify/templates/spec-template.md e .specify/templates/tasks-template.md: sem mudança
     (a frase "o sistema não corrige nem infere dado" continua valendo para o conteúdo)
  ✅ docs/DADOS_E_IMPORTACAO.md, docs/DADOS_SISDOC.md, docs/BASE_FICTICIA.md, docs/ROADMAP.md:
     decisões e regras da importação única
  ✅ specs/002-telas-operador/spec.md, plan.md e tasks.md: fatia 13 e Constitution Check
  ✅ docs/ia/INVARIANTES.md (IMP-03), docs/ia/CONTEXTO.md, docs/ARQUITETURA.md e
     docs/decisoes/dados-importacao-e-sincronizacao.md: nota de que o sistema atual segue sem
     campo de origem até a spec da importação
  ⚠ specs/000-baseline/data-model.md: muda só junto com a implementação, pela spec da
     importação da base de 18 tabelas (restrição de modelagem)
- Histórico: 1.0.0 (2026-11-24) ratificação inicial; 1.0.1 (2026-11-26) PATCH do relatório de
  pendências (specs/000-baseline/data-model.md passou a existir); 2.0.0 (2026-12-04) importação
  única da base de 18 tabelas; 2.1.0 (2026-12-09) seção "Qualidade de código".
- Pendências:
  TODO(RATIFICACAO_SEMAD): ratificação formal pela SEMAD; a data abaixo é a de adoção no
  repositório.
  TODO(PRINCIPIO_VII): o princípio VII foi acrescentado nesta constituição e não consta no
  documento de dados original; confirmar com a SEMAD.
  TODO(SPECS_REFERENCIADAS): specs/001-registro-divergencias ainda não existe no
  repositório (specs/000-baseline/data-model.md já existe desde a spec 000-baseline).
  TODO(SPEC_IMPORTACAO_18): a lista fechada de normalizações (II) e de valores recebidos
  conferidos por recálculo (III) fica na spec da importação da base de 18 tabelas, ainda não
  criada. Também ficam para ela o uso do campo de origem (I; proposta: fora de cálculo) e
  qual valor o documento usa, o recebido ou o recalculado (III).
  TODO(TEXTO_OCR): importar ou não documento_digitalizado.texto_ocr e o uso do conteúdo do
  OCR (pendência P4 em docs/DADOS_SISDOC.md, seção 6; recomendação: não importar).
-->

# Constituição do SisDOC

Sistema interno de emissão de DOFs e DTCs da Prefeitura Municipal de São Luís (SEMAD).
Esta constituição vale para toda spec, plano, tarefa e código do SisDOC. Em caso de conflito
entre uma spec e esta constituição, vale a constituição até que ela seja emendada.

## Princípios fundamentais

### I. Fonte única: o banco local

- O SisDOC lê exclusivamente o banco local, alimentado pela importação.
- O banco é um só: não há separação por período. Nenhuma feature pode presumir que sabe de qual
  sistema legado veio um registro.
- Um campo de origem só existe quando a própria fonte o traz como dado do registro (por
  exemplo, `ato_funcional.origem`: SIARH, DOSSIÊ FÍSICO ou CADASTRO MANUAL). Ele é gravado como
  veio.
- Qualquer integração com outro sistema (por exemplo, o de dossiês digitalizados) é somente
  leitura ou link, e precisa de spec própria antes de ser implementada.

**Por quê:** os documentos emitidos têm efeito jurídico e previdenciário. Uma fonte única
torna o documento reproduzível e auditável.

### II. O sistema não corrige o dado

- É proibida qualquer correção, complementação ou inferência automática do conteúdo de dado
  funcional ou financeiro.
- Exceção: a importação pode normalizar o **formato** de um valor quando a conversão é
  determinística e não muda o conteúdo (por exemplo, data `dd/mm/aaaa`, vírgula decimal,
  espaços nas pontas, máscara ou zeros à esquerda do CPF, codificação recuperável sem resíduo).
  Toda normalização gera ocorrência com o valor original. A lista fechada fica na spec da
  importação; o que não se converte com segurança é rejeitado.
- Regras de validação apenas sinalizam ou rejeitam. Toda divergência detectada vira pendência
  (spec `001-registro-divergencias`), com referência ao registro que a originou.
- A correção acontece na origem, por processo formal, e chega ao banco pelo fluxo de carga.

**Por quê:** um valor "consertado" pelo sistema é indistinguível de um valor real. Errar
para o lado de sinalizar é recuperável; errar para o lado de corrigir não é. Normalizar o
formato com registro não esconde nada: o valor original continua consultável.

### III. O que é calculado não se armazena

- O SisDOC não armazena o que ele mesmo deriva: idade, tempo de serviço (bruto, descontos e
  líquido), mapa anual, indicador de vigente e salário base vigente.
- Valor calculado que a origem envia pronto (por exemplo, nota final, média de avaliações, fim
  previsto do estágio) é dado da origem: é gravado como recebido, identificado como tal, e
  conferido por recálculo na importação. Diferença vira ocorrência; o SisDOC não substitui o
  valor recebido pelo recalculado.
- "Vigente" significa `data_fim` vazia. Não existe coluna de vigência.
- Toda regra de cálculo fica escrita na spec que a usa, com exemplos numéricos que servem de
  teste de aceitação.

**Por quê:** valor derivado armazenado envelhece e diverge da base que o gerou. O valor
recebido é fato da origem, e o recálculo mostra quando ele diverge.

### IV. Matrícula + vínculo é a chave

- Todo registro de histórico funcional ou financeiro pertence a um vínculo
  (`matricula` + `numero_vinculo`).
- Nenhum documento soma ou mistura vínculos sem declarar isso explicitamente no próprio
  documento.

### V. O documento reflete o banco e declara seus limites

- Mesmos dados geram o mesmo documento.
- Campos vazios seguem a regra de exibição do dicionário ("Não consta", "Não filiado" etc.).
  Nunca se exibe valor inventado.
- Quando o histórico pode estar incompleto (vínculo anterior à informatização ou pendência
  aberta que afete o documento), o documento informa isso.
- Nenhum modelo de documento (ficha funcional, histórico funcional completo, DOF/DTC IPAM,
  comissionado, INSS) vai para produção sem spec com a lista exata de campos, a fonte de cada
  campo e as regras de cálculo.

### VI. Dossiê físico: só referências

- Os dossiês físicos anteriores à informatização são digitalizados e mantidos em sistema
  separado, como imagens.
- As imagens não entram na importação nem nas tabelas. A importação pode trazer referências às
  páginas digitalizadas (caminho, página, tipo, situação e conferência do OCR) e o campo de
  origem dos atos (princípio I).
- O SisDOC pode, no máximo, apontar para o dossiê.

### VII. Dados pessoais com acesso mínimo *(acrescentado nesta constituição)*

- CPF, RG, título de eleitor, PIS/PASEP, dados bancários, endereço e dependentes são dados
  pessoais (LGPD) e só aparecem nos documentos e telas que precisam deles.
- Toda emissão de documento é registrada (quem emitiu, quando, para qual matrícula e vínculo).

## Restrições de modelagem

- O dicionário de dados em `specs/000-baseline/data-model.md` é o contrato. Mudança de
  coluna, tipo, tamanho ou obrigatoriedade exige atualizar esse arquivo no mesmo PR.
- CPF é armazenado só com números e é único.
- Os valores de `tipo` do histórico funcional e do histórico financeiro só mudam por spec.
- Datas são DATA, nunca texto. Valores monetários são DECIMAL(15,2).

## Qualidade de código

Vale para todo código novo ou editado (produção, testes e scripts). O código anterior a esta
seção é trazido para dentro dela em fatias de refatoração, sem mudança de comportamento; a
dívida fica registrada em `eslint-suppressions.json` e só pode diminuir. Como cada regra é
verificada e a ordem das fatias estão em `docs/QUALIDADE_CODIGO.md`.

- **Q1. Tamanho.** Arquivo com até 300 linhas de código; função legível de uma vez, com até
  60 linhas. Passou disso, divide-se por responsabilidade.
- **Q2. Responsabilidade única.** Cada classe, componente ou módulo tem uma responsabilidade e
  fica no próprio arquivo; uma classe por arquivo.
- **Q3. Nomes buscáveis.** Nomes específicos e descritivos, fáceis de achar por busca textual.
  Proibidos nomes genéricos (`helper`, `utils`, `handle`, `temp`) e abreviações ambíguas.
- **Q4. Comentários de contexto.** Comentário explica o porquê (regra de negócio, decisão não
  óbvia, restrição técnica); nunca repete o que o código diz.
- **Q5. Tipagem explícita.** Tipos declarados nas assinaturas exportadas e nas estruturas
  públicas; `any` é proibido.
- **Q6. DRY sem abstração prematura.** Comportamento ou regra repetidos de fato viram função ou
  módulo compartilhado; caso único não ganha abstração.
- **Q7. TDD.** Funcionalidade nova ou correção começa pelo teste que falha pelo motivo esperado;
  depois o código mínimo; depois a refatoração com os testes verdes.
- **Q8. Pastas previsíveis.** Arquivos organizados por domínio e camada, seguindo a estrutura
  existente (`apps/api/src/<domínio>`, `apps/web/src/<área>`, `packages/<pacote>`, `tests`).
- **Q9. Injeção de dependência.** Banco, clientes HTTP, relógio, logger e repositórios chegam
  por construtor ou parâmetro, nunca instanciados dentro da regra.
- **Q10. Pouco aninhamento.** No máximo 2 níveis de blocos; guard clauses e retorno antecipado
  em vez de `else` desnecessário.
- **Q11. Erros com contexto.** Erro de validação, formato ou estado diz o que foi recebido
  (quando seguro), o que era esperado e onde; erro relançado preserva a causa. Nunca expõe dado
  pessoal (princípio VII).
- **Q12. Formatação automática.** Prettier e ESLint do repositório; o CI recusa código fora
  deles.
- **Q13. Logs estruturados.** Log com campos nomeados e identificadores da operação ou entidade,
  sem frases montadas por concatenação; nunca segredo, senha, token ou dado pessoal.

Refatoração do legado não muda comportamento: a suíte completa passa antes e depois, e os
modelos de documento aprovados (princípio V) continuam produzindo o mesmo PDF.

## Fluxo de desenvolvimento (SDD)

1. `/speckit-constitution`: mantém este arquivo.
2. `/speckit-specify`: gera `spec.md` (o quê e por quê, sem tecnologia).
3. `/speckit-clarify`: responde os `[NEEDS CLARIFICATION]`. Nenhuma spec segue para o plano
   com marcador aberto.
4. `/speckit-plan`: gera `plan.md`, `research.md`, `data-model.md` e contratos. O plano
   passa pelo *Constitution Check* (princípios I a VII).
5. `/speckit-tasks`: gera `tasks.md`.
6. `/speckit-analyze`: confere coerência entre spec, plano e tarefas.
7. `/speckit-implement`: implementa.

**Gates:**

- Clarificações sobre o significado de um dado são respondidas por quem tem autoridade sobre
  ele (gestão de pessoas, folha, previdência), não pela equipe de desenvolvimento.
- Toda regra de validação de dados é testada contra uma amostra real antes de ser ativada.
- Todo documento novo ou alterado é conferido, campo a campo, contra pelo menos um dossiê real.

## Governança

- Emendas são feitas por PR que altera este arquivo, com justificativa e atualização do
  Sync Impact Report.
- Versionamento semântico: MAJOR remove ou redefine um princípio; MINOR acrescenta princípio
  ou seção; PATCH ajusta redação.
- Toda revisão de PR verifica a conformidade com esta constituição, inclusive a seção
  "Qualidade de código".

**Versão**: 2.1.0 | **Ratificada**: 2026-11-24 | **Última emenda**: 2026-12-09
