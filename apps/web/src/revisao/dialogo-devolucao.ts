import type { OpcoesComMotivo } from '../compartilhado/dialogo-confirmacao';
import type { ItemDocumento } from '../documentos/item-documento';

/**
 * Diálogo da devolução ao autor, o mesmo na revisão e na fila: o conferido volta como rascunho; o encaminhado, para
 * ajustes. `motivoInicial` é o de uma devolução que falhou, para não ser digitado de novo.
 */
export function opcoesDevolucao(
  item: ItemDocumento,
  rotulo: string,
  conferida: boolean,
  motivoInicial: string,
): OpcoesComMotivo {
  return {
    titulo: 'Devolver ao autor',
    rotuloAcao: 'Devolver ao autor',
    descricao: conferida
      ? `A ${rotulo} volta ao autor como rascunho, com o motivo. A conferência anterior fica preservada no registro.`
      : `A ${rotulo} volta ao autor para ajustes, com o motivo. Ela continua não conferida.`,
    resumo: [
      ['Documento', rotulo],
      ['Servidor', item.nome],
      ['Autor', item.autorNome],
    ],
    motivo: { rotulo: 'Motivo da devolução', inicial: motivoInicial },
  };
}
