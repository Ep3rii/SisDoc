// Apoio das regras em SQL sobre o preparo (spec 003, R7): nome do arquivo da linha, estados válidos e a ligação
// das linhas rejeitadas na etapa (a) com a ocorrência que as rejeitou (a causa raiz delas).
import { PLANILHAS_BASE, type NomePlanilha } from '@sisdoc/contratos';
import type { ClienteSql } from '../preparo/escritor-preparo';

/** Estados de linha que seguem para as etapas seguintes. */
export const VALIDA = `('formato_ok', 'ok')`;
/** Estados de linha que levam a cascata (FR-027, FR-035). */
export const LEVA_CASCATA = `('rejeitada', 'divergente')`;

/** Expressão SQL do nome do arquivo da linha `alias` (no financeiro, um arquivo por ano). */
export function arquivoDaLinha(planilha: NomePlanilha, alias: string): string {
  return planilha === 'lancamento_financeiro'
    ? `'lancamento_financeiro_' || ${alias}.arquivo || '.csv'`
    : `'${planilha}.csv'`;
}

export async function consultar<T>(cliente: ClienteSql, texto: string, parametros: unknown[] = []): Promise<T[]> {
  const resultado = (await cliente.query(texto, parametros)) as { rows: T[] };
  return resultado.rows;
}

/** Na rejeição direta da etapa (a), a causa raiz da linha é a primeira ocorrência `rejeitada` dela. */
export async function vincularCausasDiretas(cliente: ClienteSql, cargaId: string): Promise<void> {
  for (const { nome } of PLANILHAS_BASE) {
    await cliente.query(
      `UPDATE preparo.${nome} p SET causa_ocorrencia_id = o.id
         FROM (SELECT min(id) AS id, posicao, arquivo FROM importacao.carga_ocorrencia
                WHERE carga_id = $1 AND tabela = $2 AND tipo = 'rejeitada' GROUP BY posicao, arquivo) o
        WHERE p.estado = 'rejeitada' AND p.causa_ocorrencia_id IS NULL
          AND o.posicao = p.linha AND o.arquivo = ${arquivoDaLinha(nome, 'p')}`,
      [cargaId, nome],
    );
  }
}
