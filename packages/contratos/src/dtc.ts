import { z } from 'zod';
import { anoCalculoSchema } from './calculo';
import { dataFuncionalSchema } from './dominio';
import { numeroProcessoSchema } from './processo';
import { ajustesCadastroSchema } from './ajustes-cadastro';

// eslint-disable-next-line no-control-regex -- o texto curto recusa todo caractere de controle ASCII
const semControle = /^[^\x00-\x1f\x7f]*$/;
const textoCurto = z.string().trim().min(1).max(200).regex(semControle, 'Remova caracteres de controle.');
const textoLongo = z
  .string()
  .trim()
  .min(1)
  .max(2000)
  // eslint-disable-next-line no-control-regex -- o texto longo aceita só a quebra de linha (\n) entre os caracteres de controle
  .regex(/^[^\x00-\x09\x0b-\x1f\x7f]*$/, 'Remova caracteres de controle.');

export const tipoDtcSchema = z.enum(['DTC_IPAM', 'DTC_COMISSIONADO', 'DTC_INSS']);
export type TipoDtc = z.infer<typeof tipoDtcSchema>;

export const ROTULOS_DTC: Readonly<Record<TipoDtc, string>> = Object.freeze({
  DTC_IPAM: 'DTC IPAM',
  DTC_COMISSIONADO: 'DTC Comissionado',
  DTC_INSS: 'DTC INSS',
});

export const MAXIMO_PERIODOS_DTC = 4;
export const MAXIMO_CARGOS_COMISSIONADOS = 3;
/** Observação descrita no guia (§ DTC INSS); demais textos do INSS seguem provisórios (decisão 023). */
export const OBSERVACAO_PADRAO_INSS =
  'Contribuiu para o Instituto Nacional do Seguro Social — INSS, durante todo período contido nesta declaração.';

export const categoriaFuncionalInssSchema = z.enum(['efetivo', 'comissionado', 'contratado', 'servico_prestado']);
export type CategoriaFuncionalInss = z.infer<typeof categoriaFuncionalInssSchema>;
export const ROTULOS_CATEGORIA_INSS: Readonly<Record<CategoriaFuncionalInss, string>> = Object.freeze({
  efetivo: 'Efetivo/Estável',
  comissionado: 'Comissionado/Mandato Eletivo',
  contratado: 'Contratado',
  servico_prestado: 'Serviço Prestado',
});

export const periodoDtcSchema = z.strictObject({
  inicio: dataFuncionalSchema,
  fim: dataFuncionalSchema,
  anos: z.array(anoCalculoSchema).min(1).max(200),
  categoria: categoriaFuncionalInssSchema.nullable(),
  cargo: textoCurto.nullable(),
});

export const cargoComissionadoSchema = z.strictObject({
  cargo: textoCurto,
  decretoNomeacao: textoCurto,
  publicacaoNomeacao: textoCurto,
  dataEntradaExercicio: dataFuncionalSchema,
  decretoExoneracao: textoCurto.nullable(),
  publicacaoExoneracao: textoCurto.nullable(),
  dataEncerramento: dataFuncionalSchema.nullable(),
});

export const dadosInssSchema = z.strictObject({
  licencas: z.strictObject({
    possui: z.boolean(),
    descricao: textoLongo.nullable(),
  }),
  documentacao: z.strictObject({
    nomeacao: z.boolean(),
    ctps: z.boolean(),
    folha: z.boolean(),
    frequencia: z.boolean(),
    outros: textoCurto.nullable(),
  }),
  observacao: textoLongo.nullable(),
});

export const conteudoDtcSchema = z.strictObject({
  periodos: z.array(periodoDtcSchema).min(1).max(MAXIMO_PERIODOS_DTC),
  cargos: z.array(cargoComissionadoSchema).max(MAXIMO_CARGOS_COMISSIONADOS),
  inss: dadosInssSchema.nullable(),
  processo: numeroProcessoSchema.nullable(),
  confirmarInicioAjustado: z.boolean(),
  ajustesCadastro: ajustesCadastroSchema.optional(),
});

export type PeriodoDtc = z.infer<typeof periodoDtcSchema>;
export type CargoComissionado = z.infer<typeof cargoComissionadoSchema>;
export type DadosInss = z.infer<typeof dadosInssSchema>;
export type ConteudoDtc = z.infer<typeof conteudoDtcSchema>;
