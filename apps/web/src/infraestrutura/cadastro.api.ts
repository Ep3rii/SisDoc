import {
  documentosServidorSchema,
  fichaServidorSchema,
  paginaBuscaServidoresSchema,
  referenciaServidorSchema,
  type DocumentosServidor,
  type FichaServidor,
  type PaginaBuscaServidores,
  type ReferenciaServidor,
  type TipoBuscaServidor,
  type TipoReferencia,
} from '@sisdoc/contratos';
import { parametros, requisitar, validar } from './http';

export type ConsultaReferenciaServidor = {
  vinculoId: string;
  tipo: TipoReferencia;
  limite: string;
  tipoRegistro?: string | null;
  cursor?: string;
};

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
  /**
   * Leitura auditada de `GET /servidores/:id/referencias` (cada página é registrada na auditoria pela API).
   * `tipoRegistro` é o filtro por tipo que a API já aceita: o código gravado vai como está (FR-008).
   */
  async referenciasServidor(pessoaId: string, filtro: ConsultaReferenciaServidor): Promise<ReferenciaServidor> {
    const consulta = new URLSearchParams({ vinculoId: filtro.vinculoId, tipo: filtro.tipo, limite: filtro.limite });
    if (filtro.tipoRegistro) consulta.set('tipoRegistro', filtro.tipoRegistro);
    if (filtro.cursor) consulta.set('cursor', filtro.cursor);
    return validar(
      referenciaServidorSchema,
      await requisitar(`servidores/${pessoaId}/referencias?${consulta.toString()}`),
    );
  },
};
