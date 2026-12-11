import { perfilPermiteAcao, type Papel, type SituacaoEmissao } from '@sisdoc/contratos';
import { useCallback, useEffect, useRef, useState, type Dispatch, type RefObject, type SetStateAction } from 'react';
import { falhaDaLista } from '../compartilhado/estado-conteudo';
import { useTelaAtiva } from '../compartilhado/tela-ativa';
import { api } from '../infraestrutura/api';
import {
  primeiraPaginaDaAba,
  procurarItem,
  rotuloTipo,
  type GrupoDocumento,
  type ItemDocumento,
} from '../documentos/item-documento';
import { ehConflito } from './gestos-revisao';
import type { PropsPainelDecisao } from './decisao/use-acoes-decisao';
import { carregarPrevia, type PreviaRevisao } from './previa-revisao';

export type PropsRevisao = {
  item: ItemDocumento;
  grupo: GrupoDocumento;
  csrf: string;
  papel: Papel;
  /** Emissão feita por "Emitir e abrir a próxima" no documento anterior: o número e a situação do PDF ficam à vista. */
  emissaoAnterior?: SituacaoEmissao | null;
  /** Abre outro documento da lista (a próxima), com a emissão anterior. */
  onAbrir: (item: ItemDocumento, emissaoAnterior: SituacaoEmissao | null) => void;
  /** Abre o rascunho no assistente (autor do encaminhado, ou quem edita o rascunho). */
  onAbrirNoAssistente: (item: ItemDocumento) => void;
  onVoltar: (aviso?: string) => void;
  onErro: (erro: unknown) => void;
  onLimpar: () => void;
  onPendente: (valor: boolean) => void;
};

/** Respostas do painel de decisão que a revisão trata (aviso, recarga, próxima, saída). */
export type GestosRevisao = Pick<
  PropsPainelDecisao,
  'onConferido' | 'onEmitido' | 'onDevolvido' | 'onConflito' | 'onAbrirProxima' | 'onAbrirNoAssistente' | 'onVoltar'
>;

export type EstadoRevisao = {
  item: ItemDocumento;
  indisponivel: boolean;
  previa: PreviaRevisao | null;
  falha: string | null;
  proxima: ItemDocumento | null;
  aviso: string;
  titulo: RefObject<HTMLHeadingElement | null>;
  rotulo: string;
  /** "Tentar de novo" da prévia: lê a prévia outra vez. */
  setVersao: Dispatch<SetStateAction<number>>;
  gestos: GestosRevisao;
};

type Titulo = RefObject<HTMLHeadingElement | null>;

/**
 * Foco no título da revisão ao abrir (glossário da auditoria, "Foco"), se nada mais estiver com o foco; e, depois de
 * conferir ou de um 409, quando o painel remontado tirou o foco do botão acionado.
 */
function useFocoRevisao(titulo: Titulo, focarAposRecarga: RefObject<boolean>, versao: number): void {
  useEffect(() => {
    const atual = document.activeElement;
    if (!atual || atual === document.body || atual.closest('aside.barra-lateral')) titulo.current?.focus();
  }, [titulo]);

  useEffect(() => {
    if (!focarAposRecarga.current) return;
    focarAposRecarga.current = false;
    const atual = document.activeElement;
    if (!atual || atual === document.body) titulo.current?.focus();
  }, [versao, titulo, focarAposRecarga]);
}

type PreviaDaRevisao = {
  item: ItemDocumento;
  indisponivel: boolean;
  versao: number;
  recarregar: () => Promise<void>;
  setPrevia: (previa: PreviaRevisao | null) => void;
  setFalha: (falha: string | null) => void;
  avisarErro: RefObject<(erro: unknown) => void>;
  /** Uma prévia de outra revisão relê o documento uma vez; se persistir, a falha fica na tela (sem laço de recargas). */
  recarregouPelaPrevia: RefObject<boolean>;
};

function usePreviaDaRevisao(parametros: PreviaDaRevisao): void {
  const { item, indisponivel, versao, recarregar, setPrevia, setFalha, avisarErro, recarregouPelaPrevia } = parametros;
  // Quem confere ou emite um rascunho de DOF precisa da verificação de pendências vinculada à fonte da prévia.
  const verificar = item.acoes.conferir || item.acoes.emitir;
  useEffect(() => {
    if (indisponivel) return undefined;
    let corrente = true;
    setPrevia(null);
    setFalha(null);
    carregarPrevia(item, verificar)
      .then((resultado) => {
        if (corrente) {
          recarregouPelaPrevia.current = false;
          setPrevia(resultado);
        }
      })
      .catch((erro: unknown) => {
        if (!corrente) return;
        if (ehConflito(erro) && !recarregouPelaPrevia.current) {
          recarregouPelaPrevia.current = true;
          avisarErro.current(erro);
          void recarregar();
          return;
        }
        recarregouPelaPrevia.current = false;
        setFalha(falhaDaLista(erro, avisarErro.current));
      });
    return () => {
      corrente = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a prévia acompanha o documento, a revisão e a situação
  }, [item.id, item.revisao, item.situacao, verificar, versao, indisponivel]);
}

/** "Emitir e abrir a próxima" (FR-019): o próximo documento da mesma aba que esta sessão pode emitir e está elegível. */
function useProximaRevisao(
  podeEmitir: boolean,
  papel: Papel,
  grupo: GrupoDocumento,
  item: ItemDocumento,
  setProxima: (proxima: ItemDocumento | null) => void,
): void {
  const { id, situacao } = item;
  useEffect(() => {
    if (!podeEmitir || !perfilPermiteAcao(papel, 'emitir')) {
      setProxima(null);
      return undefined;
    }
    let corrente = true;
    api
      .listarDocumentos(primeiraPaginaDaAba(grupo, situacao))
      .then((lista) => {
        if (!corrente) return;
        setProxima(
          lista.itens.find((outro) => outro.id !== id && outro.acoes.emitir && (outro.emissao?.elegivel ?? true)) ??
            null,
        );
      })
      .catch(() => {
        if (corrente) setProxima(null);
      });
    return () => {
      corrente = false;
    };
  }, [podeEmitir, papel, grupo, id, situacao, setProxima]);
}

type ContextoGestos = {
  props: PropsRevisao;
  item: ItemDocumento;
  proxima: ItemDocumento | null;
  rotulo: string;
  setAviso: (aviso: string) => void;
  focarAposRecarga: RefObject<boolean>;
  recarregar: () => Promise<void>;
};

function gestosDaRevisao({
  props,
  item,
  proxima,
  rotulo,
  setAviso,
  focarAposRecarga,
  recarregar,
}: ContextoGestos): GestosRevisao {
  const alterou = (): boolean => window.dispatchEvent(new Event('sisdoc:alteracao'));
  return {
    onConferido: () => {
      setAviso(`${rotulo} conferida. Ela segue para emissão em Conferidas.`);
      alterou();
      focarAposRecarga.current = true;
      void recarregar();
    },
    onEmitido: (situacao, abrirProxima) => {
      alterou();
      setAviso('');
      if (!abrirProxima || !proxima) return false;
      props.onAbrir(proxima, situacao);
      return true;
    },
    onDevolvido: (mensagem) => {
      alterou();
      props.onVoltar(mensagem);
    },
    onConflito: () => {
      setAviso('');
      focarAposRecarga.current = true;
      void recarregar();
    },
    onAbrirProxima: () => {
      if (proxima) props.onAbrir(proxima, null);
    },
    onAbrirNoAssistente: () => props.onAbrirNoAssistente(item),
    onVoltar: () => props.onVoltar(),
  };
}

/**
 * Estado da revisão. Efeitos, nesta ordem: a tela ativa, o foco ao abrir, o foco após recarga, a prévia e a próxima.
 */
export function useRevisao(props: PropsRevisao): EstadoRevisao {
  const { grupo, papel } = props;
  const [item, setItem] = useState(props.item);
  const [indisponivel, setIndisponivel] = useState(false);
  const [previa, setPrevia] = useState<PreviaRevisao | null>(null);
  const [falha, setFalha] = useState<string | null>(null);
  const [versao, setVersao] = useState(0);
  const [proxima, setProxima] = useState<ItemDocumento | null>(null);
  const [aviso, setAviso] = useState('');
  const titulo = useRef<HTMLHeadingElement>(null);
  const recarregouPelaPrevia = useRef(false);
  /** Depois de conferir (ou de um 409), o painel é remontado e o botão acionado some: o foco volta ao título. */
  const focarAposRecarga = useRef(false);
  const ativo = useTelaAtiva();
  const avisarErro = useRef(props.onErro);
  avisarErro.current = props.onErro;
  useFocoRevisao(titulo, focarAposRecarga, versao);

  /** Relê o documento pelas listas (depois de conferir ou de um 409): ações e revisão novas, ou indisponível. */
  const recarregar = useCallback(async () => {
    try {
      const novo = await procurarItem(grupo, item.id, item.situacao, item.tipo === 'DOF' ? undefined : item.tipo);
      if (!ativo.current) return;
      if (novo) setItem(novo);
      else setIndisponivel(true);
      setVersao((atual) => atual + 1);
    } catch (erro) {
      if (ativo.current) avisarErro.current(erro);
    }
  }, [grupo, item.id, item.situacao, item.tipo, ativo]);
  usePreviaDaRevisao({ item, indisponivel, versao, recarregar, setPrevia, setFalha, avisarErro, recarregouPelaPrevia });
  useProximaRevisao(item.acoes.emitir && !indisponivel, papel, grupo, item, setProxima);

  const rotulo = rotuloTipo(item.tipo);
  const gestos = gestosDaRevisao({ props, item, proxima, rotulo, setAviso, focarAposRecarga, recarregar });
  return { item, indisponivel, previa, falha, proxima, aviso, titulo, rotulo, setVersao, gestos };
}
