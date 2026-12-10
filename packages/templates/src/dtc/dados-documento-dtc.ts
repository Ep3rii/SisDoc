import type { ConteudoDtc, FonteEmissaoDtc, ResultadoCalculoDtc, TipoDtc } from '@sisdoc/contratos';

export const CNPJ_SEMAD = '06.307102/0001-30';
export const TEXTO_SEM_EMENDAS = 'ESTA DECLARAÇÃO NÃO CONTÉM EMENDAS NEM RASURAS';
export const MARCA_INSS_PROVISORIO = 'MODELO PROVISÓRIO — TEXTOS OFICIAIS DO INSS PENDENTES DE APROVAÇÃO';

export type DadosDocumentoDtc = {
  classificacao: 'previa' | 'emissao';
  tipo: TipoDtc;
  numeroFormatado: string | null;
  dataEmissao: string | null;
  processo: string | null;
  fonte: FonteEmissaoDtc;
  conteudo: ConteudoDtc;
  resultado: ResultadoCalculoDtc;
  rodape: string | null;
};
