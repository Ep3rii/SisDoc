import {
  documentosServidorSchema,
  fichaServidorSchema,
  paginaBuscaServidoresSchema,
  type DocumentosServidor,
  type FichaServidor,
  type PaginaBuscaServidores,
  type TipoBuscaServidor,
} from '@sisdoc/contratos';
import { parametros, requisitar, validar } from './http';

/** Consulta do cadastro (somente leitura; a correção acontece na origem). */
export const cadastroApi = {
  async fichaServidor(id: string): Promise<FichaServidor> {
    return validar(fichaServidorSchema, await requisitar(`servidores/${id}/ficha`));
  },
  async documentosServidor(id: string, cursor?: string): Promise<DocumentosServidor> {
    return validar(documentosServidorSchema, await requisitar(`servidores/${id}/documentos?${parametros(cursor)}`));
  },
  /**
   * Pesquisa no banco local em páginas de 50; uma linha por vínculo, em ordem de matrícula e número.
   * O termo é obrigatório (FR-005): não existe lista de pessoas sem termo.
   */
  async buscarServidores(q: string, tipo?: TipoBuscaServidor, cursor?: string): Promise<PaginaBuscaServidores> {
    const consulta = new URLSearchParams({ limite: '50', q });
    if (tipo) consulta.set('tipo', tipo);
    if (cursor) consulta.set('cursor', cursor);
    return validar(paginaBuscaServidoresSchema, await requisitar(`servidores?${consulta.toString()}`));
  },
};
