// Regras de domínio da etapa (a) por planilha (spec 003, R7): N1 a N38, exceto N15 (etapa c), N20 e N23 (etapa e)
// e N37 (etapa f). Ordem: as do catálogo, depois a N33 da planilha.
import type { NomePlanilha } from '@sisdoc/contratos';
import type { RegraLinha } from './apoio-regras';
import { N21, N22, N29_PROGRESSAO, N29_PROMOCAO, N38 } from './regras-avaliacao';
import { REGRAS_PROGRESSAO, REGRAS_PROMOCAO } from './regras-carreira';
import { regraDominioFechado } from './regras-dominio';
import { REGRAS_LANCAMENTO } from './regras-financeiro';
import { N16, N17, N18, N19 } from './regras-periodos';
import { REGRAS_PESSOA } from './regras-pessoa';
import { REGRA_LETRA_PADRAO, REGRAS_VINCULO } from './regras-vinculo';

const PROPRIAS: Readonly<Partial<Record<NomePlanilha, readonly RegraLinha[]>>> = {
  pessoa: REGRAS_PESSOA,
  vinculo: REGRAS_VINCULO,
  historico_cargo: [REGRA_LETRA_PADRAO, N16],
  ferias: [N16, N17],
  afastamento_licenca: [N16],
  lancamento_financeiro: REGRAS_LANCAMENTO,
  estagio_probatorio: [N19, N38],
  avaliacao: [N21],
  avaliacao_fator: [N22],
  progressao: [...REGRAS_PROGRESSAO, N29_PROGRESSAO],
  promocao: [...REGRAS_PROMOCAO, N29_PROMOCAO],
  comissao_desenvolvimento: [N18],
};

const cache = new Map<NomePlanilha, readonly RegraLinha[]>();

export function regrasDaPlanilha(planilha: NomePlanilha): readonly RegraLinha[] {
  let regras = cache.get(planilha);
  if (!regras) {
    regras = [...(PROPRIAS[planilha] ?? []), ...regraDominioFechado(planilha)];
    cache.set(planilha, regras);
  }
  return regras;
}
