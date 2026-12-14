// Lançamento financeiro, etapa (a): N34 a N36 (spec 003; catálogo regras-dominio-carreira.ts).
import { numero, ocorrencia, porCampo, type RegraLinha } from './apoio-regras';

const n35: RegraLinha = (valores, contexto) => {
  const ano = numero(valores, 'ano');
  return contexto.ano !== null && ano !== null && ano !== contexto.ano
    ? [ocorrencia('N35', 'ano', 'rejeitada', valores)]
    : [];
};

export const REGRAS_LANCAMENTO: readonly RegraLinha[] = [
  porCampo('N34', 'rejeitada', ['mes'], (mes) => Number(mes) >= 1 && Number(mes) <= 12),
  n35,
  porCampo('N36', 'rejeitada', ['valor'], (valor) => Number(valor) >= 0),
];
