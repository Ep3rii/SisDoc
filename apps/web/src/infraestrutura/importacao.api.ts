import {
  cargaResumoSchema,
  ocorrenciaCargaSchema,
  relatorioCargaSchema,
  type OcorrenciaCarga,
} from '@sisdoc/contratos';
import { z } from 'zod';
import { enviarBruto, jsonDaResposta, requisitar, validar } from './http';

export const respostaCargaSchema = relatorioCargaSchema.extend({ cargaId: z.uuid().nullable() });
export type RespostaCarga = z.infer<typeof respostaCargaSchema>;
export const paginaCargasSchema = z.strictObject({
  itens: z.array(cargaResumoSchema),
  proximoCursor: z.string().nullable(),
});
export type PaginaCargas = z.infer<typeof paginaCargasSchema>;
const abasSchema = z.array(z.string().min(1).max(200)).min(1);

/** Importação administrativa de planilhas: o arquivo vai bruto (sem JSON) e não dispara o aviso de alteração. */
export const importacaoApi = {
  async listarCargas(cursor?: string): Promise<PaginaCargas> {
    const consulta = new URLSearchParams({ limite: '20', ...(cursor ? { cursor } : {}) });
    return validar(paginaCargasSchema, await requisitar(`admin/cargas?${consulta}`));
  },
  async ocorrenciasCarga(id: string): Promise<OcorrenciaCarga[]> {
    return validar(z.array(ocorrenciaCargaSchema), await requisitar(`admin/cargas/${id}/ocorrencias`));
  },
  async desfazerCarga(csrf: string, id: string): Promise<void> {
    await requisitar(`admin/cargas/${id}/desfazer`, 'POST', undefined, csrf);
  },
  async consultarAbasCarga(csrf: string, arquivo: File): Promise<string[]> {
    const resposta = await enviarBruto(
      'admin/cargas/abas',
      csrf,
      arquivo,
      'application/octet-stream',
      'Não foi possível consultar as abas.',
    );
    return validar(abasSchema, await jsonDaResposta(resposta));
  },
  async enviarCarga(csrf: string, consulta: URLSearchParams, arquivo: File): Promise<RespostaCarga> {
    const resposta = await enviarBruto(
      `admin/cargas?${consulta}`,
      csrf,
      arquivo,
      'application/octet-stream',
      'Não foi possível processar o arquivo.',
    );
    return validar(respostaCargaSchema, await jsonDaResposta(resposta));
  },
};
