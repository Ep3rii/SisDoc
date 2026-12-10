import { z } from 'zod';
import { resultadoCalculoDofSchema, solicitarCalculoDofSchema } from './calculo';
import { dataFuncionalSchema } from './dominio';
import { mascaraProcessoSchema, numeroProcessoSchema } from './processo';
import { encaminhamentoDocumentoSchema } from './encaminhamento-documento';
import { motivoLancamentosDofSchema, revisaoSchema } from './internos/campos-documento';
import { blocosDofSchema } from './internos/lista-blocos-dof';

export const atualizarBlocosDofSchema = z.strictObject({
  revisao: revisaoSchema,
  motivo: motivoLancamentosDofSchema,
  blocos: blocosDofSchema,
});

export const atualizarProcessoDofSchema = z
  .strictObject({
    revisao: revisaoSchema,
    motivo: motivoLancamentosDofSchema,
    processo: numeroProcessoSchema.nullable(),
    confirmarRemocao: z.boolean().optional(),
  })
  .superRefine((dados, contexto) => {
    if ((dados.processo === null) !== (dados.confirmarRemocao === true)) {
      contexto.addIssue({ code: 'custom', message: 'A remoção do processo exige confirmação explícita.' });
    }
  });

/**
 * Criação (primeiro salvamento) da DOF: o motivo é dispensado (D4, R5); se vier, é gravado. Sem ele, o
 * servidor registra o texto fixo "Criação do rascunho de DOF.". Blocos e processo podem ir na criação.
 */
export const criarRascunhoDofSchema = z.strictObject({
  calculo: solicitarCalculoDofSchema,
  admissaoEsperada: dataFuncionalSchema,
  motivo: motivoLancamentosDofSchema.optional(),
  blocos: blocosDofSchema.optional(),
  processo: numeroProcessoSchema.nullable().optional(),
});

/** Mensagens do 400 da gravação única (contracts/rascunho-dof-gravacao.md §2). */
export const MENSAGENS_GRAVACAO_DOF = {
  motivo: 'Informe o motivo dos lançamentos.',
  secao: 'Informe ao menos uma seção para salvar.',
  calculo: 'O cálculo e a admissão esperada vão juntos.',
  remocaoProcesso: 'A remoção do processo exige confirmação explícita.',
} as const;

export const secaoRascunhoDofSchema = z.enum(['calculo', 'blocos', 'processo']);
export type SecaoRascunhoDof = z.infer<typeof secaoRascunhoDofSchema>;

/**
 * Gravação única do rascunho de DOF (fatia 10; R13): cálculo, blocos e processo numa transação, um `revisao + 1` e
 * um motivo para todas as seções alteradas. Não é o primeiro salvamento (esse é o `POST /documentos`), então o motivo
 * é obrigatório (D4).
 */
export const salvarRascunhoDofSchema = z
  .strictObject({
    revisao: revisaoSchema,
    motivo: z
      .string({ error: MENSAGENS_GRAVACAO_DOF.motivo })
      .trim()
      .min(1, MENSAGENS_GRAVACAO_DOF.motivo)
      .max(2000, 'O motivo tem no máximo 2.000 caracteres.'),
    calculo: solicitarCalculoDofSchema.optional(),
    admissaoEsperada: dataFuncionalSchema.optional(),
    anosRemovidosConfirmados: z
      .array(z.number().int().min(1).max(9999))
      .max(9999)
      .refine((anos) => new Set(anos).size === anos.length, 'Os anos removidos não podem se repetir.')
      .optional(),
    blocos: blocosDofSchema.optional(),
    processo: numeroProcessoSchema.nullable().optional(),
    confirmarRemocaoProcesso: z.boolean().optional(),
  })
  .refine(
    (dados) => dados.calculo !== undefined || dados.blocos !== undefined || dados.processo !== undefined,
    MENSAGENS_GRAVACAO_DOF.secao,
  )
  .refine(
    (dados) => (dados.calculo === undefined) === (dados.admissaoEsperada === undefined),
    MENSAGENS_GRAVACAO_DOF.calculo,
  )
  .refine(
    (dados) => (dados.processo === null) === (dados.confirmarRemocaoProcesso === true),
    MENSAGENS_GRAVACAO_DOF.remocaoProcesso,
  );

export const resultadoSalvarRascunhoDofSchema = z.strictObject({
  documentoId: z.uuid(),
  revisao: revisaoSchema,
  salvoEm: z.iso.datetime(),
  secoesAlteradas: z
    .array(secaoRascunhoDofSchema)
    .min(1)
    .max(3)
    .refine((secoes) => new Set(secoes).size === secoes.length),
});

/** Alteração do cálculo: o motivo é obrigatório e declarado aqui, não herdado da criação. */
export const atualizarRascunhoDofSchema = z.strictObject({
  calculo: solicitarCalculoDofSchema,
  admissaoEsperada: dataFuncionalSchema,
  motivo: motivoLancamentosDofSchema,
  revisao: revisaoSchema,
  anosRemovidosConfirmados: z
    .array(z.number().int().min(1).max(9999))
    .max(9999)
    .refine((anos) => new Set(anos).size === anos.length)
    .optional(),
});

const resumoRascunhoDofSchema = z.strictObject({
  id: z.uuid(),
  pessoaId: z.uuid(),
  vinculoId: z.uuid(),
  nome: z.string(),
  matricula: z.string(),
  revisao: revisaoSchema,
  atualizadoEm: z.iso.datetime(),
});

export const paginaRascunhosDofSchema = z.strictObject({
  itens: z.array(resumoRascunhoDofSchema),
  proximoCursor: z.uuid().nullable(),
});

export const paginaCoordenadoresDofSchema = z.strictObject({
  itens: z.array(z.strictObject({ id: z.uuid(), nome: z.string(), matricula: z.string() })),
  proximoCursor: z.uuid().nullable(),
});

export const paginaEncaminhamentosDofSchema = z.strictObject({
  itens: z.array(
    resumoRascunhoDofSchema.extend({
      /** Desde a fatia 3 a fila inclui DTCs encaminhadas; o tipo diz qual tela abre o documento. */
      tipo: z.enum(['DOF', 'DTC_IPAM', 'DTC_COMISSIONADO', 'DTC_INSS']),
      autorNome: z.string(),
      encaminhadoEm: z.iso.datetime(),
    }),
  ),
  proximoCursor: z.uuid().nullable(),
});

export const paginaConferidosDofSchema = z.strictObject({
  itens: z.array(
    resumoRascunhoDofSchema.extend({
      autorNome: z.string(),
      conferidoPorNome: z.string(),
      conferidoEm: z.iso.datetime(),
      fonteSelecionadaAlterada: z.boolean(),
    }),
  ),
  proximoCursor: z.uuid().nullable(),
});

export const rascunhoDofSchema = resumoRascunhoDofSchema
  .extend({
    status: z.literal('rascunho'),
    admissao: dataFuncionalSchema.nullable(),
    criadoEm: z.iso.datetime(),
    entrada: solicitarCalculoDofSchema,
    resultado: resultadoCalculoDofSchema,
    inicioAjustadoConfirmado: z.boolean(),
    blocos: blocosDofSchema,
    processo: numeroProcessoSchema.nullable(),
    mascarasProcesso: z.array(mascaraProcessoSchema).max(10),
    encaminhamento: encaminhamentoDocumentoSchema.nullable(),
  })
  .superRefine((rascunho, contexto) => {
    if (
      rascunho.inicioAjustadoConfirmado &&
      (rascunho.entrada.inicio >= rascunho.resultado.admissaoConsiderada ||
        rascunho.admissao !== rascunho.resultado.admissaoConsiderada)
    ) {
      contexto.addIssue({
        code: 'custom',
        path: ['inicioAjustadoConfirmado'],
        message: 'A confirmação exige início anterior à admissão atual utilizada no cálculo.',
      });
    }
  });

export type AtualizarProcessoDof = z.infer<typeof atualizarProcessoDofSchema>;
export type AtualizarBlocosDof = z.infer<typeof atualizarBlocosDofSchema>;
export type CriarRascunhoDof = z.infer<typeof criarRascunhoDofSchema>;
export type AtualizarRascunhoDof = z.infer<typeof atualizarRascunhoDofSchema>;
export type SalvarRascunhoDof = z.infer<typeof salvarRascunhoDofSchema>;
export type ResultadoSalvarRascunhoDof = z.infer<typeof resultadoSalvarRascunhoDofSchema>;
export type PaginaCoordenadoresDof = z.infer<typeof paginaCoordenadoresDofSchema>;
export type PaginaEncaminhamentosDof = z.infer<typeof paginaEncaminhamentosDofSchema>;
export type PaginaConferidosDof = z.infer<typeof paginaConferidosDofSchema>;
export type PaginaRascunhosDof = z.infer<typeof paginaRascunhosDofSchema>;
export type RascunhoDof = z.infer<typeof rascunhoDofSchema>;
