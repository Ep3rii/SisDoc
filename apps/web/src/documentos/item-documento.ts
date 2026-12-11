import {
  ROTULOS_DTC,
  type AbaDocumentos,
  type ConsultaListaDocumentos,
  type ListaDocumentos,
  type TipoDtc,
} from '@sisdoc/contratos';
import { api } from '../infraestrutura/api';

/** Item das listas de documentos: as ações vêm das flags da API (matriz + regra de linha), nunca de papel fixo aqui. */
export type ItemDocumento = ListaDocumentos['itens'][number];
export type GrupoDocumento = 'DOF' | 'DTC';

/** Sigla do tipo na revisão e na fila (a lista de DTCs reúne IPAM, Comissionado e INSS). */
export const rotuloTipo = (tipo: 'DOF' | TipoDtc): string => (tipo === 'DOF' ? 'DOF' : ROTULOS_DTC[tipo]);

/**
 * O documento abre na revisão (fatia 11; FR-015): conferido; encaminhado a quem não é o autor (o destinatário confere,
 * devolve ou emite; o admin só consulta); ou qualquer item cujo endereço já é o da revisão. O autor do encaminhado e
 * quem edita o rascunho continuam no assistente.
 */
export function abreNaRevisao(item: ItemDocumento): boolean {
  return (
    item.situacao === 'conferidas' ||
    (item.situacao === 'encaminhadas' && !item.acoes.retirarEncaminhamento && !item.acoes.editar)
  );
}

/** Primeira página de uma aba, na ordem padrão das listas (mais recentes primeiro, 50 por página). */
export function primeiraPaginaDaAba(
  grupo: GrupoDocumento,
  aba: AbaDocumentos,
  tipo?: TipoDtc,
): ConsultaListaDocumentos {
  return { grupo, aba, ...(tipo ? { tipo } : {}), pagina: 1, ordem: 'atualizadoEm', direcao: 'desc', limite: 50 };
}

/**
 * Procura o item nas listas do grupo (sem endpoint novo; contracts/listas-documentos.md §3): primeiro a aba dada, depois as
 * demais, só a primeira página de cada uma. `null` quando o documento saiu das listas desta sessão (emitido, por exemplo).
 */
export async function procurarItem(
  grupo: GrupoDocumento,
  id: string,
  primeira?: AbaDocumentos,
  tipo?: TipoDtc,
): Promise<ItemDocumento | null> {
  const abas: AbaDocumentos[] = ['rascunhos', 'encaminhadas', 'devolvidas', 'conferidas'];
  const ordem = primeira ? [primeira, ...abas.filter((aba) => aba !== primeira)] : abas;
  for (const aba of ordem) {
    const lista = await api.listarDocumentos(primeiraPaginaDaAba(grupo, aba, tipo));
    const item = lista.itens.find((linha) => linha.id === id);
    if (item) return item;
  }
  return null;
}
