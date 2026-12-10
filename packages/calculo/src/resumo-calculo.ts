import type { RegrasVersao } from './regras';

/** Identificação da regra gravada nos resultados da DTC e da DOF. */
export function referenciaRegra(regras: RegrasVersao): Pick<RegrasVersao, 'codigo' | 'versao' | 'classificacao'> {
  return {
    codigo: regras.codigo,
    versao: regras.versao,
    classificacao: regras.classificacao,
  };
}

/** Junta as mensagens de erro numa frase, sem repetir mensagens iguais. */
export function mensagensUnicas(mensagens: string[]): string {
  return [...new Set(mensagens)].join(' ');
}
