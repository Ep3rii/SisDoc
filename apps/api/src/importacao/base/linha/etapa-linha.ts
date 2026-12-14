// Etapa (a) do cruzamento interno, linha a linha e no fluxo (spec 003, FR-022 a FR-026; research.md R7):
// formato e normalizações de cada campo, depois as regras de domínio da própria linha. As regras de domínio só
// rodam quando nenhum campo foi rejeitado: uma data inválida não gera também "fim antes do início".
import type { PlanilhaBase } from '@sisdoc/contratos';
import { avaliarCampo } from './campo-linha';
import {
  rejeicao,
  type ContextoLinha,
  type LinhaAvaliada,
  type OcorrenciaLinha,
  type ValorCanonico,
} from './ocorrencia-linha';
import { regrasDaPlanilha } from './regras/indice-regras';

export type { ContextoLinha, LinhaAvaliada, OcorrenciaLinha, TipoOcorrenciaLinha } from './ocorrencia-linha';

/** `valores` nulo é a linha com número de campos diferente do cabeçalho (G3). */
export function avaliarLinha(
  planilha: PlanilhaBase,
  valores: Readonly<Record<string, string>> | null,
  contexto: ContextoLinha,
): LinhaAvaliada {
  if (valores === null) return { rejeitada: true, valores: {}, ocorrencias: [rejeicao('G3', 'linha')] };
  const canonicos: Record<string, ValorCanonico> = {};
  const ocorrencias: OcorrenciaLinha[] = [];
  let rejeitada = false;
  for (const campo of planilha.campos) {
    const avaliado = avaliarCampo(planilha.nome, campo, valores[campo.nome] ?? '');
    canonicos[campo.nome] = avaliado.valor;
    ocorrencias.push(...avaliado.ocorrencias);
    rejeitada ||= avaliado.rejeitado;
  }
  if (rejeitada) return { rejeitada, valores: canonicos, ocorrencias };
  for (const regra of regrasDaPlanilha(planilha.nome)) ocorrencias.push(...regra(canonicos, contexto));
  return {
    rejeitada: ocorrencias.some((ocorrencia) => ocorrencia.tipo === 'rejeitada'),
    valores: canonicos,
    ocorrencias,
  };
}
