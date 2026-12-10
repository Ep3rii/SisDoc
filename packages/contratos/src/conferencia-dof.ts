import { z } from 'zod';
import { motivoLancamentosDofSchema, revisaoSchema } from './internos/campos-documento';
import { provaFonteDofSchema } from './previa-dof';

export const conferirDofSchema = z.strictObject({
  revisao: revisaoSchema,
  provaFonte: provaFonteDofSchema,
  provaRelatorio: provaFonteDofSchema,
  confirmar: z.literal(true),
});

export const resultadoConferenciaDofSchema = z.strictObject({
  documentoId: z.uuid(),
  revisao: revisaoSchema,
  status: z.literal('conferido'),
  conferidoEm: z.iso.datetime(),
});

export const resultadoDevolucaoConferidoDofSchema = z.strictObject({
  documentoId: z.uuid(),
  revisao: revisaoSchema,
  status: z.literal('rascunho'),
  devolvidoEm: z.iso.datetime(),
});

export const resultadoDevolucaoDofSchema = z.strictObject({
  documentoId: z.uuid(),
  revisao: revisaoSchema,
  devolvidoEm: z.iso.datetime(),
});

export const ultimaDevolucaoDofSchema = z.strictObject({
  documentoId: z.uuid(),
  revisao: revisaoSchema,
  devolucao: z
    .strictObject({
      coordenadorNome: z.string().min(1),
      devolvidoEm: z.iso.datetime(),
      motivo: motivoLancamentosDofSchema,
    })
    .nullable(),
});

export const confirmarInicioDofSchema = z.strictObject({
  revisao: revisaoSchema,
  confirmar: z.literal(true),
});

const codigoPendenciaConferenciaDofSchema = z.enum([
  'cpf_indisponivel',
  'cpf_invalido',
  'cpf_hash_inconsistente',
  'nome_mae_indisponivel',
  'nome_mae_invalido',
  'matricula_inconsistente',
  'matricula_ambigua',
  'vinculo_removido',
  'admissao_ausente',
  'admissao_alterada',
  'nascimento_inconsistente',
  'periodo_inconsistente',
  'regra_incompativel',
  'calculo_invalido',
  'calculo_divergente',
  'processo_ausente',
  'mascaras_ausentes',
  'processo_invalido',
  'variaveis_ausentes',
  'variaveis_malformadas',
  'inicio_ajustado_sem_confirmacao',
  'campos_referencia_ausentes',
]);

const codigoAvisoConferenciaDofSchema = z.enum([
  'aprovacao_modelo_nao_verificada',
  'regra_provisoria',
  'dados_sem_data',
  'dados_antigos',
  'data_fonte_futura',
  'nivel_referencia',
]);

export const preconferenciaDofSchema = z
  .strictObject({
    documentoId: z.uuid(),
    revisao: revisaoSchema,
    verificadoEm: z.iso.datetime(),
    status: z.literal('nao_conferido'),
    conferenciaDisponivel: z.literal(true),
    fontePreviaValidada: z.boolean(),
    provaRelatorio: provaFonteDofSchema.nullable(),
    bloqueios: z.array(z.strictObject({ codigo: codigoPendenciaConferenciaDofSchema, mensagem: z.string().min(1) })),
    avisos: z.array(z.strictObject({ codigo: codigoAvisoConferenciaDofSchema, mensagem: z.string().min(1) })),
  })
  .superRefine((dados, contexto) => {
    if (dados.fontePreviaValidada !== (dados.provaRelatorio !== null)) {
      contexto.addIssue({ code: 'custom', message: 'A prova do relatório exige uma prévia validada.' });
    }
    for (const itens of [dados.bloqueios, dados.avisos]) {
      if (new Set(itens.map((item) => item.codigo)).size !== itens.length) {
        contexto.addIssue({ code: 'custom', message: 'Códigos de pendência ou aviso devem ser únicos.' });
      }
    }
  });

export type ResultadoDevolucaoDof = z.infer<typeof resultadoDevolucaoDofSchema>;
export type ResultadoConferenciaDof = z.infer<typeof resultadoConferenciaDofSchema>;
export type ResultadoDevolucaoConferidoDof = z.infer<typeof resultadoDevolucaoConferidoDofSchema>;
export type UltimaDevolucaoDof = z.infer<typeof ultimaDevolucaoDofSchema>;
export type ConfirmarInicioDof = z.infer<typeof confirmarInicioDofSchema>;
export type ConferirDof = z.infer<typeof conferirDofSchema>;
export type PreconferenciaDof = z.infer<typeof preconferenciaDofSchema>;
