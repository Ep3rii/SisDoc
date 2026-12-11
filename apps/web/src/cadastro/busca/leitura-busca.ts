import type { PaginaBuscaServidores } from '@sisdoc/contratos';
import type { Dispatch, RefObject, SetStateAction } from 'react';
import type { Rota } from '../../aplicacao/rotas';
import { api } from '../../infraestrutura/api';
import { memoriaBusca, type Consulta } from './memoria-busca';

/** Um vínculo da página de resultados da busca de servidores. */
export type ItemBusca = PaginaBuscaServidores['itens'][number];

/** Página guardada na memória: Voltar e Avançar não refazem a busca. */
export type PaginaLida = { consulta: Consulta; cursor: string | undefined; versao: number };

export type PedidoBusca = {
  termo: Consulta;
  cursor: string | undefined;
  versao: number;
  /** Falso depois que o efeito foi desfeito: a resposta atrasada não mexe no estado. */
  ativa: () => boolean;
  lida: RefObject<PaginaLida | null>;
  setPagina: Dispatch<SetStateAction<PaginaBuscaServidores | null>>;
  setLidoEm: Dispatch<SetStateAction<Date | null>>;
  onRota: (rota: Rota, modo: 'push' | 'replace') => void;
};

/**
 * Primeiro item quando a página inteira é de uma só pessoa (e não há próxima página); senão, `undefined`.
 */
export function unicaPessoa(resultado: PaginaBuscaServidores): ItemBusca | undefined {
  const primeiro = resultado.itens[0];
  if (!primeiro || resultado.proximoCursor) return undefined;
  return resultado.itens.every((item) => item.pessoaId === primeiro.pessoaId) ? primeiro : undefined;
}

/** A ficha aberta direto leva o vínculo só quando é o único; com mais de um, a ficha pede a escolha. */
export function rotaDaFichaDireta(resultado: PaginaBuscaServidores, primeiro: ItemBusca): Rota {
  return resultado.itens.length === 1
    ? { tela: 'servidor', pessoaId: primeiro.pessoaId, vinculo: primeiro.vinculoId }
    : { tela: 'servidor', pessoaId: primeiro.pessoaId };
}

/**
 * Lê uma página da busca e a guarda na memória da aba. Busca por CPF ou matrícula de uma única pessoa abre a ficha
 * direto (FR-006), só na primeira página; o vínculo só vai junto quando é o único (auditoria, objetivo (a)).
 */
export async function buscarPaginaDeServidores(pedido: PedidoBusca): Promise<void> {
  const { termo, cursor } = pedido;
  const resultado = await api.buscarServidores(termo.q, termo.tipo, cursor);
  const primeiro = unicaPessoa(resultado);
  if (!pedido.ativa()) return;
  const agora = new Date();
  pedido.lida.current = { consulta: termo, cursor, versao: pedido.versao };
  pedido.setPagina(resultado);
  pedido.setLidoEm(agora);
  memoriaBusca.atualizar({ pagina: resultado, lidoEm: agora });
  if (cursor || termo.tipo === 'nome' || !primeiro) return;
  memoriaBusca.atualizar({ focoVinculo: primeiro.vinculoId });
  pedido.onRota(rotaDaFichaDireta(resultado, primeiro), 'replace');
}
