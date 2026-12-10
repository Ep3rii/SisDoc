import { z } from 'zod';
import { motivoLancamentosDofSchema, revisaoSchema } from './internos/campos-documento';

/** Encaminhamento ao coordenador, igual na DOF e na DTC (fatia 3; contracts/dtc-encaminhamento-e-devolucao.md §4). */
export const encaminharDocumentoSchema = z.strictObject({
  revisao: revisaoSchema,
  destinatarioId: z.uuid(),
});

/** Retirada (recolhimento) do encaminhamento pelo autor ou por quem encaminhou, com motivo. */
export const recolherDocumentoSchema = z.strictObject({
  revisao: revisaoSchema,
  motivo: motivoLancamentosDofSchema,
});

/** Nomes anteriores, mantidos como alias dos nomes neutros. */
export const encaminharRascunhoDofSchema = encaminharDocumentoSchema;
export const recolherRascunhoDofSchema = recolherDocumentoSchema;

/** Encaminhamento ativo de um documento (DOF ou DTC), lido de documentos.encaminhamento_dof. */
export const encaminhamentoDocumentoSchema = z.strictObject({
  destinatarioId: z.uuid(),
  destinatarioNome: z.string(),
  destinatarioDisponivel: z.boolean(),
  encaminhadoEm: z.iso.datetime(),
});

export const devolverRascunhoDofSchema = recolherRascunhoDofSchema;
export const devolverConferidoDofSchema = recolherRascunhoDofSchema;

export type EncaminharDocumento = z.infer<typeof encaminharDocumentoSchema>;
export type RecolherDocumento = z.infer<typeof recolherDocumentoSchema>;
export type EncaminhamentoDocumento = z.infer<typeof encaminhamentoDocumentoSchema>;
export type EncaminharRascunhoDof = EncaminharDocumento;
export type RecolherRascunhoDof = RecolherDocumento;
export type DevolverRascunhoDof = z.infer<typeof devolverRascunhoDofSchema>;
export type DevolverConferidoDof = z.infer<typeof devolverConferidoDofSchema>;
