import type { PaginaUsuarios, UsuarioAdministrativo } from '@sisdoc/contratos';
import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { falhaDaLista } from '../../compartilhado/estado-conteudo';
import { useFocoAposRecarga } from '../../compartilhado/foco-apos-recarga';
import { useFiltroLista } from '../../compartilhado/filtros-lista';
import { usePaginacaoCursor } from '../../compartilhado/paginacao';
import { api } from '../../infraestrutura/api';
import { textoDoFiltro } from './gravacao-usuario';

export type ListaUsuariosCarregada = {
  pagina: PaginaUsuarios | null;
  paginacao: ReturnType<typeof usePaginacaoCursor>;
  falha: string | null;
  filtro: ReturnType<typeof useFiltroLista<UsuarioAdministrativo>>;
  recarregar: () => void;
  titulo: RefObject<HTMLHeadingElement | null>;
  focarTituloAposRecarga: () => void;
};

/** Página de usuários, com o foco que volta ao título depois da recarga (declarado antes do efeito de leitura). */
export function useListaUsuarios(onErro: (erro: unknown) => void): ListaUsuariosCarregada {
  const [pagina, setPagina] = useState<PaginaUsuarios | null>(null);
  const paginacao = usePaginacaoCursor();
  const [versao, setVersao] = useState(0);
  const [falha, setFalha] = useState<string | null>(null);
  const filtro = useFiltroLista(pagina?.itens ?? [], textoDoFiltro);
  const recarregar = useCallback(() => setVersao((atual) => atual + 1), []);
  const { cursor } = paginacao;
  const titulo = useRef<HTMLHeadingElement>(null);
  /** Depois de salvar, a lista é relida e o botão que abriu o diálogo some: o foco vai ao título da lista. */
  const focarTituloAposRecarga = useFocoAposRecarga(pagina !== null, () => titulo.current);
  useEffect(() => {
    let ativa = true;
    setPagina(null);
    setFalha(null);
    api
      .listarUsuarios(cursor)
      .then((resultado) => {
        if (ativa) setPagina(resultado);
      })
      .catch((erro: unknown) => {
        if (ativa) setFalha(falhaDaLista(erro, onErro));
      });
    return () => {
      ativa = false;
    };
  }, [cursor, versao, onErro]);
  return { pagina, paginacao, falha, filtro, recarregar, titulo, focarTituloAposRecarga };
}
