import type { SituacaoEmissao } from '@sisdoc/contratos';
import type { ItemDocumento } from './item-documento';

/** Data civil dd/mm/aaaa no fuso da instalação. */
export function dataCivil(iso: string): string {
  return new Date(iso).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });
}

/**
 * Conferência literal da emissão (FR-015b; contracts/permissoes-e-emissao.md §6). Decide pela indicação
 * `conferencia`; a data é complemento e, se faltar, o texto não vira uma afirmação falsa de "sem conferência".
 */
export function textoConferencia(situacao: SituacaoEmissao): string {
  const quando = situacao.conferidoEm ? ` em ${dataCivil(situacao.conferidoEm)}` : '';
  if (situacao.conferencia === 'coordenador')
    return `Conferida por ${situacao.conferidoPorNome ?? 'coordenador'}${quando}`;
  if (situacao.conferencia === 'autor') return `Conferida pelo autor${quando}`;
  return 'Emitida sem conferência';
}

/** Conferência vigente do item, em texto literal (FR-015b): quem conferiu e quando. */
export function textoConferenciaItem(item: ItemDocumento): string | null {
  if (!item.conferencia) return null;
  return item.conferencia.peloAutor
    ? `Conferida pelo autor em ${dataCivil(item.conferencia.conferidoEm)}`
    : `Conferida por ${item.conferencia.conferidoPorNome} em ${dataCivil(item.conferencia.conferidoEm)}`;
}
