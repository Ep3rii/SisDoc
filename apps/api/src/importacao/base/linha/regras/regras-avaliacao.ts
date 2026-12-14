// Notas e dias suspensos, etapa (a): N21, N22 e N38 (spec 003; catálogo regras-dominio-carreira.ts).
import { porCampo, type RegraLinha } from './apoio-regras';

const deZeroACem = (valor: string): boolean => Number(valor) >= 0 && Number(valor) <= 100;

export const N21: RegraLinha = porCampo(
  'N21',
  'rejeitada',
  ['nota_autoavaliacao', 'nota_chefia', 'nota_final'],
  deZeroACem,
);
export const N22: RegraLinha = porCampo('N22', 'rejeitada', ['nota'], deZeroACem);
export const N29_PROGRESSAO: RegraLinha = porCampo('N29', 'rejeitada', ['media_avaliacoes'], deZeroACem);
export const N29_PROMOCAO: RegraLinha = porCampo('N29', 'rejeitada', ['media_3_ultimas'], deZeroACem);
export const N38: RegraLinha = porCampo('N38', 'rejeitada', ['dias_suspensos'], (dias) => Number(dias) >= 0);
