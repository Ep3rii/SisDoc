import { api } from '../../infraestrutura/api';
import { PAGINAS_DOCUMENTOS } from './tipos-ficha';

export type ItemDocumentoServidor = Awaited<ReturnType<typeof api.documentosServidor>>['itens'][number];

/**
 * DOF emitida mais recente do vínculo entre os documentos que a sessão vê: lê as páginas em sequência, no máximo
 * PAGINAS_DOCUMENTOS, e ordena por `atualizadoEm` (a mais nova primeiro).
 */
export async function buscarUltimaDofEmitida(
  pessoaId: string,
  vinculoId: string,
): Promise<ItemDocumentoServidor | undefined> {
  const emitidas: ItemDocumentoServidor[] = [];
  let cursor: string | undefined;
  for (let pagina = 0; pagina < PAGINAS_DOCUMENTOS; pagina += 1) {
    const lida = await api.documentosServidor(pessoaId, cursor);
    emitidas.push(
      ...lida.itens.filter(
        (item) =>
          item.tipo === 'DOF' &&
          item.situacao === 'emitido' &&
          item.vinculoId === vinculoId &&
          item.numero &&
          item.emissaoId,
      ),
    );
    if (!lida.proximoCursor) break;
    cursor = lida.proximoCursor;
  }
  return emitidas.sort((a, b) => b.atualizadoEm.localeCompare(a.atualizadoEm))[0];
}
