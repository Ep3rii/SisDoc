import type { Papel, SituacaoEmissao } from '@sisdoc/contratos';
import { useEffect, useRef, useState, type Dispatch, type RefObject, type SetStateAction } from 'react';
import type { Confirmar, ItemResumo } from '../../compartilhado/dialogo-confirmacao';
import { DESCRICAO_EMITIR_AGORA, recusaPorModeloSemAprovacao } from '../../compartilhado/glossario';
import { useTelaAtiva } from '../../compartilhado/tela-ativa';
import { ErroApi } from '../../infraestrutura/api';
import {
  conferirDocumento,
  devolverDocumento,
  ehConflito,
  emitirDocumento,
  novaChave,
  opcoesDevolucao,
  rotuloTipo,
  type ItemDocumento,
} from '../comum';
import type { PreviaRevisao } from '../previa-revisao';
import {
  mensagemDevolvido,
  motivoComum,
  motivoConferir,
  motivoEmitir,
  permissoesDecisao,
  situacaoDecisao,
  type PermissoesDecisao,
  type SituacaoDecisao,
} from './motivos-decisao';

export type PropsPainelDecisao = {
  item: ItemDocumento;
  papel: Papel;
  csrf: string;
  /** Prévia carregada da mesma revisão do item; `null` enquanto carrega (nenhuma ação roda sem ela). */
  previa: PreviaRevisao | null;
  /** O documento saiu das listas desta sessão depois de um conflito: nenhuma ação é oferecida. */
  indisponivel: boolean;
  /** Próximo documento da mesma aba que esta sessão pode emitir ("Emitir e abrir a próxima", FR-019). */
  proxima: ItemDocumento | null;
  onConferido: () => void;
  /** Emitido; com `abrirProxima`, devolve `true` se a próxima foi aberta (senão o resultado fica nesta revisão). */
  onEmitido: (situacao: SituacaoEmissao, abrirProxima: boolean) => boolean;
  onDevolvido: (mensagem: string) => void;
  /** 409 de revisão ou de situação: a revisão recarrega o documento e esconde a ação que deixou de valer. */
  onConflito: () => void;
  onAbrirProxima: () => void;
  onAbrirNoAssistente: () => void;
  onVoltar: () => void;
  onErro: (erro: unknown) => void;
  onLimpar: () => void;
  onPendente: (valor: boolean) => void;
};

export type OcupacaoDecisao = 'conferir' | 'emitir' | 'devolver' | null;

export type AcoesDecisao = {
  ocupado: OcupacaoDecisao;
  modeloSemAprovacao: boolean;
  modeloRecusado: boolean;
  emissao: SituacaoEmissao | null;
  tituloEmitida: RefObject<HTMLHeadingElement | null>;
  situacao: SituacaoDecisao;
  permissoes: PermissoesDecisao;
  motivoConferir: string | null;
  motivoEmitir: string | null;
  motivoComum: string | null;
  conferir: () => Promise<void>;
  emitir: (abrirProxima: boolean) => Promise<void>;
  devolver: () => Promise<void>;
};

type ContextoDecisao = {
  props: PropsPainelDecisao;
  confirmar: Confirmar;
  resumo: () => ItemResumo[];
  rotulo: string;
  conferida: boolean;
  motivoConferir: string | null;
  motivoEmitir: string | null;
  ativo: RefObject<boolean>;
  /** Uma chave por documento e revisão: a nova tentativa do mesmo pedido repete a chave (idempotência). */
  chave: RefObject<string | null>;
  /** Motivo de uma devolução que falhou: volta preenchido no diálogo. */
  motivoDevolucao: RefObject<string>;
  setOcupado: Dispatch<SetStateAction<OcupacaoDecisao>>;
  setModeloSemAprovacao: Dispatch<SetStateAction<boolean>>;
  setModeloRecusado: Dispatch<SetStateAction<boolean>>;
  setEmissao: Dispatch<SetStateAction<SituacaoEmissao | null>>;
};

/** Erro de uma ação: o modelo sem aprovação vira estado visível; o 409 recarrega o documento; a queda de rede é dita. */
function tratarErroDecisao(contexto: ContextoDecisao, erro: unknown, falhaConexao: string): void {
  if (recusaPorModeloSemAprovacao(erro)) {
    contexto.setModeloSemAprovacao(true);
    contexto.setModeloRecusado(true);
    return;
  }
  contexto.props.onErro(erro instanceof ErroApi && erro.status === 0 ? new ErroApi(0, falhaConexao) : erro);
  if (ehConflito(erro)) contexto.props.onConflito();
}

/** Fim de uma ação: o botão volta e a tela deixa de ter pendência (só se ainda estiver aberta). */
function concluirAcao(contexto: ContextoDecisao): void {
  if (!contexto.ativo.current) return;
  contexto.setOcupado(null);
  contexto.props.onPendente(false);
}

function iniciarAcao(contexto: ContextoDecisao, acao: Exclude<OcupacaoDecisao, null>): void {
  contexto.props.onLimpar();
  contexto.setOcupado(acao);
  contexto.props.onPendente(true);
}

async function conferirDecisao(contexto: ContextoDecisao): Promise<void> {
  const { props, ativo } = contexto;
  if (contexto.motivoConferir || !props.previa) return;
  iniciarAcao(contexto, 'conferir');
  try {
    await conferirDocumento(props.csrf, props.item, props.previa);
    if (ativo.current) props.onConferido();
  } catch (erro) {
    if (ativo.current)
      tratarErroDecisao(
        contexto,
        erro,
        'Não foi possível confirmar a conferência. Consulte as listas antes de tentar novamente.',
      );
  } finally {
    concluirAcao(contexto);
  }
}

async function emitirDecisao(contexto: ContextoDecisao, abrirProxima: boolean): Promise<void> {
  const { props, ativo, chave, rotulo } = contexto;
  if (contexto.motivoEmitir || !props.previa) return;
  const previa = props.previa;
  // Emissão irreversível: diálogo único com o resumo do documento (FR-031); cada emissão é uma autorização explícita.
  if (
    !(await contexto.confirmar({
      titulo: `Emitir ${rotulo}`,
      rotuloAcao: abrirProxima ? 'Emitir e abrir a próxima' : `Emitir ${rotulo}`,
      descricao: contexto.conferida
        ? `A emissão reserva o número oficial, grava o registro imutável e gera o PDF. Depois de emitida, a ${rotulo} não pode ser editada; apenas cancelada.`
        : DESCRICAO_EMITIR_AGORA,
      resumo: contexto.resumo(),
    })) ||
    !ativo.current
  )
    return;
  iniciarAcao(contexto, 'emitir');
  try {
    chave.current ??= novaChave();
    const situacao = await emitirDocumento(props.csrf, props.item, previa, chave.current);
    if (!ativo.current) return;
    // Concluída a emissão, nada fica pendente: abrir a próxima não pede confirmação de saída.
    props.onPendente(false);
    if (!props.onEmitido(situacao, abrirProxima)) contexto.setEmissao(situacao);
  } catch (erro) {
    if (ativo.current)
      tratarErroDecisao(
        contexto,
        erro,
        'Não foi possível confirmar a emissão. Tente de novo: a mesma solicitação não gera número duplicado.',
      );
  } finally {
    concluirAcao(contexto);
  }
}

async function devolverDecisao(contexto: ContextoDecisao): Promise<void> {
  const { props, ativo, motivoDevolucao, rotulo, conferida } = contexto;
  const motivo = await contexto.confirmar(opcoesDevolucao(props.item, rotulo, conferida, motivoDevolucao.current));
  if (!motivo || !ativo.current) return;
  motivoDevolucao.current = motivo;
  iniciarAcao(contexto, 'devolver');
  try {
    await devolverDocumento(props.csrf, props.item, motivo);
    motivoDevolucao.current = '';
    if (ativo.current) {
      props.onPendente(false);
      props.onDevolvido(mensagemDevolvido(rotulo, conferida));
    }
  } catch (erro) {
    if (ativo.current)
      tratarErroDecisao(
        contexto,
        erro,
        'Não foi possível confirmar a devolução. Consulte as listas antes de tentar novamente.',
      );
  } finally {
    concluirAcao(contexto);
  }
}

/**
 * Estado e gestos da decisão: conferir, emitir e devolver, com o que bloqueia cada um. Efeitos, nesta ordem: a tela
 * ativa e o foco no título da emissão concluída.
 */
export function useAcoesDecisao(
  props: PropsPainelDecisao,
  revisado: boolean,
  confirmar: Confirmar,
  resumo: () => ItemResumo[],
): AcoesDecisao {
  const { item, previa, indisponivel, papel } = props;
  const [ocupado, setOcupado] = useState<OcupacaoDecisao>(null);
  const [modeloSemAprovacao, setModeloSemAprovacao] = useState(item.emissao?.motivo === 'modelo_sem_aprovacao');
  /** A recusa da emissão mostrou o estado agora: ele é anunciado; ao abrir a revisão, é estático. */
  const [modeloRecusado, setModeloRecusado] = useState(false);
  const motivoDevolucao = useRef('');
  const [emissao, setEmissao] = useState<SituacaoEmissao | null>(null);
  const chave = useRef<string | null>(null);
  const ativo = useTelaAtiva();
  const tituloEmitida = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (emissao) tituloEmitida.current?.focus();
  }, [emissao]);

  const situacao = situacaoDecisao(item, previa);
  const permissoes = permissoesDecisao(item, indisponivel, papel);
  const estadoMotivos = { ...situacao, ocupado: ocupado !== null, revisado, modeloSemAprovacao };
  const conferirBloqueado = motivoConferir(estadoMotivos);
  const emitirBloqueado = motivoEmitir(estadoMotivos);
  const contexto: ContextoDecisao = {
    props,
    confirmar,
    resumo,
    rotulo: rotuloTipo(item.tipo),
    conferida: situacao.conferida,
    motivoConferir: conferirBloqueado,
    motivoEmitir: emitirBloqueado,
    ativo,
    chave,
    motivoDevolucao,
    setOcupado,
    setModeloSemAprovacao,
    setModeloRecusado,
    setEmissao,
  };
  return {
    ocupado,
    modeloSemAprovacao,
    modeloRecusado,
    emissao,
    tituloEmitida,
    situacao,
    permissoes,
    motivoConferir: conferirBloqueado,
    motivoEmitir: emitirBloqueado,
    motivoComum: motivoComum(permissoes, conferirBloqueado, emitirBloqueado),
    conferir: () => conferirDecisao(contexto),
    emitir: (abrirProxima) => emitirDecisao(contexto, abrirProxima),
    devolver: () => devolverDecisao(contexto),
  };
}
