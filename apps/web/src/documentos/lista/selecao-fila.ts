import type { AbaDocumentos, ListaDocumentos } from '@sisdoc/contratos';
import type { ItemDocumento } from '../../revisao/comum';

export const elegivelFila = (item: ItemDocumento): boolean => item.acoes.emitir && (item.emissao?.elegivel ?? true);

export type SelecaoParaFila = {
  /** A tabela mostra a coluna de seleção. */
  comSelecao: boolean;
  elegiveisVisiveis: ItemDocumento[];
  /** Selecionados que continuam elegíveis, na ordem da tabela. */
  selecionadosFila: ItemDocumento[];
  todasMarcadas: boolean;
};

/**
 * Seleção para a fila de emissão (fatia 11; FR-016, FR-017): na própria tabela de Conferidas, só para quem emite pela
 * matriz e só nos itens com a flag `emitir`; os inelegíveis ficam visíveis, com a caixa bloqueada e o selo do motivo.
 */
export function selecaoParaFila(
  aba: AbaDocumentos,
  podeEmitir: boolean,
  dados: ListaDocumentos | null,
  filtroItens: ItemDocumento[],
  selecaoFila: ReadonlySet<string>,
): SelecaoParaFila {
  const comSelecao = aba === 'conferidas' && podeEmitir && Boolean(dados?.itens.some((item) => item.acoes.emitir));
  const elegiveisVisiveis = comSelecao ? filtroItens.filter(elegivelFila) : [];
  const selecionadosFila = comSelecao
    ? (dados?.itens ?? []).filter((item) => elegivelFila(item) && selecaoFila.has(item.id))
    : [];
  const todasMarcadas = elegiveisVisiveis.length > 0 && elegiveisVisiveis.every((item) => selecaoFila.has(item.id));
  return { comSelecao, elegiveisVisiveis, selecionadosFila, todasMarcadas };
}

/** Seleção nova com os itens marcados ou desmarcados. */
export function marcarNaSelecao(
  atual: ReadonlySet<string>,
  ids: readonly string[],
  valor: boolean,
): ReadonlySet<string> {
  const nova = new Set(atual);
  for (const id of ids) {
    if (valor) nova.add(id);
    else nova.delete(id);
  }
  return nova;
}
