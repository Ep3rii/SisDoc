import {
  detalheServidorSchema,
  documentosServidorSchema,
  fichaServidorSchema,
  paginaBuscaServidoresSchema,
  type DetalheServidor,
  type PaginaBuscaServidores,
  type TipoBuscaServidor,
} from '@sisdoc/contratos';
import { parametros, requisitar, validar } from './http';

/** Consulta do cadastro (somente leitura; a correção acontece na origem). */
export const cadastroApi = {
  async fichaServidor(id: string) {
    return validar(fichaServidorSchema, await requisitar(`servidores/${id}/ficha`));
  },
  async documentosServidor(id: string, cursor?: string) {
    return validar(documentosServidorSchema, await requisitar(`servidores/${id}/documentos?${parametros(cursor)}`));
  },
  /** Pesquisa no banco local em páginas de 50; uma linha por vínculo, em ordem de matrícula e número. */
  async buscarServidores(q?: string, tipo?: TipoBuscaServidor, cursor?: string): Promise<PaginaBuscaServidores> {
    const consulta = new URLSearchParams({ limite: '50' });
    if (q) consulta.set('q', q);
    if (tipo) consulta.set('tipo', tipo);
    if (cursor) consulta.set('cursor', cursor);
    return validar(paginaBuscaServidoresSchema, await requisitar(`servidores?${consulta.toString()}`));
  },
  /** Pessoa com suas matrículas e vínculos. */
  async servidor(id: string): Promise<DetalheServidor> {
    return validar(detalheServidorSchema, await requisitar(`servidores/${id}`));
  },
};
