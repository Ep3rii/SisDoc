// Registros paginados da referência do servidor: históricos do vínculo e dependentes da pessoa.
import type { ReferenciaServidor, ReferenciaServidorQuery } from '@sisdoc/contratos';
import type { PoolClient } from 'pg';
import { decifrarTexto, type ProtetorDados } from '../seguranca/protecao-dados';
import { dependenteDecifrado, type LinhaDependente } from './dependencias-servidores';

/** Campos exibidos de cada histórico, com os cifrados decifrados na resposta. */
const HISTORICOS = {
  historico_funcional: {
    campos: [
      'tipo',
      'data_inicio',
      'data_fim',
      'dias',
      'codigo_ocorrencia',
      'portaria',
      'aquisitivo_inicio',
      'aquisitivo_fim',
      'situacao',
      'terco_constitucional',
      'evento_setor',
      'evento_cargo',
      'evento_referencia',
      'evento_jornada_semanal',
    ],
    cifrados: ['descricao_cifrada', 'observacao_cifrada'],
  },
  historico_financeiro: {
    campos: [
      'tipo',
      'data_inicio',
      'data_fim',
      'referencia',
      'vigencia_tabela',
      'codigo',
      'simbolo',
      'descricao',
      'valor',
      'observacao',
    ],
    cifrados: [],
  },
} as const;

export type TabelaHistorico = keyof typeof HISTORICOS;

export type PaginaRegistros = Pick<ReferenciaServidor, 'registros' | 'proximoCursor'>;

type Registro = ReferenciaServidor['registros'][number];

/** Lida uma linha a mais que o limite: se ela veio, o cursor é o id do último registro devolvido. */
function paginaDeRegistros(registros: Registro[], linhasLidas: number, limite: number): PaginaRegistros {
  return {
    registros,
    proximoCursor: linhasLidas > limite ? registros[registros.length - 1].id : null,
  };
}

/** Campos do registro, com os cifrados decifrados e sem o sufixo _cifrado/_cifrada no nome. */
function camposDoHistorico(
  protetor: ProtetorDados,
  tabela: TabelaHistorico,
  id: string,
  registro: Record<string, string | Buffer | null>,
): Record<string, string | null> {
  const definicao = HISTORICOS[tabela];
  const campos: Record<string, string | null> = {};
  for (const campo of definicao.campos) campos[campo] = (registro[campo] as string | null) ?? null;
  for (const campo of definicao.cifrados) {
    campos[campo.replace(/_cifrad[oa]$/, '')] = decifrarTexto(
      protetor,
      id,
      tabela,
      campo,
      registro[campo] as Buffer | null,
    );
  }
  return campos;
}

/** Linha do tempo do vínculo, ordenada por data de início (e id). */
export async function historicoDoVinculo(
  cliente: PoolClient,
  protetor: ProtetorDados,
  tabela: TabelaHistorico,
  matricula: string,
  numero: number,
  consulta: ReferenciaServidorQuery,
): Promise<PaginaRegistros> {
  const definicao = HISTORICOS[tabela];
  const colunas = definicao.campos.map((campo) => `${campo}::text AS ${campo}`).concat([...definicao.cifrados]);
  const resultado = await cliente.query<Record<string, string | Buffer | null>>(
    `
      SELECT id::text, ${colunas.join(', ')} FROM nucleo.${tabela} h
      WHERE matricula = $1 AND numero_vinculo = $2 AND ($3::text IS NULL OR tipo = $3)
        AND ($4::int8 IS NULL OR (data_inicio, id) > (SELECT c.data_inicio, c.id FROM nucleo.${tabela} c WHERE c.id = $4::int8))
      ORDER BY data_inicio, id LIMIT $5`,
    [matricula, numero, consulta.tipoRegistro ?? null, consulta.cursor ?? null, consulta.limite + 1],
  );
  const registros = resultado.rows.slice(0, consulta.limite).map((registro) => {
    const id = String(registro.id);
    return { id, campos: camposDoHistorico(protetor, tabela, id, registro) };
  });
  return paginaDeRegistros(registros, resultado.rows.length, consulta.limite);
}

/** Dependentes da pessoa, em ordem de sequência. */
export async function dependentesDaPessoa(
  cliente: PoolClient,
  protetor: ProtetorDados,
  pessoaId: string,
  consulta: ReferenciaServidorQuery,
): Promise<PaginaRegistros> {
  const resultado = await cliente.query<LinhaDependente>(
    `
      SELECT seq, nome_cifrado, cpf_dependente_cifrado, parentesco, to_char(data_nascimento, 'YYYY-MM-DD') AS data_nascimento
      FROM nucleo.dependente WHERE pessoa_id = $1 AND ($2::int IS NULL OR seq > $2::int) ORDER BY seq LIMIT $3`,
    [pessoaId, consulta.cursor ?? null, consulta.limite + 1],
  );
  const registros = resultado.rows.slice(0, consulta.limite).map((d) => {
    const { nome, cpf } = dependenteDecifrado(protetor, pessoaId, d);
    return {
      id: String(d.seq),
      campos: { nome, cpf, parentesco: d.parentesco, data_nascimento: d.data_nascimento },
    };
  });
  return paginaDeRegistros(registros, resultado.rows.length, consulta.limite);
}
