import { escapar } from './html';

/** Monta célula do formulário com rótulo escapado; o conteúdo recebido já deve estar escapado. */
export function celulaModelo(rotulo: string, valor: string, colspan = 1): string {
  return `<td colspan="${colspan}"><span class="rotulo">${escapar(rotulo)}</span><span class="valor">${valor}</span></td>`;
}
