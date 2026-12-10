import type { FonteEmissaoDtc, PreviaDtc } from '@sisdoc/contratos';

const CAMPOS_DE_PROVA: ReadonlySet<string> = new Set(['documentoId', 'revisao', 'provaFonte']);

/** Retira da fonte da prévia a prova transacional, que não aparece no corpo do documento. */
export function fonteSemCamposDeProva(fonte: PreviaDtc['fonte']): FonteEmissaoDtc {
  return Object.fromEntries(Object.entries(fonte).filter(([chave]) => !CAMPOS_DE_PROVA.has(chave))) as FonteEmissaoDtc;
}
