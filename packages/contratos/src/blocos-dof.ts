import { z } from 'zod';

export const codigoBlocoDofSchema = z.enum(['contratacao', 'transposicao', 'progressao', 'complementares']);
export type CodigoBlocoDof = z.infer<typeof codigoBlocoDofSchema>;
export const TITULOS_BLOCOS_DOF: Record<CodigoBlocoDof, string> = {
  contratacao: 'Contratação ou nomeação',
  transposicao: 'Transposição ou enquadramento',
  progressao: 'Progressão',
  complementares: 'Informações complementares',
};

export const blocoRascunhoDofSchema = z.strictObject({
  id: z.uuid(),
  codigo: codigoBlocoDofSchema,
  ativo: z.boolean(),
  texto: z
    .string()
    .max(8000)
    // eslint-disable-next-line no-control-regex -- recusa caracteres de controle no texto do bloco, mas aceita tabulação e quebras de linha
    .regex(/^[^\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]*$/),
});

export type BlocoRascunhoDof = z.infer<typeof blocoRascunhoDofSchema>;
