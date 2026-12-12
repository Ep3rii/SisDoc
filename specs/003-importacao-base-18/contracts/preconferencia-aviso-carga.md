# Contrato: aviso de carga em andamento nos documentos (US3 cenas 5 e 6, FR-049, FR-050)

Decisão em [research.md](../research.md) R23. Padrão, a confirmar (FR-050).

## 1. Pré-conferência da DOF e da DTC

- Fonte: `apps/api/src/documentos/preconferencia.ts` e
  `verificacoes-preconferencia-dof.ts`.
- Quando existe carga em `gravando` ou `interrompida`, a pré-conferência acrescenta um **aviso**
  (não bloqueio), ao lado do aviso de idade dos dados que já existe:
  - `gravando`: "Uma importação está gravando dados. Os dados deste vínculo podem mudar até ela
    terminar.";
  - `interrompida`: "Uma importação foi interrompida e não terminou. Os dados podem estar
    incompletos até ela ser retomada ou desfeita."
- O código do aviso é novo e estável (`carga_em_andamento`, `carga_interrompida`), para os
  testes e a tela.
- Preparar, conferir e emitir DOF e DTC seguem normais (FR-050).

## 2. O que não muda

- O snapshot da emissão e o PDF de documento emitido (FR-049; princípio V).
- A regra de idade dos dados (última carga que gravou o vínculo; aviso acima de 24 h).
- A prova de revisão dos rascunhos: um lote que altera o vínculo sobe `revisao_fonte`, como
  qualquer carga, e a tela mostra "Dados mudaram" como hoje.

## 3. Testes

`tests/preconferencia-dof.test.ts` e os testes de DTC ganham os dois casos (gravando e
interrompida), mais o caso sem carga, que continua sem o aviso.
