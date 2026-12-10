import { z } from 'zod';
import { conteudoDtcSchema, tipoDtcSchema } from './dtc';
import { fonteEmissaoDtcSchema, resultadoCalculoDtcSchema } from './documento-dtc';
import { revisaoSchema } from './internos/campos-documento';
import { numeroProcessoSchema } from './processo';

const assinaturaSchema = z.strictObject({ id: z.uuid(), nome: z.string().min(1) });

export const snapshotEmissaoDtcSchema = z
  .strictObject({
    classificacao: z.literal('emissao'),
    tipo: tipoDtcSchema,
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
    fonte: fonteEmissaoDtcSchema,
    conteudo: conteudoDtcSchema,
    resultado: resultadoCalculoDtcSchema,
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
      autor: assinaturaSchema,
      conferente: assinaturaSchema,
      emitente: assinaturaSchema,
    }),
  })
  .superRefine((dados, contexto) => {
    if (
      dados.nome !== dados.fonte.nome ||
      dados.matricula !== dados.fonte.matricula ||
      dados.tipo !== dados.resultado.tipo
    ) {
      contexto.addIssue({ code: 'custom', message: 'A identidade do snapshot é inconsistente.' });
    }
    if (dados.conteudo.periodos.length !== dados.resultado.periodos.length) {
      contexto.addIssue({ code: 'custom', message: 'Os períodos do snapshot são inconsistentes.' });
    }
  });

export type SnapshotEmissaoDtc = z.infer<typeof snapshotEmissaoDtcSchema>;
