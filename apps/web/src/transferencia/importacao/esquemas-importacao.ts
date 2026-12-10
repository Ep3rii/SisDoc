import { cargaResumoSchema, relatorioCargaSchema } from '@sisdoc/contratos';
import { z } from 'zod';

export const LIMITE_BYTES = 64 * 1024 * 1024;

export const respostaCargaSchema = relatorioCargaSchema.extend({ cargaId: z.uuid().nullable() });
export type RespostaCarga = z.infer<typeof respostaCargaSchema>;
export const paginaCargasSchema = z.strictObject({
  itens: z.array(cargaResumoSchema),
  proximoCursor: z.string().nullable(),
});
export type PaginaCargas = z.infer<typeof paginaCargasSchema>;
export const abasSchema = z.array(z.string().min(1).max(200)).min(1);
