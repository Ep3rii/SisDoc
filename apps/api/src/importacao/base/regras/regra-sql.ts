// Regra das etapas (b), (c) e (f) em SQL (spec 003, R7): marca as linhas `formato_ok` que cumprem a condição,
// grava uma ocorrência por linha e, quando a regra rejeita, a linha passa a `rejeitada` com essa ocorrência como
// causa raiz. Cada regra lê só as linhas que passaram pelas anteriores (FR-022).
import type { NomePlanilha } from '@sisdoc/contratos';
import type { ClienteSql } from '../preparo/escritor-preparo';
import { campoSensivel } from './registro-ocorrencias';
import { arquivoDaLinha } from './sql-preparo';

export type RegraSql = {
  regra: string;
  planilha: NomePlanilha;
  campo: string;
  efeito: 'rejeitada' | 'aviso';
  /** Condição sobre a linha `p` do preparo; `$1` é a carga e os parâmetros extras começam em `$2`. */
  condicao: string;
  /** Expressão do valor mostrado na ocorrência (só campo não sensível). */
  valor?: string;
  parametros?: readonly unknown[];
};

function comando(regra: RegraSql): string {
  const valor = regra.valor && !campoSensivel(regra.planilha, regra.campo) ? regra.valor : 'NULL';
  const alvo = `SELECT p.linha, p.arquivo, (${valor})::text AS valor FROM preparo.${regra.planilha} p
                 WHERE p.estado = 'formato_ok' AND (${regra.condicao})`;
  const insercao = `INSERT INTO importacao.carga_ocorrencia (carga_id, tabela, posicao, tipo, arquivo, regra, campo, valor_original)
     SELECT $1, '${regra.planilha}', a.linha, '${regra.efeito}', ${arquivoDaLinha(regra.planilha, 'a')},
            '${regra.regra}', '${regra.campo}', a.valor FROM alvo a`;
  if (regra.efeito === 'aviso') return `WITH alvo AS (${alvo}) ${insercao}`;
  return `WITH alvo AS (${alvo}), marcadas AS (${insercao} RETURNING id, posicao, arquivo)
    UPDATE preparo.${regra.planilha} p SET estado = 'rejeitada', causa_ocorrencia_id = m.id FROM marcadas m
     WHERE m.posicao = p.linha AND m.arquivo = ${arquivoDaLinha(regra.planilha, 'p')}`;
}

export async function aplicarRegraSql(cliente: ClienteSql, cargaId: string, regra: RegraSql): Promise<void> {
  await cliente.query(comando(regra), [cargaId, ...(regra.parametros ?? [])]);
}

export async function aplicarRegrasSql(
  cliente: ClienteSql,
  cargaId: string,
  regras: readonly RegraSql[],
): Promise<void> {
  for (const regra of regras) await aplicarRegraSql(cliente, cargaId, regra);
}
