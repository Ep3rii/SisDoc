// Avisos de documentos encaminhados ao usuário e de documentos devolvidos a ele.
import { z } from 'zod';
import { tipoDocumentoSchema } from './dominio';

export const notificacoesDeclaracoesSchema = z.strictObject({
  encaminhados: z.number().int().nonnegative(),
  retornos: z.number().int().nonnegative(),
});
export const retornosDeclaracoesSchema = z.strictObject({
  itens: z.array(
    z.strictObject({
      id: z.uuid(),
      tipo: tipoDocumentoSchema,
      nome: z.string(),
      matricula: z.string(),
      devolvidoEm: z.iso.datetime(),
    }),
  ),
  proximoCursor: z.uuid().nullable(),
});
