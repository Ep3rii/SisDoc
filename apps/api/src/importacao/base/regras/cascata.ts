// Cascata por causa raiz (spec 003, FR-027, FR-035; research.md R9). A rejeição (ou a divergência) desce pelas
// dependências, na ordem da fonte detalhada, e cada linha levada aponta a causa raiz original. A cascata é
// guardada por causa, planilha e arquivo como vetor de linhas, nunca como uma ocorrência por linha.
import { PLANILHAS_BASE, type NomePlanilha } from '@sisdoc/contratos';
import type { ClienteSql } from '../preparo/escritor-preparo';
import { arquivoDaLinha, LEVA_CASCATA, VALIDA } from './sql-preparo';

type Ligacao = {
  pai: NomePlanilha;
  filho: NomePlanilha;
  /** Junção entre a linha `p` do pai e a `f` do filho. */
  junta: string;
};

const PELA_MATRICULA: readonly NomePlanilha[] = [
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

/** Ordem topológica: uma passada leva a causa raiz até o fim da cadeia. */
export const LIGACOES: readonly Ligacao[] = [
  {
    pai: 'pessoa',
    filho: 'vinculo',
    junta: 'p.cod_pessoa = f.cod_pessoa AND (p.cpf_hash IS NULL OR f.cpf_hash IS NULL OR p.cpf_hash = f.cpf_hash)',
  },
  ...PELA_MATRICULA.map((filho) => ({ pai: 'vinculo' as const, filho, junta: 'p.matricula = f.matricula' })),
  { pai: 'vinculo', filho: 'comissao_desenvolvimento', junta: 'p.matricula = f.matricula_membro' },
  { pai: 'avaliacao', filho: 'avaliacao_fator', junta: 'p.id_avaliacao = f.id_avaliacao' },
  { pai: 'evento', filho: 'lancamento_financeiro', junta: 'p.cod_evento = f.cod_evento' },
  { pai: 'fator_avaliacao', filho: 'avaliacao_fator', junta: 'p.cod_fator = f.fator' },
];

/**
 * A linha filha desce quando o pai dela foi rejeitado ou ficou divergente e não há outra linha válida do pai com
 * a mesma chave. A causa raiz é a do pai (a menor, se houver mais de uma).
 */
function comandoLigacao({ pai, filho, junta }: Ligacao): string {
  return `UPDATE preparo.${filho} f
             SET estado = 'rejeitada',
                 causa_ocorrencia_id = (SELECT min(p.causa_ocorrencia_id) FROM preparo.${pai} p
                                         WHERE p.estado IN ${LEVA_CASCATA} AND ${junta})
           WHERE f.estado = 'formato_ok'
             AND EXISTS (SELECT 1 FROM preparo.${pai} p
                          WHERE p.estado IN ${LEVA_CASCATA} AND p.causa_ocorrencia_id IS NOT NULL AND ${junta})
             AND NOT EXISTS (SELECT 1 FROM preparo.${pai} p WHERE p.estado IN ${VALIDA} AND ${junta})`;
}

export async function propagarCascata(cliente: ClienteSql): Promise<void> {
  for (const ligacao of LIGACOES) await cliente.query(comandoLigacao(ligacao));
}

/** Grava `carga_cascata` a partir do preparo: as linhas cuja causa raiz é de outra linha. */
export async function gravarCascata(cliente: ClienteSql, cargaId: string): Promise<void> {
  await cliente.query('DELETE FROM importacao.carga_cascata WHERE carga_id = $1', [cargaId]);
  for (const { nome } of PLANILHAS_BASE) {
    const arquivo = arquivoDaLinha(nome, 'f');
    await cliente.query(
      `INSERT INTO importacao.carga_cascata (carga_id, causa_ocorrencia_id, planilha, arquivo, total, linhas)
       SELECT $1, f.causa_ocorrencia_id, $2, ${arquivo}, count(*), array_agg(f.linha ORDER BY f.linha)
         FROM preparo.${nome} f JOIN importacao.carga_ocorrencia o ON o.id = f.causa_ocorrencia_id
        WHERE f.estado = 'rejeitada' AND o.carga_id = $1
          AND NOT (o.tabela = $2 AND o.posicao = f.linha AND o.arquivo = ${arquivo})
        GROUP BY f.causa_ocorrencia_id, f.arquivo`,
      [cargaId, nome],
    );
  }
}
