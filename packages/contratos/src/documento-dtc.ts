import { z } from 'zod';
import { linhaAnualSchema, totaisCalculoSchema } from './calculo';
import { cpfSchema, dataFuncionalSchema } from './dominio';
import { MAXIMO_PERIODOS_DTC, conteudoDtcSchema, tipoDtcSchema } from './dtc';
import { encaminhamentoDocumentoSchema } from './encaminhamento-documento';
import { revisaoSchema } from './internos/campos-documento';
import { acoesDocumentoSchema, camposFilaDocumentoSchema } from './lista-documentos';

export const provaFonteDtcSchema = z.string().regex(/^[0-9a-f]{64}$/);

const avisoSchema = z.strictObject({
  codigo: z.string(),
  mensagem: z.string(),
  periodo: z.number().int().optional(),
  ano: z.number().int().optional(),
});

export const codigoLinhaTotalDtcSchema = z.enum([
  'total_contribuicao',
  'efetivo_exercicio',
  'incorporacao_pb',
  'incorporacao_pv',
  'incorporacao_pb_pv',
  'licenca_premio',
]);

export const linhaTotalDtcSchema = z.strictObject({
  codigo: codigoLinhaTotalDtcSchema,
  rotulo: z.string().min(1),
  dias: z.number().int().min(0),
  anos: z.number().int().min(0),
  meses: z.number().int().min(0),
  diasRestantes: z.number().int().min(0),
  texto: z.string(),
  provisoria: z.boolean(),
});

export const periodoCalculadoDtcSchema = z.strictObject({
  ordem: z.number().int().min(1).max(MAXIMO_PERIODOS_DTC),
  inicioInformado: dataFuncionalSchema,
  inicioEfetivo: dataFuncionalSchema,
  fim: dataFuncionalSchema,
  linhas: z.array(linhaAnualSchema).min(1),
  excessoTs: z.number().int().min(0),
  excessoPf: z.number().int().min(0),
  totais: totaisCalculoSchema,
});

export const resultadoCalculoDtcSchema = z.strictObject({
  tipo: tipoDtcSchema,
  admissaoConsiderada: dataFuncionalSchema,
  regra: z.strictObject({
    codigo: z.string().min(1),
    versao: z.string().min(1),
    classificacao: z.literal('provisoria'),
  }),
  periodos: z.array(periodoCalculadoDtcSchema).min(1).max(MAXIMO_PERIODOS_DTC),
  totais: totaisCalculoSchema,
  textoPeriodos: z.string(),
  textoTotal: z.string(),
  linhasTotais: z.array(linhaTotalDtcSchema).length(6),
  avisos: z.array(avisoSchema),
});

export const fonteDtcSchema = z.strictObject({
  documentoId: z.uuid(),
  revisao: revisaoSchema,
  provaFonte: provaFonteDtcSchema,
  consultadoEm: z.iso.datetime(),
  nome: z.string(),
  matricula: z.string(),
  cpf: cpfSchema,
  nascimento: dataFuncionalSchema.nullable(),
  nomeMae: z.string().nullable(),
  nomePai: z.string().nullable(),
  rg: z.string().nullable(),
  rgOrgao: z.string().nullable(),
  rgExpedicao: dataFuncionalSchema.nullable(),
  pisPasep: z.string().nullable(),
  tituloEleitor: z.string().nullable(),
  endereco: z.string().nullable(),
  regimeJuridico: z.string().nullable(),
  cargo: z.string().nullable(),
  referencia: z.string().nullable(),
  orgao: z.string().nullable(),
  admissao: dataFuncionalSchema.nullable(),
  periodosIpam: z.array(z.strictObject({ inicio: dataFuncionalSchema, fim: dataFuncionalSchema })).max(50),
  /** Número do vínculo dentro da matrícula (modelo novo; cabeçalho v3). */
  numeroVinculo: z.number().int().min(1),
  situacao: z.string().nullable(),
});

export const fonteEmissaoDtcSchema = fonteDtcSchema.omit({ documentoId: true, revisao: true, provaFonte: true });

export const documentoDtcSchema = z.strictObject({
  id: z.uuid(),
  tipo: tipoDtcSchema,
  pessoaId: z.uuid(),
  vinculoId: z.uuid(),
  nome: z.string(),
  matricula: z.string(),
  numeroVinculo: z.number().int().min(1),
  admissao: dataFuncionalSchema.nullable(),
  status: z.enum(['rascunho', 'conferido']),
  revisao: revisaoSchema,
  criadoEm: z.iso.datetime(),
  atualizadoEm: z.iso.datetime(),
  autorNome: z.string(),
  conferidoPorNome: z.string().nullable(),
  conferidoEm: z.iso.datetime().nullable(),
  conteudo: conteudoDtcSchema,
  resultado: resultadoCalculoDtcSchema,
  mascarasProcesso: z.array(z.string()),
  pendencias: z.array(z.string()),
  /** Encaminhamento ativo ao coordenador (fatia 3), ou null. */
  encaminhamento: encaminhamentoDocumentoSchema.nullable(),
});

export const resumoDtcSchema = documentoDtcSchema.pick({
  id: true,
  tipo: true,
  nome: true,
  matricula: true,
  status: true,
  revisao: true,
  atualizadoEm: true,
  autorNome: true,
});

export const paginaDtcSchema = z.strictObject({
  /** Itens com as flags de ação do usuário da sessão (contracts/listas-documentos.md §2). */
  itens: z.array(resumoDtcSchema.extend({ acoes: acoesDocumentoSchema, ...camposFilaDocumentoSchema.shape })).max(50),
});

export const previaDtcSchema = z.strictObject({
  documento: documentoDtcSchema,
  fonte: fonteDtcSchema,
  fonteSelecionadaAlterada: z.boolean().nullable(),
});

export type LinhaTotalDtc = z.infer<typeof linhaTotalDtcSchema>;
export type ResultadoCalculoDtc = z.infer<typeof resultadoCalculoDtcSchema>;
export type FonteDtc = z.infer<typeof fonteDtcSchema>;
export type FonteEmissaoDtc = z.infer<typeof fonteEmissaoDtcSchema>;
export type DocumentoDtc = z.infer<typeof documentoDtcSchema>;
export type PaginaDtc = z.infer<typeof paginaDtcSchema>;
export type PreviaDtc = z.infer<typeof previaDtcSchema>;
