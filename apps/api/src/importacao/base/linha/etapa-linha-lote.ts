// Etapa (a) aplicada a um lote lido do CSV (spec 003, FR-022, FR-038): avalia cada linha, monta a linha do
// preparo e as ocorrências com a planilha, o arquivo e a linha física.
import type { PlanilhaBase } from '@sisdoc/contratos';
import type { LinhaPreparo, RegistroPreparo } from '../preparo/escritor-preparo';
import type { OcorrenciaGravavel } from '../regras/registro-ocorrencias';
import { avaliarLinha } from './etapa-linha';
import type { ContextoLinha } from './ocorrencia-linha';

export type LoteAvaliado = { linhas: LinhaPreparo[]; ocorrencias: OcorrenciaGravavel[] };

export function avaliarLote(
  planilha: PlanilhaBase,
  arquivo: string,
  contexto: ContextoLinha,
  registros: readonly RegistroPreparo[],
): LoteAvaliado {
  const lote: LoteAvaliado = { linhas: [], ocorrencias: [] };
  for (const registro of registros) {
    const avaliada = avaliarLinha(planilha, registro.valores, contexto);
    lote.linhas.push({
      linha: registro.linha,
      bruto: registro.bruto,
      estado: avaliada.rejeitada ? 'rejeitada' : 'formato_ok',
      valores: avaliada.valores,
    });
    for (const ocorrencia of avaliada.ocorrencias)
      lote.ocorrencias.push({ ...ocorrencia, tabela: planilha.nome, posicao: registro.linha, arquivo });
  }
  return lote;
}
