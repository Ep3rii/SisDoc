import { acumuladoAnteriorSchema, anoCalculoSchema, dataFuncionalSchema, tipoDocumentoSchema } from '@sisdoc/contratos';
import { z } from 'zod';
import { regrasVersaoSchema, type RegrasVersao } from '../regras';

const periodoEntradaSchema = z.strictObject({
  inicio: dataFuncionalSchema,
  fim: dataFuncionalSchema,
  anos: z.array(anoCalculoSchema).min(1).max(9999),
  acumuladoAnterior: acumuladoAnteriorSchema.optional(),
});
export const entradaCalculoSchema = z.strictObject({
  tipo: tipoDocumentoSchema,
  posse: dataFuncionalSchema,
  dataReferencia: dataFuncionalSchema,
  periodos: z.array(periodoEntradaSchema).min(1).max(4),
  regras: regrasVersaoSchema,
});

export type EntradaCalculo = z.input<typeof entradaCalculoSchema>;

export type AvisoCalculo = {
  codigo: string;
  mensagem: string;
  periodo?: number;
  ano?: number;
};

export type ErroCalculo = {
  codigo: string;
  mensagem: string;
  caminho?: string;
  periodo?: number;
  ano?: number;
};

export type LinhaAnual = {
  ano: number;
  inicio: string;
  fim: string;
  diasBrutos: number;
  faltas: number;
  ts: number;
  pf: number;
  ip: number;
  outros: number;
  excessoTs: number;
  excessoPf: number;
  deducaoContribuicao: number;
  deducaoExercicio: number;
  contribuicao: number;
  efetivoExercicio: number;
  pb: number;
  pv: number;
  licencaPremio: number;
};

export type TotaisCalculo = {
  diasBrutos: number;
  contribuicaoMunicipio: number;
  efetivoExercicio: number;
  totalContribuicao: number;
  pb: number;
  pv: number;
  licencaPremio: number;
};

export type PeriodoCalculado = {
  ordem: number;
  inicioInformado: string;
  inicioEfetivo: string;
  fim: string;
  linhas: LinhaAnual[];
  excessoTs: number;
  excessoPf: number;
  aplicacaoExcessos: 'anual' | 'total_periodo';
  totais: TotaisCalculo;
};

export type ResultadoCalculo =
  | { sucesso: true; regras: RegrasVersao; avisos: AvisoCalculo[]; periodos: PeriodoCalculado[]; totais: TotaisCalculo }
  | { sucesso: false; avisos: AvisoCalculo[]; erros: ErroCalculo[] };

/** Entrada já validada pelo schema, com os tipos de saída do zod. */
export type DadosCalculo = z.output<typeof entradaCalculoSchema>;

/** Período validado com a ordem em que foi informado (a saída e os erros usam essa ordem). */
export type PeriodoOrdenado = DadosCalculo['periodos'][number] & { ordem: number };

export type FalhaCalculo = Extract<ResultadoCalculo, { sucesso: false }>;
