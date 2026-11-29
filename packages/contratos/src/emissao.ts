import { z } from 'zod';
import { resultadoCalculoDofSchema, solicitarCalculoDofSchema } from './calculo';
import { tipoDocumentoSchema } from './dominio';
import { numeroProcessoSchema } from './processo';
import { blocoRascunhoDofSchema, dadosFontePreviaDofSchema, provaFonteDofSchema } from './rascunho-dof';

const revisaoSchema = z.number().int().min(1).max(2147483647);
const motivoSchema = z.string().trim().min(1, 'Informe o motivo.').max(2000);

export const grupoHistoricoSchema = z.enum(['DOF', 'DTC']);
export type GrupoHistorico = z.infer<typeof grupoHistoricoSchema>;

export const chaveIdempotenciaSchema = z.string().regex(/^[A-Za-z0-9._:-]{16,200}$/);

/**
 * Emissão da DOF. Documento conferido: revisão e prova da fonte, como antes. Documento em rascunho
 * (emissão direta, R2): exige também a prova do relatório da pré-conferência e "Revisei a prévia".
 */
export const emitirDofSchema = z.strictObject({
  revisao: revisaoSchema,
  provaFonte: provaFonteDofSchema,
  provaRelatorio: provaFonteDofSchema.optional(),
  revisaoConfirmada: z.literal(true).optional(),
});

export const cancelarEmitidoSchema = z.strictObject({
  motivo: motivoSchema,
  confirmar: z.literal(true),
});

export const copiarEmitidoSchema = z.strictObject({
  confirmar: z.literal(true),
});

export const consultaHistoricoSchema = z.strictObject({
  tipo: grupoHistoricoSchema,
  escopo: z.enum(['proprio', 'todos']).default('proprio'),
});

export const statusPdfSchema = z.enum(['pendente', 'processando', 'concluido', 'falhou']);

/** Quem conferiu: outra pessoa (coordenador), o próprio autor em ato anterior, ou ninguém (emissão direta). */
export const conferenciaEmissaoSchema = z.enum(['autor', 'coordenador', 'sem_conferencia']);
export type ConferenciaEmissao = z.infer<typeof conferenciaEmissaoSchema>;

const assinaturaSnapshotSchema = z.strictObject({
  id: z.uuid(),
  nome: z.string().min(1),
});

export const fonteEmissaoDofSchema = dadosFontePreviaDofSchema.omit({
  documentoId: true, revisao: true, provaFonte: true,
});

export const snapshotEmissaoDofSchema = z.strictObject({
  classificacao: z.literal('emissao'),
  tipo: z.literal('DOF'),
  documentoId: z.uuid(),
  emissaoId: z.uuid(),
  revisao: revisaoSchema,
  numero: z.number().int().min(1),
  ano: z.number().int().min(1).max(9999),
  numeroFormatado: z.string().min(1),
  emitidoEm: z.iso.datetime(),
  dataEmissao: z.iso.date(),
  nome: z.string().min(1),
  matricula: z.string().min(1),
  fonte: fonteEmissaoDofSchema,
  entrada: solicitarCalculoDofSchema,
  resultado: resultadoCalculoDofSchema,
  blocos: z.array(blocoRascunhoDofSchema).max(200),
  processo: numeroProcessoSchema,
  regra: z.strictObject({ id: z.uuid(), codigo: z.string().min(1), versao: z.string().min(1) }),
  template: z.strictObject({ id: z.uuid(), versao: z.string().min(1) }),
  aprovacao: z.strictObject({
    id: z.uuid(),
    aprovadoPor: z.string().min(1),
    referenciaDecisao: z.string().min(1),
    aprovadoEm: z.iso.datetime(),
  }),
  assinaturas: z.strictObject({
    autor: assinaturaSnapshotSchema,
    conferente: assinaturaSnapshotSchema,
    emitente: assinaturaSnapshotSchema,
  }),
}).superRefine((dados, contexto) => {
  if (dados.nome !== dados.fonte.nome || dados.matricula !== dados.fonte.matricula) {
    contexto.addIssue({ code: 'custom', message: 'A identidade do snapshot é inconsistente.' });
  }
  if (dados.entrada.inicio !== dados.resultado.periodo.inicioInformado || dados.entrada.fim !== dados.resultado.periodo.fim) {
    contexto.addIssue({ code: 'custom', message: 'O período do snapshot é inconsistente.' });
  }
});

export const situacaoEmissaoSchema = z.strictObject({
  emissaoId: z.uuid(),
  documentoId: z.uuid(),
  tipo: tipoDocumentoSchema,
  numero: z.string().min(1),
  emitidoEm: z.iso.datetime(),
  emitidoPorNome: z.string(),
  status: z.enum(['emitido', 'cancelado']),
  canceladoEm: z.iso.datetime().nullable(),
  pdf: z.strictObject({
    status: statusPdfSchema,
    tentativas: z.number().int().min(0),
    erro: z.string().nullable(),
    disponivel: z.boolean(),
  }),
  /** Conferência literal, derivada na leitura (contracts/permissoes-e-emissao.md §6); nada disso é gravado. */
  autorNome: z.string(),
  conferencia: conferenciaEmissaoSchema,
  conferidoPorNome: z.string().nullable(),
  conferidoEm: z.iso.datetime().nullable(),
});

export const itemHistoricoSchema = situacaoEmissaoSchema.extend({
  nome: z.string().nullable(),
  matricula: z.string().nullable(),
  revisao: revisaoSchema,
  podeCopiar: z.boolean(),
  podeCancelar: z.boolean(),
  podeBaixar: z.boolean(),
  podeExcluir: z.boolean(),
});

export const historicoEmissoesSchema = z.strictObject({
  grupo: grupoHistoricoSchema,
  escopo: z.enum(['proprio', 'todos']),
  itens: z.array(itemHistoricoSchema).max(50),
});

export const resultadoCopiaEmitidoSchema = z.strictObject({
  documentoId: z.uuid(),
  revisao: revisaoSchema,
  origemEmissaoId: z.uuid(),
});

export const excluirDocumentoSchema = z.strictObject({
  revisao: revisaoSchema,
  motivo: z.string().trim().min(15).max(2000),
  confirmacao: z.string().min(1).max(100),
});

export const resultadoExclusaoDocumentoSchema = z.strictObject({
  solicitacaoId: z.uuid(),
  estado: z.enum(['pendente', 'concluido']),
  numero: z.string().nullable(),
});

export type ExcluirDocumento = z.infer<typeof excluirDocumentoSchema>;
export type ResultadoExclusaoDocumento = z.infer<typeof resultadoExclusaoDocumentoSchema>;
export type EmitirDof = z.infer<typeof emitirDofSchema>;
export type CancelarEmitido = z.infer<typeof cancelarEmitidoSchema>;
export type ConsultaHistorico = z.infer<typeof consultaHistoricoSchema>;
export type SnapshotEmissaoDof = z.infer<typeof snapshotEmissaoDofSchema>;
export type SituacaoEmissao = z.infer<typeof situacaoEmissaoSchema>;
export type ItemHistorico = z.infer<typeof itemHistoricoSchema>;
export type HistoricoEmissoes = z.infer<typeof historicoEmissoesSchema>;
export type ResultadoCopiaEmitido = z.infer<typeof resultadoCopiaEmitidoSchema>;
