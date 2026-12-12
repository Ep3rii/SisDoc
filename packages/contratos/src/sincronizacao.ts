// Pull da API externa (spec 000-baseline, US6; contrato em specs/000-baseline/contracts/api-pull.md).
// O pull entra na importação única: cada pull com mudanças vira uma carga `canal=api`.
import { z } from 'zod';
import { modoCargaSchema } from './carga';

const horarioSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Informe o horário no formato HH:MM.');

export const configuracaoSincronizacaoSchema = z.strictObject({
  url: z
    .url({ protocol: /^https?$/ })
    .max(2000)
    .refine((valor) => {
      const endereco = new URL(valor);
      return endereco.username === '' && endereco.password === '' && endereco.hash === '' && endereco.search === '';
    }, 'A URL da API não pode conter credenciais, parâmetros nem fragmento.'),
  credencialArquivo: z.string().min(1).optional(),
  /** Intervalo entre pulls; ignorado quando `horarios` é informado. */
  intervaloMinutos: z.number().int().min(5).max(10080).default(720),
  /** Horários fixos do dia (hora local do servidor), ex.: ["06:00", "18:00"]. */
  horarios: z
    .array(horarioSchema)
    .min(1)
    .max(24)
    .refine((lista) => new Set(lista).size === lista.length, 'Horários repetidos.')
    .optional(),
  limitePagina: z.number().int().min(1).max(50).default(50),
  timeoutMs: z.number().int().min(100).max(60000).default(10000),
  pausaDisjuntorMinutos: z.number().int().min(1).max(1440).default(15),
  esperaRepeticaoMs: z.number().int().min(10).max(60000).default(1000),
});

const cursorApiSchema = z
  .string()
  .min(1)
  .max(500)
  .regex(/^[\x21-\x7e]+$/);

/** Envelope de página; os itens são validados um a um (um item inválido não descarta a página). */
export const paginaApiPullSchema = z.object({
  itens: z.array(z.unknown()).max(50),
  proximo_cursor: cursorApiSchema.nullable(),
  cursor_final: cursorApiSchema,
});

export const modoPullSchema = modoCargaSchema;

export const iniciarSincronizacaoSchema = z.strictObject({
  tipo: modoPullSchema,
});

export const situacaoSincronizacaoSchema = z.strictObject({
  configurada: z.boolean(),
  intervaloMinutos: z.number().int().positive().nullable(),
  horarios: z.array(horarioSchema).nullable(),
  emAndamento: z.boolean(),
  ultimoSucessoEm: z.iso.datetime().nullable(),
  ultimaTentativaEm: z.iso.datetime().nullable(),
  proximoPrevistoEm: z.iso.datetime().nullable(),
  ultimoResultado: z.string().nullable(),
  ultimaCargaId: z.uuid().nullable(),
  falhasConsecutivas: z.number().int().nonnegative(),
  suspensoAte: z.iso.datetime().nullable(),
  /** Último sucesso há mais de 2× o intervalo (ou nenhum sucesso ainda). */
  avisoAtraso: z.boolean(),
});

export type ConfiguracaoSincronizacao = z.infer<typeof configuracaoSincronizacaoSchema>;
export type PaginaApiPull = z.infer<typeof paginaApiPullSchema>;
export type ModoPull = z.infer<typeof modoPullSchema>;
export type IniciarSincronizacao = z.infer<typeof iniciarSincronizacaoSchema>;
export type SituacaoSincronizacao = z.infer<typeof situacaoSincronizacaoSchema>;
