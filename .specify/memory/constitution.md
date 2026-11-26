<!--
Sync Impact Report
- Versão: 1.0.0 → 1.0.1 (PATCH: só o relatório de pendências muda; nenhum princípio ou seção
  foi alterado)
- Alteração: resolvida a parte de TODO(SPECS_REFERENCIADAS) referente a 000-baseline.
  specs/000-baseline/data-model.md agora existe e é o dicionário de dados citado em
  "Restrições de modelagem". specs/001-registro-divergencias continua inexistente, e a
  pendência fica restrita a ele.
- Princípios alterados: nenhum
- Seções acrescentadas ou removidas: nenhuma
- Templates:
  ✅ .specify/templates/plan-template.md: sem mudança (o gate II continua citando
     001-registro-divergencias, que segue pendente)
  ✅ .specify/templates/spec-template.md e .specify/templates/tasks-template.md: sem mudança
  ✅ README.md e docs/: sem mudança nesta emenda
- Histórico: 1.0.0 (2026-11-24) foi a ratificação inicial, com os princípios I a VII, as
  seções Restrições de modelagem, Fluxo de desenvolvimento (SDD) e Governança, e os
  templates do spec-kit alinhados.
- Pendências:
  TODO(RATIFICACAO_SEMAD): ratificação formal pela SEMAD; a data abaixo é a de adoção no
  repositório.
  TODO(PRINCIPIO_VII): o princípio VII foi acrescentado nesta constituição e não consta no
  documento de dados original; confirmar com a SEMAD.
  TODO(SPECS_REFERENCIADAS): specs/001-registro-divergencias ainda não existe no
  repositório (specs/000-baseline/data-model.md já existe desde a spec 000-baseline).
-->

# Constituição do SisDOC

Sistema interno de emissão de DOFs e DTCs da Prefeitura Municipal de São Luís (SEMAD).
Esta constituição vale para toda spec, plano, tarefa e código do SisDOC. Em caso de conflito
entre uma spec e esta constituição, vale a constituição até que ela seja emendada.

## Princípios fundamentais

### I. Fonte única: o banco local

- O SisDOC lê exclusivamente o banco local, alimentado pela importação dos sistemas anteriores.
- O banco é um só: não há separação por período nem campo de origem. Nenhuma feature pode
  presumir que sabe de qual sistema legado veio um registro.
- Qualquer integração com outro sistema (por exemplo, o de dossiês digitalizados) é somente
  leitura ou link, e precisa de spec própria antes de ser implementada.

**Por quê:** os documentos emitidos têm efeito jurídico e previdenciário. Uma fonte única
torna o documento reproduzível e auditável.

### II. O sistema não corrige o dado

- É proibida qualquer correção, complementação ou inferência automática de dado funcional
  ou financeiro.
- Regras de validação apenas sinalizam. Toda divergência detectada vira pendência
  (spec `001-registro-divergencias`), com referência ao registro que a originou.
- A correção acontece na origem, por processo formal, e chega ao banco pelo fluxo de carga.

**Por quê:** um valor "consertado" pelo sistema é indistinguível de um valor real. Errar
para o lado de sinalizar é recuperável; errar para o lado de corrigir não é.

### III. O que é calculado não se armazena

- Não são armazenados: idade, tempo de serviço (bruto, descontos e líquido), mapa anual,
  indicador de vigente e salário base vigente.
- "Vigente" significa `data_fim` vazia. Não existe coluna de vigência.
- Toda regra de cálculo fica escrita na spec do documento que a usa, com exemplos numéricos
  que servem de teste de aceitação.

**Por quê:** valor derivado armazenado envelhece e diverge da base que o gerou.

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

### VI. Dossiê físico fica fora das três tabelas

- Os dossiês físicos anteriores à informatização são digitalizados e mantidos em sistema
  separado, como imagens.
- Eles não entram na importação nem nas tabelas de dados funcionais, histórico funcional e
  histórico financeiro. O SisDOC pode, no máximo, apontar para eles.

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
- Toda revisão de PR verifica a conformidade com esta constituição.

**Versão**: 1.0.1 | **Ratificada**: 2026-11-24 | **Última emenda**: 2026-11-26
