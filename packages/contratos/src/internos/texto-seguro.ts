// Política de texto livre de uma linha: recusa todo caractere de controle ASCII. Interna, fora do index.ts.
// Os textos que aceitam tabulação ou quebra de linha (cadastro opcional, DTC) seguem outras políticas e não usam esta.

// eslint-disable-next-line no-control-regex -- a política é justamente recusar os caracteres de controle ASCII
export const SEM_CONTROLE_ASCII = /^[^\x00-\x1f\x7f]+$/;
