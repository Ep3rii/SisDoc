// Regras da etapa (c) em SQL (spec 003, FR-011, FR-027, FR-028; research.md R7): referências entre tabelas.
// As rejeições vêm por nível (vínculo, filhas, notas e lançamentos), com a cascata entre um nível e outro; K11,
// K16, K18, K22 e K23 só avisam e o valor recebido segue no preparo. N15 roda depois de K8 e K9.
import type { NomePlanilha } from '@sisdoc/contratos';
import type { RegraSql } from '../regra-sql';
import { VALIDA } from '../sql-preparo';

/** Existe linha válida de `planilha` (alias `v`) que cumpre `junta`. */
function existeValida(planilha: NomePlanilha, junta: string): string {
  return `EXISTS (SELECT 1 FROM preparo.${planilha} v WHERE v.estado IN ${VALIDA} AND ${junta})`;
}

function referencia(
  regra: string,
  efeito: 'rejeitada' | 'aviso',
  [planilha, campo]: readonly [NomePlanilha, string],
  [alvo, chave]: readonly [NomePlanilha, string],
): RegraSql {
  return {
    regra,
    planilha,
    campo,
    efeito,
    condicao: `p.${campo} IS NOT NULL AND NOT ${existeValida(alvo, `v.${chave} = p.${campo}`)}`,
    valor: `p.${campo}`,
  };
}

const PAR_PESSOA = 'v.cod_pessoa = p.cod_pessoa AND v.cpf_hash = p.cpf_hash';

export const REGRAS_VINCULO_PESSOA: readonly RegraSql[] = [
  referencia('K8', 'rejeitada', ['vinculo', 'cod_pessoa'], ['pessoa', 'cod_pessoa']),
  {
    regra: 'K9',
    planilha: 'vinculo',
    campo: 'cod_pessoa, cpf',
    efeito: 'rejeitada',
    condicao: `${existeValida('pessoa', 'v.cod_pessoa = p.cod_pessoa')} AND NOT ${existeValida('pessoa', PAR_PESSOA)}`,
    valor: 'p.cod_pessoa',
  },
  {
    regra: 'N15',
    planilha: 'vinculo',
    campo: 'data_admissao',
    efeito: 'aviso',
    condicao: existeValida(
      'pessoa',
      `${PAR_PESSOA} AND date_part('year', age(p.data_admissao, v.data_nascimento)) NOT BETWEEN 16 AND 75`,
    ),
    valor: 'p.data_admissao',
  },
];

const FILHAS_DA_MATRICULA: readonly NomePlanilha[] = [
  'historico_vinculo',
  'historico_cargo',
  'ferias',
  'afastamento_licenca',
  'ato_funcional',
  'documento_digitalizado',
  'lancamento_financeiro',
  'estagio_probatorio',
  'avaliacao',
  'progressao',
  'promocao',
  'capacitacao_titulacao',
];

export const REGRAS_FILHAS: readonly RegraSql[] = [
  ...FILHAS_DA_MATRICULA.map((planilha) =>
    referencia('K10', 'rejeitada', [planilha, 'matricula'], ['vinculo', 'matricula']),
  ),
  referencia('K12', 'rejeitada', ['comissao_desenvolvimento', 'matricula_membro'], ['vinculo', 'matricula']),
];

export const REGRAS_REFERENCIAS: readonly RegraSql[] = [
  referencia('K13', 'rejeitada', ['avaliacao_fator', 'id_avaliacao'], ['avaliacao', 'id_avaliacao']),
  referencia('K14', 'rejeitada', ['avaliacao_fator', 'fator'], ['fator_avaliacao', 'cod_fator']),
  referencia('K15', 'rejeitada', ['lancamento_financeiro', 'cod_evento'], ['evento', 'cod_evento']),
];

/** Pares código e descrição do vínculo conferidos pela K23. */
const CODIGOS_DESCRITOS: readonly (readonly [string, string])[] = [
  ['cod_cargo_atual', 'cargo_atual'],
  ['cod_cargo_efetivo', 'cargo_efetivo'],
  ['cod_vinculo', 'vinculo'],
  ['mov_vacancia_cod', 'mov_vacancia'],
  ['cod_unidade', 'unidade'],
  ['cod_local', 'local'],
];

/** Códigos do vínculo (entre as linhas válidas) com mais de um valor em `descricao`, contando o vazio como valor. */
function codigoAmbiguo(codigo: string, descricao: string): string {
  return `p.${codigo} IN (SELECT ${codigo} FROM preparo.vinculo WHERE estado IN ${VALIDA} AND ${codigo} IS NOT NULL
                          GROUP BY ${codigo}
                         HAVING count(DISTINCT ${descricao}) + max(CASE WHEN ${descricao} IS NULL THEN 1 ELSE 0 END) > 1)`;
}

function k23(codigo: string, descricao: string): RegraSql {
  return {
    regra: 'K23',
    planilha: 'vinculo',
    campo: codigo,
    efeito: 'aviso',
    condicao: codigoAmbiguo(codigo, descricao),
    valor: `p.${codigo}`,
  };
}

/** K23: código com descrições diferentes, ou local em duas secretarias (unidades). */
const REGRAS_K23: readonly RegraSql[] = [
  ...CODIGOS_DESCRITOS.map(([codigo, descricao]) => k23(codigo, descricao)),
  k23('cod_local', 'cod_unidade'),
];

export const REGRAS_AVISOS_INTEGRIDADE: readonly RegraSql[] = [
  referencia('K11', 'aviso', ['avaliacao', 'avaliador_matricula'], ['vinculo', 'matricula']),
  referencia('K16', 'aviso', ['ato_funcional', 'id_documento'], ['documento_digitalizado', 'id_documento']),
  referencia('K16', 'aviso', ['capacitacao_titulacao', 'id_documento'], ['documento_digitalizado', 'id_documento']),
  {
    regra: 'K18',
    planilha: 'pessoa',
    campo: 'cpf',
    efeito: 'aviso',
    condicao: 'NOT EXISTS (SELECT 1 FROM preparo.vinculo v WHERE v.cod_pessoa = p.cod_pessoa)',
  },
  referencia('K22', 'aviso', ['documento_digitalizado', 'conferido_por'], ['vinculo', 'matricula']),
  ...REGRAS_K23,
];
