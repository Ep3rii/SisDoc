// Regras da etapa (b) em SQL (spec 003, R7): G4 e K4 a K7, K17, K19 a K21, K24 e K25. "Rejeita as duas" marca
// todas as linhas com a chave repetida; G4 vem antes de K17, então a primeira das cópias exatas continua.
import { PLANILHAS_BASE, type NomePlanilha } from '@sisdoc/contratos';
import type { RegraSql } from '../regra-sql';

/** A linha `p` está num grupo de `colunas` que, entre as linhas `formato_ok`, cumpre `haver`. */
export function emGrupo(planilha: NomePlanilha, colunas: readonly string[], haver = 'count(*) > 1'): string {
  const lista = colunas.join(', ');
  return `(${colunas.map((coluna) => `p.${coluna}`).join(', ')}) IN
    (SELECT ${lista} FROM preparo.${planilha} WHERE estado = 'formato_ok' GROUP BY ${lista} HAVING ${haver})`;
}

/** "Rejeita as duas": todas as linhas com a mesma chave preenchida. */
function rejeitaAsDuas(regra: string, planilha: NomePlanilha, colunas: readonly string[], haver?: string): RegraSql {
  const preenchidas = colunas.map((coluna) => `p.${coluna} IS NOT NULL`).join(' AND ');
  return {
    regra,
    planilha,
    campo: colunas.join(', ').replace('cpf_hash', 'cpf'),
    efeito: 'rejeitada',
    condicao: `${preenchidas} AND ${emGrupo(planilha, colunas, haver)}`,
    valor: colunas.map((coluna) => `p.${coluna}`).join(` || '/' || `),
  };
}

/** G4 por função de janela: entre as cópias exatas (mesmo resumo da linha bruta, no mesmo arquivo), só a primeira fica. */
export const REGRAS_G4: readonly RegraSql[] = PLANILHAS_BASE.map(({ nome }) => ({
  regra: 'G4',
  planilha: nome,
  campo: 'linha',
  efeito: 'rejeitada',
  condicao: `(coalesce(p.arquivo, 0), p.linha) IN
    (SELECT coalesce(arquivo, 0), linha
       FROM (SELECT arquivo, linha, row_number() OVER (PARTITION BY arquivo, resumo_bruto ORDER BY linha) AS ordem
               FROM preparo.${nome} WHERE estado = 'formato_ok') copias
      WHERE ordem > 1)`,
}));

export const REGRAS_CHAVES: readonly RegraSql[] = [
  {
    regra: 'K19',
    planilha: 'vinculo',
    campo: 'numfunc, numvinc',
    efeito: 'rejeitada',
    condicao: 'p.numfunc IS NULL OR p.numvinc IS NULL',
  },
  rejeitaAsDuas('K4', 'pessoa', ['cod_pessoa'], 'count(DISTINCT cpf_hash) > 1'),
  rejeitaAsDuas('K5', 'pessoa', ['cpf_hash'], 'count(DISTINCT cod_pessoa) > 1'),
  rejeitaAsDuas('K6', 'vinculo', ['matricula']),
  rejeitaAsDuas('K21', 'vinculo', ['numfunc', 'numvinc']),
  rejeitaAsDuas('K24', 'vinculo', ['id_funcionario']),
  {
    regra: 'K20',
    planilha: 'vinculo',
    campo: 'numfunc',
    efeito: 'rejeitada',
    condicao: `${emGrupo('vinculo', ['numfunc'], 'count(DISTINCT cpf_hash) > 1')}
           OR ${emGrupo('vinculo', ['cpf_hash'], 'count(DISTINCT numfunc) > 1')}`,
    valor: 'p.numfunc',
  },
  {
    regra: 'K7',
    planilha: 'vinculo',
    campo: 'matricula',
    efeito: 'aviso',
    condicao: `p.matricula !~ '^[0-9]{7}$'`,
    valor: 'p.matricula',
  },
  rejeitaAsDuas('K25', 'documento_digitalizado', ['matricula', 'pagina']),
];

/** K17 nas tabelas sem regra própria de chave (o vínculo fica com K6, K21 e K24). */
export const REGRAS_K17: readonly RegraSql[] = PLANILHAS_BASE.filter(({ nome }) => nome !== 'vinculo').map(
  ({ nome }) => ({
    regra: 'K17',
    planilha: nome,
    campo: 'chave',
    efeito: 'rejeitada',
    condicao: `p.chave_bruta IS NOT NULL AND ${emGrupo(nome, ['chave_bruta'])}`,
    valor: nome === 'pessoa' ? undefined : `substr(p.chave_bruta, ${nome.length + 2})`,
  }),
);
