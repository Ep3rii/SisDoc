// Fim antes do início, etapa (a): N16 a N19 (spec 003; catálogo regras-dominio-cadastro.ts).
import { antes, ocorrencia, texto, type RegraLinha } from './apoio-regras';

export function fimAntesDoInicio(regra: string, inicio: string, fim: string): RegraLinha {
  return (valores) =>
    antes(texto(valores, fim), texto(valores, inicio)) ? [ocorrencia(regra, fim, 'rejeitada', valores)] : [];
}

export const N16 = fimAntesDoInicio('N16', 'data_inicio', 'data_fim');
export const N17 = fimAntesDoInicio('N17', 'aquisitivo_inicio', 'aquisitivo_fim');
export const N18 = fimAntesDoInicio('N18', 'mandato_inicio', 'mandato_fim');
export const N19 = fimAntesDoInicio('N19', 'data_inicio', 'data_fim_prevista');
