import { interpretarNumeroEmissao, type PaginaEmissoes } from '@sisdoc/contratos';
import { useEffect, useRef, useState, type Dispatch, type FormEvent, type RefObject, type SetStateAction } from 'react';
import type { FiltrosEmitidos } from '../../aplicacao/rotas';
import { falhaDaLista } from '../../compartilhado/estado-conteudo';
import { usePaginacaoCursor } from '../../compartilhado/paginacao';
import { api, ErroApi } from '../../infraestrutura/api';
import type { FiltrosBuscaEmissoes } from '../../infraestrutura/documentos.api';
import { memoriaFiltros } from '../../aplicacao/sessao/memoria-filtros';
import {
  chaveFiltros,
  consultaDe,
  filtrosDoEndereco,
  formularioInicial,
  formularioVazio,
  NUMERO_INVALIDO,
  numeroComAno,
  type Formulario,
} from './filtros-emitidos';
import { cursoresGuardados, guardarCursoresNoHistorico } from './historico-emitidos';

export type PropsBuscaEmitidos = {
  /** Filtros do endereço (§2): escopo, grupo, tipo, situação, número com ano e período. */
  filtros: FiltrosEmitidos;
  /** Novos filtros do endereço (replaceState, sem remontar a tela). */
  onFiltros: (filtros: FiltrosEmitidos) => void;
  onErro: (erro: unknown) => void;
  onLimpar: () => void;
};

export type FalhaEmitidos = { texto: string; conflito: boolean };
export type MenuAberto = { id: string; ancora: HTMLButtonElement };
type Paginacao = ReturnType<typeof usePaginacaoCursor>;

export type BuscaEmitidos = {
  formulario: Formulario;
  alterar: <K extends keyof Formulario>(campo: K, valor: Formulario[K]) => void;
  aplicada: FiltrosBuscaEmissoes;
  paginacao: Paginacao;
  dados: PaginaEmissoes | null;
  setDados: Dispatch<SetStateAction<PaginaEmissoes | null>>;
  falha: FalhaEmitidos | null;
  setVersao: Dispatch<SetStateAction<number>>;
  erroNumero: string | null;
  mensagem: string;
  setMensagem: Dispatch<SetStateAction<string>>;
  menu: MenuAberto | null;
  setMenu: Dispatch<SetStateAction<MenuAberto | null>>;
  buscar: (evento: FormEvent<HTMLFormElement>) => void;
  limparFiltros: () => void;
};

type ContextoBusca = {
  props: PropsBuscaEmitidos;
  podeTodos: boolean;
  formulario: Formulario;
  /** Chave dos filtros que esta tela escreveu no endereço: a volta deles pelo endereço não refaz a busca. */
  escrito: RefObject<string>;
  reiniciar: () => void;
  setFormulario: Dispatch<SetStateAction<Formulario>>;
  setAplicada: Dispatch<SetStateAction<FiltrosBuscaEmissoes>>;
  setVersao: Dispatch<SetStateAction<number>>;
  setErroNumero: Dispatch<SetStateAction<string | null>>;
  setMensagem: Dispatch<SetStateAction<string>>;
};

function buscarEmitidos(contexto: ContextoBusca, evento: FormEvent<HTMLFormElement>): void {
  const { props, podeTodos, formulario, escrito } = contexto;
  evento.preventDefault();
  const numero = formulario.numero.trim();
  if (numero && !interpretarNumeroEmissao(numero)) {
    contexto.setErroNumero(NUMERO_INVALIDO);
    return;
  }
  contexto.setErroNumero(null);
  props.onLimpar();
  contexto.setMensagem('');
  memoriaFiltros.guardarEmitidos({
    q: formulario.q.trim(),
    tipoBusca: formulario.tipoBusca,
    numeroSemAno: numero && !numeroComAno(numero) ? numero : '',
  });
  const enderecado = filtrosDoEndereco(formulario, podeTodos);
  escrito.current = chaveFiltros(enderecado);
  props.onFiltros(enderecado);
  contexto.reiniciar();
  contexto.setAplicada(consultaDe(formulario, podeTodos));
  contexto.setVersao((atual) => atual + 1);
}

/** "Limpar": esquece o termo e o número na memória, limpa o endereço e volta à primeira página, sem nova versão. */
function limparFiltrosEmitidos(contexto: ContextoBusca): void {
  memoriaFiltros.guardarEmitidos({ q: '', tipoBusca: '', numeroSemAno: '' });
  const vazio = formularioVazio(contexto.podeTodos);
  contexto.setFormulario(vazio);
  contexto.setErroNumero(null);
  contexto.escrito.current = chaveFiltros({});
  contexto.props.onFiltros({});
  contexto.reiniciar();
  contexto.setAplicada(consultaDe(vazio, contexto.podeTodos));
}

/** Leitura da página da busca aplicada; a atrasada não sobrescreve a tela depois de outra busca, página ou saída. */
function useResultadoEmitidos(
  aplicada: FiltrosBuscaEmissoes,
  cursor: string | undefined,
  versao: number,
  onErro: (erro: unknown) => void,
  setters: {
    setDados: (dados: PaginaEmissoes | null) => void;
    setFalha: (falha: FalhaEmitidos | null) => void;
    setMenu: (menu: MenuAberto | null) => void;
  },
): void {
  const { setDados, setFalha, setMenu } = setters;
  useEffect(() => {
    let corrente = true;
    setDados(null);
    setFalha(null);
    setMenu(null);
    api
      .buscarEmissoes(aplicada, cursor)
      .then((resultado) => {
        if (corrente) setDados(resultado);
      })
      .catch((erro: unknown) => {
        if (corrente)
          setFalha({ texto: falhaDaLista(erro, onErro), conflito: erro instanceof ErroApi && erro.status === 409 });
      });
    return () => {
      corrente = false;
    };
  }, [aplicada, cursor, versao, onErro, setDados, setFalha, setMenu]);
}

/**
 * Busca de Documentos emitidos: formulário, busca aplicada, paginação por cursor e resultado. Efeitos, nesta ordem: o
 * endereço trocado de fora, a pilha de cursores no histórico e a leitura da página.
 */
export function useBuscaEmitidos(props: PropsBuscaEmitidos, podeTodos: boolean): BuscaEmitidos {
  const { filtros } = props;
  const [formulario, setFormulario] = useState<Formulario>(() => formularioInicial(filtros, podeTodos));
  const [aplicada, setAplicada] = useState<FiltrosBuscaEmissoes>(() =>
    consultaDe(formularioInicial(filtros, podeTodos), podeTodos),
  );
  const paginacao = usePaginacaoCursor(cursoresGuardados(aplicada));
  const [dados, setDados] = useState<PaginaEmissoes | null>(null);
  const [falha, setFalha] = useState<FalhaEmitidos | null>(null);
  const [versao, setVersao] = useState(0);
  const [mensagem, setMensagem] = useState('');
  const [erroNumero, setErroNumero] = useState<string | null>(null);
  const [menu, setMenu] = useState<MenuAberto | null>(null);
  const escrito = useRef(chaveFiltros(filtros));
  const { cursor, pilha, reiniciar } = paginacao;

  // Endereço trocado de fora (hash digitado, Voltar/Avançar na mesma tela): o formulário e a busca seguem o endereço.
  useEffect(() => {
    const chave = chaveFiltros(filtros);
    if (chave === escrito.current) return;
    escrito.current = chave;
    const novo = formularioInicial(filtros, podeTodos);
    setFormulario(novo);
    setAplicada(consultaDe(novo, podeTodos));
    reiniciar();
  }, [filtros, podeTodos, reiniciar]);
  useEffect(() => {
    guardarCursoresNoHistorico(pilha, aplicada);
  }, [pilha, aplicada]);
  useResultadoEmitidos(aplicada, cursor, versao, props.onErro, { setDados, setFalha, setMenu });

  const alterar = <K extends keyof Formulario>(campo: K, valor: Formulario[K]): void =>
    setFormulario((atual) => ({ ...atual, [campo]: valor }));
  const contexto: ContextoBusca = {
    props,
    podeTodos,
    formulario,
    escrito,
    reiniciar,
    setFormulario,
    setAplicada,
    setVersao,
    setErroNumero,
    setMensagem,
  };
  return {
    formulario,
    alterar,
    aplicada,
    paginacao,
    dados,
    setDados,
    falha,
    setVersao,
    erroNumero,
    mensagem,
    setMensagem,
    menu,
    setMenu,
    buscar: (evento) => buscarEmitidos(contexto, evento),
    limparFiltros: () => limparFiltrosEmitidos(contexto),
  };
}
