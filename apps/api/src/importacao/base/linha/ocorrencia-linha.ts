// Ocorrência e resultado da etapa (a) do cruzamento interno (spec 003, FR-022 a FR-026, FR-038): a avaliação
// de cada linha é pura e em claro; a cifragem dos valores sensíveis acontece só na gravação (R8).

export type TipoOcorrenciaLinha = 'rejeitada' | 'normalizada' | 'aviso';

export type OcorrenciaLinha = {
  regra: string;
  /** Nome do campo da planilha; `linha` na G3. */
  campo: string;
  tipo: TipoOcorrenciaLinha;
  valorOriginal: string | null;
  /** Só nas normalizações: o valor no formato do dicionário. */
  valorNovo: string | null;
};

/** Valor canônico: inteiro e decimal como texto, data `aaaa-mm-dd`, sim/não como booleano, texto aparado. */
export type ValorCanonico = string | boolean | null;

export type ContextoLinha = {
  /** Data de corte da carga, `aaaa-mm-dd` (N1, N9). */
  dataCorte: string;
  /** Ano do arquivo do financeiro (N35); nulo nas demais planilhas. */
  ano: number | null;
};

export type LinhaAvaliada = {
  rejeitada: boolean;
  valores: Readonly<Record<string, ValorCanonico>>;
  ocorrencias: readonly OcorrenciaLinha[];
};

export function rejeicao(regra: string, campo: string, valorOriginal: string | null = null): OcorrenciaLinha {
  return { regra, campo, tipo: 'rejeitada', valorOriginal, valorNovo: null };
}

export function aviso(regra: string, campo: string, valorOriginal: string | null): OcorrenciaLinha {
  return { regra, campo, tipo: 'aviso', valorOriginal, valorNovo: null };
}

export function normalizacao(regra: string, campo: string, original: string, novo: string): OcorrenciaLinha {
  return { regra, campo, tipo: 'normalizada', valorOriginal: original, valorNovo: novo };
}

/** Resultado de uma normalização: o texto normalizado (com a ocorrência, se mudou) ou a recusa. */
export type PassoCampo = { texto: string; ocorrencia: OcorrenciaLinha | null } | { recusa: OcorrenciaLinha };

export function semMudanca(texto: string): PassoCampo {
  return { texto, ocorrencia: null };
}
