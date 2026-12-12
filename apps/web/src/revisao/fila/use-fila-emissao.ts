import { useEffect, useRef, useState, type Dispatch, type RefObject, type SetStateAction } from 'react';
import type { Confirmar } from '../../compartilhado/dialogo-confirmacao';
import { falhaDaLista } from '../../compartilhado/estado-conteudo';
import { useTelaAtiva } from '../../compartilhado/tela-ativa';
import { rotuloTipo, type GrupoDocumento, type ItemDocumento } from '../../documentos/item-documento';
import { opcoesDevolucao } from '../dialogo-devolucao';
import { devolverDocumento, emitirDocumento } from '../gestos-revisao';
import { carregarPrevia, previaDoItem, type PreviaRevisao } from '../previa-revisao';
import {
  entradasDaFila,
  falhaDaAutorizacao,
  falhaDaDevolucao,
  inelegivelFila,
  lerSelecaoEmConferidas,
  motivoAutorizar,
  motivoPular,
  type Entrada,
} from './entradas-fila';

export type PropsFilaEmissao = {
  grupo: GrupoDocumento;
  /** Seleção vinda do history.state: só UUIDs (contracts/rotas-web.md §4). */
  ids: readonly string[];
  csrf: string;
  onVoltar: () => void;
  onErro: (erro: unknown) => void;
  onLimpar: () => void;
  onPendente: (valor: boolean) => void;
};

type OcupacaoFila = 'emitir' | 'devolver' | null;
type Titulo = RefObject<HTMLHeadingElement | null>;
type AvisarErro = RefObject<(erro: unknown) => void>;

export type FilaEmissaoEstado = {
  entradas: Entrada[] | null;
  falha: string | null;
  naFila: Entrada[];
  fora: Entrada[];
  atual: Entrada | null;
  posicao: number;
  item: ItemDocumento | null;
  previa: PreviaRevisao | null;
  prontaPrevia: boolean;
  falhaPrevia: string | null;
  ocupado: OcupacaoFila;
  motivoAutorizar: string | null;
  motivoPular: string | null;
  titulo: Titulo;
  tituloItem: Titulo;
  tituloResumo: Titulo;
  setVersao: Dispatch<SetStateAction<number>>;
  setVersaoPrevia: Dispatch<SetStateAction<number>>;
  autorizar: () => Promise<void>;
  devolver: () => Promise<void>;
  pular: () => void;
};

type ContextoFila = {
  props: PropsFilaEmissao;
  confirmar: Confirmar;
  atual: Entrada | null;
  item: ItemDocumento | null;
  previa: PreviaRevisao | null;
  motivoAutorizar: string | null;
  ativo: RefObject<boolean>;
  setOcupado: Dispatch<SetStateAction<OcupacaoFila>>;
  atualizar: (documento: string, mudanca: Partial<Entrada>) => void;
};

/**
 * A seleção é achada nas páginas de Conferidas: os que saíram dela (emitidos numa fila interrompida, devolvidos ou
 * alterados) ficam fora da fila, visíveis, e nunca são emitidos de novo por aqui.
 */
function useSelecaoDaFila(
  grupo: GrupoDocumento,
  ids: readonly string[],
  versao: number,
  setEntradas: (entradas: Entrada[] | null) => void,
  setFalha: (falha: string | null) => void,
  avisarErro: AvisarErro,
): void {
  const chaveIds = ids.join(',');
  useEffect(() => {
    if (!ids.length) {
      setEntradas([]);
      return undefined;
    }
    let corrente = true;
    setEntradas(null);
    setFalha(null);
    lerSelecaoEmConferidas(grupo, ids)
      .then((achados) => {
        if (!corrente) return;
        setEntradas(entradasDaFila(ids, achados));
      })
      .catch((erro: unknown) => {
        if (corrente) setFalha(falhaDaLista(erro, avisarErro.current));
      });
    return () => {
      corrente = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a seleção é a do endereço (ids), comparada pelo conteúdo
  }, [grupo, chaveIds, versao]);
}

/** Uma prévia por vez, a do documento atual; a resposta atrasada de outro documento é descartada. */
function usePreviaDaFila(
  item: ItemDocumento | null,
  versaoPrevia: number,
  setPrevia: (previa: PreviaRevisao | null) => void,
  setFalhaPrevia: (falha: string | null) => void,
  avisarErro: AvisarErro,
): void {
  useEffect(() => {
    if (!item) {
      setPrevia(null);
      return undefined;
    }
    let corrente = true;
    setPrevia(null);
    setFalhaPrevia(null);
    carregarPrevia(item, false)
      .then((resultado) => {
        if (corrente) setPrevia(resultado);
      })
      .catch((erro: unknown) => {
        if (corrente) setFalhaPrevia(falhaDaLista(erro, avisarErro.current));
      });
    return () => {
      corrente = false;
    };
  }, [item, versaoPrevia, setPrevia, setFalhaPrevia, avisarErro]);
}

/** Fim de uma ação: o botão volta e a tela deixa de ter pendência (só se ainda estiver aberta). */
function concluirAcaoFila(contexto: ContextoFila): void {
  if (!contexto.ativo.current) return;
  contexto.setOcupado(null);
  contexto.props.onPendente(false);
}

async function autorizarNaFila(contexto: ContextoFila): Promise<void> {
  const { props, atual, item, previa, ativo, atualizar } = contexto;
  if (!atual || !item || !previa || contexto.motivoAutorizar) return;
  props.onLimpar();
  contexto.setOcupado('emitir');
  props.onPendente(true);
  atualizar(atual.id, { erro: '' });
  try {
    const situacao = await emitirDocumento(props.csrf, item, previa, atual.chave);
    if (ativo.current) atualizar(atual.id, { resultado: 'emitida', situacao, incerta: false });
    window.dispatchEvent(new Event('sisdoc:alteracao'));
  } catch (erro) {
    if (!ativo.current) return;
    atualizar(atual.id, falhaDaAutorizacao(erro));
  } finally {
    concluirAcaoFila(contexto);
  }
}

async function devolverNaFila(contexto: ContextoFila): Promise<void> {
  const { props, atual, item, ativo, atualizar } = contexto;
  if (!atual || !item) return;
  const motivo = await contexto.confirmar(opcoesDevolucao(item, rotuloTipo(item.tipo), true, atual.motivo));
  if (!motivo || !ativo.current) return;
  atualizar(atual.id, { motivo });
  props.onLimpar();
  contexto.setOcupado('devolver');
  props.onPendente(true);
  try {
    await devolverDocumento(props.csrf, item, motivo);
    if (ativo.current) atualizar(atual.id, { resultado: 'devolvida', erro: '', motivo: '' });
    window.dispatchEvent(new Event('sisdoc:alteracao'));
  } catch (erro) {
    if (!ativo.current) return;
    atualizar(atual.id, falhaDaDevolucao(erro));
  } finally {
    concluirAcaoFila(contexto);
  }
}

function pularNaFila({ props, atual, atualizar }: ContextoFila): void {
  if (!atual || atual.incerta) return;
  props.onLimpar();
  atualizar(atual.id, { resultado: 'pulada', erro: '' });
}

/** Foco no título do documento a partir do segundo e no do resumo ao concluir. */
function useFocoDaFila(
  tituloItem: Titulo,
  tituloResumo: Titulo,
  atual: Entrada | null,
  posicao: number,
  concluida: boolean,
): void {
  // Documento novo na fila: o foco vai ao título dele (a autorização seguinte nunca sai de um Enter repetido).
  const idAtual = atual?.id;
  useEffect(() => {
    if (idAtual && posicao > 1) tituloItem.current?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- só a troca de documento move o foco
  }, [idAtual]);
  useEffect(() => {
    if (concluida) tituloResumo.current?.focus();
  }, [concluida, tituloResumo]);
}

/** Muda uma entrada no lugar; as demais (e o item de cada uma) continuam as mesmas referências. */
function atualizarEntrada(
  setEntradas: Dispatch<SetStateAction<Entrada[] | null>>,
  documento: string,
  mudanca: Partial<Entrada>,
): void {
  setEntradas(
    (atuais) => atuais?.map((entrada) => (entrada.id === documento ? { ...entrada, ...mudanca } : entrada)) ?? atuais,
  );
}

/** Títulos que recebem o foco; o da fila, ao abrir (antes de a seleção ser lida). */
function useTitulosDaFila(): Pick<FilaEmissaoEstado, 'titulo' | 'tituloItem' | 'tituloResumo'> {
  const titulo = useRef<HTMLHeadingElement>(null);
  const tituloItem = useRef<HTMLHeadingElement>(null);
  const tituloResumo = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    titulo.current?.focus();
  }, []);
  return { titulo, tituloItem, tituloResumo };
}

/** Documentos da fila (os achados em Conferidas), os de fora, o atual (primeiro pendente) e a posição dele. */
function posicaoNaFila(entradas: Entrada[] | null): Pick<FilaEmissaoEstado, 'naFila' | 'fora' | 'atual' | 'posicao'> {
  const naFila = entradas?.filter((entrada) => entrada.item !== null) ?? [];
  const fora = entradas?.filter((entrada) => entrada.item === null) ?? [];
  const atual = naFila.find((entrada) => entrada.resultado === 'pendente') ?? null;
  return { naFila, fora, atual, posicao: atual ? naFila.indexOf(atual) + 1 : 0 };
}

/**
 * Estado e gestos da fila de emissão. Efeitos, nesta ordem: a tela ativa, o foco no título ao abrir, a leitura da
 * seleção, a prévia do documento atual, o foco no documento e o foco no resumo.
 */
export function useFilaEmissao(props: PropsFilaEmissao, confirmar: Confirmar): FilaEmissaoEstado {
  const [entradas, setEntradas] = useState<Entrada[] | null>(null);
  const [falha, setFalha] = useState<string | null>(null);
  const [versao, setVersao] = useState(0);
  const [previa, setPrevia] = useState<PreviaRevisao | null>(null);
  const [falhaPrevia, setFalhaPrevia] = useState<string | null>(null);
  const [versaoPrevia, setVersaoPrevia] = useState(0);
  const [ocupado, setOcupado] = useState<OcupacaoFila>(null);
  const ativo = useTelaAtiva();
  const avisarErro = useRef(props.onErro);
  avisarErro.current = props.onErro;
  const titulos = useTitulosDaFila();
  useSelecaoDaFila(props.grupo, props.ids, versao, setEntradas, setFalha, avisarErro);
  const { naFila, fora, atual, posicao } = posicaoNaFila(entradas);
  const item = atual?.item ?? null;
  usePreviaDaFila(item, versaoPrevia, setPrevia, setFalhaPrevia, avisarErro);
  useFocoDaFila(
    titulos.tituloItem,
    titulos.tituloResumo,
    atual,
    posicao,
    entradas !== null && naFila.length > 0 && !atual,
  );

  const atualizar = (documento: string, mudanca: Partial<Entrada>): void =>
    atualizarEntrada(setEntradas, documento, mudanca);
  const prontaPrevia = item !== null && previaDoItem(previa, item);
  const bloqueioAutorizar = motivoAutorizar(ocupado !== null, prontaPrevia, inelegivelFila(item, previa));
  const contexto: ContextoFila = {
    props,
    confirmar,
    atual,
    item,
    previa,
    motivoAutorizar: bloqueioAutorizar,
    ativo,
    setOcupado,
    atualizar,
  };
  return {
    entradas,
    falha,
    naFila,
    fora,
    atual,
    posicao,
    item,
    previa,
    prontaPrevia,
    falhaPrevia,
    ocupado,
    ...titulos,
    setVersao,
    setVersaoPrevia,
    motivoAutorizar: bloqueioAutorizar,
    motivoPular: motivoPular(ocupado !== null, atual),
    autorizar: () => autorizarNaFila(contexto),
    devolver: () => devolverNaFila(contexto),
    pular: () => pularNaFila(contexto),
  };
}
