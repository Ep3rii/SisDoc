// Contagens por planilha da conferência (spec 003, FR-040, FR-064; Teste independente da US1): normalizadas e
// com aviso são linhas (não ocorrências); rejeitadas em cascata vêm de `carga_cascata`; as diretas são as demais
// rejeitadas. A comparação com o banco (incluir, alterar, inalteradas, divergentes) entra na fatia 5.
import { PLANILHAS_BASE } from '@sisdoc/contratos';
import type { ClienteSql } from '../preparo/escritor-preparo';

export async function registrarContagens(cliente: ClienteSql, cargaId: string): Promise<void> {
  for (const { nome } of PLANILHAS_BASE) {
    await cliente.query(
      `WITH linhas AS (SELECT count(*) FILTER (WHERE estado = 'rejeitada') AS rejeitadas FROM preparo.${nome}),
            cascata AS (SELECT coalesce(sum(total), 0) AS total FROM importacao.carga_cascata
                         WHERE carga_id = $1 AND planilha = $2),
            marcadas AS (SELECT count(DISTINCT (posicao, arquivo)) FILTER (WHERE tipo = 'normalizada') AS normalizadas,
                                count(DISTINCT (posicao, arquivo)) FILTER (WHERE tipo = 'aviso') AS com_aviso
                           FROM importacao.carga_ocorrencia
                          WHERE carga_id = $1 AND tabela = $2 AND posicao > 1)
       INSERT INTO importacao.carga_contagem
              (carga_id, planilha, normalizadas, rejeitadas_diretas, rejeitadas_cascata, com_aviso)
       SELECT $1, $2, m.normalizadas, l.rejeitadas - c.total, c.total, m.com_aviso
         FROM linhas l, cascata c, marcadas m
       ON CONFLICT (carga_id, planilha) DO UPDATE
          SET normalizadas = EXCLUDED.normalizadas, rejeitadas_diretas = EXCLUDED.rejeitadas_diretas,
              rejeitadas_cascata = EXCLUDED.rejeitadas_cascata, com_aviso = EXCLUDED.com_aviso`,
      [cargaId, nome],
    );
  }
}
