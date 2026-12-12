import type { PaginaBuscaServidores } from '@sisdoc/contratos';
import { useEffect, useRef, useState, type RefObject } from 'react';
import type { Rota } from '../../aplicacao/rotas';
import { falhaDaLista } from '../../compartilhado/estado-conteudo';
import { usePaginacaoCursor } from '../../compartilhado/paginacao';
import type { Props } from '../contexto';
import { gravarCursoresNoHistorico, memoriaBusca, type Consulta } from './memoria-busca';
import { buscarPaginaDeServidores, type PaginaLida } from './leitura-busca';

type EntradaBusca = {
  versaoBusca: number;
  mostrarResultados: boolean;
  onErro: Props['onErro'];
  onRota: (rota: Rota, modo: 'push' | 'replace') => void;
};

export type BuscaServidores = {
  consulta: Consulta | null;
  pagina: PaginaBuscaServidores | null;
  lidoEm: Date | null;
  falha: string | null;
  paginacao: ReturnType<typeof usePaginacaoCursor>;
  tituloResultados: RefObject<HTMLHeadingElement | null>;
  recarregar: () => void;
};

/**
 * Busca de servidores com o termo da memória da aba: a busca nova, a pilha de cursores no history.state e a leitura
 * da página (nessa ordem de efeitos).
 */
export function useBuscaServidores({ versaoBusca, mostrarResultados, onErro, onRota }: EntradaBusca): BuscaServidores {
  const inicial = memoriaBusca.ler();
  const [consulta, setConsulta] = useState<Consulta | null>(inicial?.consulta ?? null);
  const [pagina, setPagina] = useState<PaginaBuscaServidores | null>(inicial?.pagina ?? null);
  const [lidoEm, setLidoEm] = useState<Date | null>(inicial?.lidoEm ?? null);
  /** Pilha de cursores dos resultados (R12): "Anterior" repete a página anterior com o cursor dela. */
  const paginacao = usePaginacaoCursor(inicial?.pilha ?? [undefined]);
  const [falha, setFalha] = useState<string | null>(null);
  const [versao, setVersao] = useState(0);
  const lida = useRef<PaginaLida | null>(
    inicial?.pagina ? { consulta: inicial.consulta, cursor: inicial.pilha[inicial.pilha.length - 1], versao: 0 } : null,
  );
  const tituloResultados = useRef<HTMLHeadingElement>(null);
  const versaoVista = useRef(versaoBusca);
  const { cursor } = paginacao;

  // Busca nova pedida pelo operador: o termo já está na memória da aba.
  useEffect(() => {
    if (versaoVista.current === versaoBusca) return;
    versaoVista.current = versaoBusca;
    lida.current = null;
    setConsulta(memoriaBusca.ler()?.consulta ?? null);
    setPagina(null);
    setFalha(null);
    paginacao.reiniciar();
  }, [versaoBusca, paginacao]);

  // A pilha de cursores vai para o history.state da entrada dos resultados (só identificadores).
  useEffect(() => {
    if (!mostrarResultados || !consulta) return;
    memoriaBusca.atualizar({ pilha: paginacao.pilha });
    gravarCursoresNoHistorico(paginacao.pilha);
  }, [mostrarResultados, consulta, paginacao.pilha]);

  useEffect(() => {
    // Sem termo não há busca: o Início não pede pessoas à API (FR-005, US1 cena 2).
    if (!consulta || !mostrarResultados) return;
    const guardada = lida.current;
    if (guardada && guardada.consulta === consulta && guardada.cursor === cursor && guardada.versao === versao) return;
    let ativa = true;
    setPagina(null);
    setFalha(null);
    const pedido = { termo: consulta, cursor, versao, ativa: () => ativa, lida, setPagina, setLidoEm, onRota };
    buscarPaginaDeServidores(pedido).catch((erro: unknown) => {
      if (ativa) setFalha(falhaDaLista(erro, onErro));
    });
    return () => {
      ativa = false;
    };
  }, [consulta, cursor, versao, mostrarResultados, onErro, onRota]);

  const recarregar = (): void => setVersao((atual) => atual + 1);
  return { consulta, pagina, lidoEm, falha, paginacao, tituloResultados, recarregar };
}
