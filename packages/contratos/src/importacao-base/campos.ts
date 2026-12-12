// Tipos e construtores dos campos das 18 planilhas da base do SIARH (spec 003, contracts/pacote-zip.md).
// O dicionário de origem é docs/DADOS_SISDOC.md, seção 5; tamanho é o limite da regra G13 (o da coluna
// do núcleo que recebe o campo, ou o do dicionário quando ele traz um).

export type TipoCampo = 'texto' | 'texto_longo' | 'inteiro' | 'decimal' | 'data' | 'sim_nao';

export type Obrigatoriedade = 'sim' | 'nao' | 'condicional';

/**
 * `sensivel`: nunca aparece em claro em ocorrência, tela, CSV, log ou auditoria (FR-065).
 * `cifrado`: além disso, é guardado cifrado no preparo e no núcleo, como os dados pessoais atuais (R8).
 */
export type ProtecaoCampo = 'nenhuma' | 'sensivel' | 'cifrado';

export interface CampoPlanilha {
  nome: string;
  tipo: TipoCampo;
  obrigatorio: Obrigatoriedade;
  /** Tamanho máximo em caracteres (G13); só nos campos de texto gravados ou conferidos. */
  tamanho: number | null;
  protecao: ProtecaoCampo;
}

export function texto(
  nome: string,
  obrigatorio: Obrigatoriedade,
  tamanho: number,
  protecao: ProtecaoCampo = 'nenhuma',
): CampoPlanilha {
  return { nome, tipo: 'texto', obrigatorio, tamanho, protecao };
}

export function textoLongo(nome: string, obrigatorio: Obrigatoriedade): CampoPlanilha {
  return { nome, tipo: 'texto_longo', obrigatorio, tamanho: null, protecao: 'nenhuma' };
}

export function inteiro(nome: string, obrigatorio: Obrigatoriedade): CampoPlanilha {
  return { nome, tipo: 'inteiro', obrigatorio, tamanho: null, protecao: 'nenhuma' };
}

export function decimal(
  nome: string,
  obrigatorio: Obrigatoriedade,
  protecao: ProtecaoCampo = 'nenhuma',
): CampoPlanilha {
  return { nome, tipo: 'decimal', obrigatorio, tamanho: null, protecao };
}

export function data(nome: string, obrigatorio: Obrigatoriedade, protecao: ProtecaoCampo = 'nenhuma'): CampoPlanilha {
  return { nome, tipo: 'data', obrigatorio, tamanho: null, protecao };
}

export function simNao(nome: string, obrigatorio: Obrigatoriedade): CampoPlanilha {
  return { nome, tipo: 'sim_nao', obrigatorio, tamanho: null, protecao: 'nenhuma' };
}
