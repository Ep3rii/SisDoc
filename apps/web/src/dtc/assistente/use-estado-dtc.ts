import type {
  AcoesDocumento,
  ConteudoDtc,
  DocumentoDtc,
  FonteEmissaoDtc,
  PreviaDtc,
  SituacaoEmissao,
} from '@sisdoc/contratos';
import { useEffect, useRef, useState, type Dispatch, type RefObject, type SetStateAction } from 'react';
import type { EtapaDtc } from '../../aplicacao/rotas';
import type { Coordenador } from '../../compartilhado/escolha-coordenador';
import { useTelaAtiva } from '../../compartilhado/tela-ativa';
import { conteudoInicial } from '../contexto';
import { etapasDoTipo, type AcaoDtc, type PropsAssistenteDtc } from './tipos-assistente-dtc';

type Definir<T> = Dispatch<SetStateAction<T>>;

/** O documento na tela: a prévia da API, o conteúdo editado, o retrato gravado e a etapa aberta. */
export type ConteudoEmEdicaoDtc = {
  previa: PreviaDtc | null;
  setPrevia: Definir<PreviaDtc | null>;
  documento: DocumentoDtc | null;
  setDocumento: Definir<DocumentoDtc | null>;
  conteudo: ConteudoDtc;
  /** Retrato do que está gravado (ou do conteúdo inicial da DTC nova): o "não salvo" é a diferença. */
  base: string;
  setBase: Definir<string>;
  etapa: EtapaDtc;
  setEtapa: Definir<EtapaDtc>;
  focoEtapa: number;
  setFocoEtapa: Definir<number>;
  alvoFoco: RefObject<string | null>;
  motivo: string;
  setMotivo: Definir<string>;
  mensagem: string;
  setMensagem: Definir<string>;
  alterar: (novo: ConteudoDtc) => void;
};

/** A situação dos gestos: o que está em andamento, o conflito, a conferência, o destinatário e a emissão. */
export type SituacaoDtc = {
  ocupado: AcaoDtc | null;
  setOcupado: Definir<AcaoDtc | null>;
  conflito: string | null;
  setConflito: Definir<string | null>;
  /** Retrato do conteúdo quando o operador marcou "Conferi a prévia com os documentos": mudou, a marcação cai. */
  conferidoEm: string | null;
  setConferidoEm: Definir<string | null>;
  destinatario: Coordenador | null;
  setDestinatario: Definir<Coordenador | null>;
  emissao: SituacaoEmissao | null;
  setEmissao: Definir<SituacaoEmissao | null>;
  modeloSemAprovacao: boolean;
  setModeloSemAprovacao: Definir<boolean>;
  /** Ainda devolvida: deixa de ser ao salvar a correção (a lista já a tira de Devolvidas). */
  aindaDevolvida: boolean;
  setAindaDevolvida: Definir<boolean>;
  acoes: AcoesDocumento | undefined;
  setAcoes: Definir<AcoesDocumento | undefined>;
  fonteOriginal: FonteEmissaoDtc | null;
  setFonteOriginal: Definir<FonteEmissaoDtc | null>;
  previaRecolhida: boolean;
  setPreviaRecolhida: Definir<boolean>;
  /** A lista de coordenadores só é pedida quando o operador chega a Revisar (nada é consultado antes). */
  visitouRevisar: boolean;
  ativa: RefObject<boolean>;
};

export type EstadoDtc = ConteudoEmEdicaoDtc & SituacaoDtc;

function etapaDeAbertura(props: PropsAssistenteDtc): EtapaDtc {
  const pedida = props.etapaInicial;
  if (pedida && etapasDoTipo(props.tipo).some(([codigo]) => codigo === pedida)) return pedida;
  return 'dados';
}

function useConteudoEmEdicaoDtc(props: PropsAssistenteDtc): ConteudoEmEdicaoDtc {
  const [previa, setPrevia] = useState<PreviaDtc | null>(props.previaInicial);
  const [documento, setDocumento] = useState<DocumentoDtc | null>(props.previaInicial?.documento ?? null);
  const inicial = props.previaInicial?.documento.conteudo ?? conteudoInicial(props.tipo);
  const [conteudo, setConteudo] = useState<ConteudoDtc>(inicial);
  const [base, setBase] = useState(() => JSON.stringify(inicial));
  const [etapa, setEtapa] = useState<EtapaDtc>(() => etapaDeAbertura(props));
  const [focoEtapa, setFocoEtapa] = useState(0);
  const alvoFoco = useRef<string | null>(null);
  const [motivo, setMotivo] = useState('');
  const [mensagem, setMensagem] = useState('');
  function alterar(novo: ConteudoDtc): void {
    setConteudo(novo);
    setMensagem('');
  }
  return {
    previa,
    setPrevia,
    documento,
    setDocumento,
    conteudo,
    base,
    setBase,
    etapa,
    setEtapa,
    focoEtapa,
    setFocoEtapa,
    alvoFoco,
    motivo,
    setMotivo,
    mensagem,
    setMensagem,
    alterar,
  };
}

/**
 * Flags da lista (matriz + regra de linha da API): gravar não as muda, porque o rascunho da DTC é editado em conjunto
 * e quem não é o autor continua sem os gestos do autor. Encaminhar e retirar as descartam.
 */
function useSituacaoDtc(props: PropsAssistenteDtc, etapa: EtapaDtc): SituacaoDtc {
  const [ocupado, setOcupado] = useState<AcaoDtc | null>(null);
  const [conflito, setConflito] = useState<string | null>(null);
  const [conferidoEm, setConferidoEm] = useState<string | null>(null);
  const [destinatario, setDestinatario] = useState<Coordenador | null>(null);
  const [emissao, setEmissao] = useState<SituacaoEmissao | null>(null);
  const [modeloSemAprovacao, setModeloSemAprovacao] = useState(props.emissaoItem?.motivo === 'modelo_sem_aprovacao');
  const [aindaDevolvida, setAindaDevolvida] = useState(Boolean(props.devolvida));
  const [acoes, setAcoes] = useState(props.acoes);
  const [fonteOriginal, setFonteOriginal] = useState<FonteEmissaoDtc | null>(null);
  const [previaRecolhida, setPreviaRecolhida] = useState(false);
  const [visitouRevisar, setVisitouRevisar] = useState(false);
  const ativa = useTelaAtiva();
  useEffect(() => {
    if (etapa === 'revisar') setVisitouRevisar(true);
  }, [etapa]);
  return {
    ocupado,
    setOcupado,
    conflito,
    setConflito,
    conferidoEm,
    setConferidoEm,
    destinatario,
    setDestinatario,
    emissao,
    setEmissao,
    modeloSemAprovacao,
    setModeloSemAprovacao,
    aindaDevolvida,
    setAindaDevolvida,
    acoes,
    setAcoes,
    fonteOriginal,
    setFonteOriginal,
    previaRecolhida,
    setPreviaRecolhida,
    visitouRevisar,
    ativa,
  };
}

/** Todo o estado do assistente; o primeiro efeito é o da tela ativa, e o segundo marca a visita a Revisar. */
export function useEstadoDtc(props: PropsAssistenteDtc): EstadoDtc {
  const conteudo = useConteudoEmEdicaoDtc(props);
  return { ...conteudo, ...useSituacaoDtc(props, conteudo.etapa) };
}
