import { z } from 'zod';
import { conteudoDtcSchema, tipoDtcSchema } from './dtc';
import type { ConteudoDtc, TipoDtc } from './dtc';
import { provaFonteDtcSchema } from './documento-dtc';
import { motivoAlteracaoDtcSchema, revisaoSchema } from './internos/campos-documento';
import { validarConteudoDtc } from './regras-conteudo-dtc';

/** Converte problemas de forma por tipo em erros Zod localizados no campo original. */
function refinarPorTipo(tipo: TipoDtc, conteudo: ConteudoDtc, contexto: z.RefinementCtx): void {
  for (const problema of validarConteudoDtc(tipo, conteudo)) {
    contexto.addIssue({ code: 'custom', path: problema.caminho.split('.'), message: problema.mensagem });
  }
}

export const criarDtcSchema = conteudoDtcSchema
  .extend({
    tipo: tipoDtcSchema,
    pessoaId: z.uuid(),
    vinculoId: z.uuid(),
    confirmacaoDados: z.literal(true),
  })
  .superRefine((dados, contexto) => refinarPorTipo(dados.tipo, dados, contexto));

export const atualizarDtcSchema = conteudoDtcSchema.extend({
  revisao: revisaoSchema,
  motivo: motivoAlteracaoDtcSchema,
});

export const consultaDtcSchema = z.strictObject({
  estado: z.enum(['rascunho', 'conferido']).default('rascunho'),
  tipo: tipoDtcSchema.optional(),
});

/**
 * Motivo da última devolução da DTC (contracts/dtc-encaminhamento-e-devolucao.md §1), com a forma de
 * ultimaDevolucaoDofSchema. 'conferida': devolução da DTC conferida; 'encaminhada': o destinatário devolveu o
 * encaminhamento. Só participantes leem, e cada leitura é auditada.
 */
export const ultimaDevolucaoDtcSchema = z.strictObject({
  documentoId: z.uuid(),
  revisao: revisaoSchema,
  devolucao: z
    .strictObject({
      devolvidoPorNome: z.string().min(1),
      devolvidoEm: z.iso.datetime(),
      origem: z.enum(['conferida', 'encaminhada']),
      motivo: motivoAlteracaoDtcSchema,
    })
    .nullable(),
});

export const conferirDtcSchema = z.strictObject({
  revisao: revisaoSchema,
  provaFonte: provaFonteDtcSchema,
  confirmar: z.literal(true),
});

export const devolverDtcSchema = z.strictObject({
  revisao: revisaoSchema,
  motivo: motivoAlteracaoDtcSchema,
});

/** Emissão da DTC; em rascunho (emissão direta, R2) exige "Revisei a prévia". */
export const emitirDtcSchema = z.strictObject({
  revisao: revisaoSchema,
  provaFonte: provaFonteDtcSchema,
  revisaoConfirmada: z.literal(true).optional(),
});

export const resultadoTransicaoDtcSchema = z.strictObject({
  documentoId: z.uuid(),
  revisao: revisaoSchema,
  status: z.enum(['rascunho', 'conferido']),
});

export type CriarDtc = z.infer<typeof criarDtcSchema>;
export type AtualizarDtc = z.infer<typeof atualizarDtcSchema>;
export type ConsultaDtc = z.infer<typeof consultaDtcSchema>;
export type UltimaDevolucaoDtc = z.infer<typeof ultimaDevolucaoDtcSchema>;
export type ConferirDtc = z.infer<typeof conferirDtcSchema>;
export type DevolverDtc = z.infer<typeof devolverDtcSchema>;
export type EmitirDtc = z.infer<typeof emitirDtcSchema>;
export type ResultadoTransicaoDtc = z.infer<typeof resultadoTransicaoDtcSchema>;
