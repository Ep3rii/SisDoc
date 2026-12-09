import type { BlocoRascunhoDof, RascunhoDof } from '@sisdoc/contratos';
import { useState, type Dispatch, type SetStateAction } from 'react';
import { retrato, type EstadoCalculoDof } from './comparacao-dof';
import type { Gesto } from './tipos-editor-dof';

type Definir<T> = Dispatch<SetStateAction<T>>;

/** Retratos do que está gravado (ou do estado inicial da DOF nova): a diferença é o "não salvo". */
export type BaseGravadaDof = { calculo: string; blocos: string };

export type RascunhoEmEdicaoDof = {
  rascunho: RascunhoDof | null;
  /** Troca o rascunho guardado sem os efeitos da gravação; o `setRascunho` do editor é o que aplica uma gravação. */
  substituirRascunho: Definir<RascunhoDof | null>;
  blocos: BlocoRascunhoDof[];
  setBlocos: Definir<BlocoRascunhoDof[]>;
  processo: string;
  setProcesso: Definir<string>;
  removerProcesso: boolean;
  setRemoverProcesso: Definir<boolean>;
  motivo: string;
  setMotivo: Definir<string>;
  confirmouRemocao: boolean;
  setConfirmouRemocao: Definir<boolean>;
  /**
   * Conteúdo da prévia que o operador marcou como revisado: "Revisei a prévia" só vale enquanto a prévia mostrar o mesmo
   * conteúdo (achados 3 e 8). Qualquer mudança de lançamentos, textos, processo ou ajustes desfaz a marcação.
   */
  previaRevisada: string | null;
  setPreviaRevisada: Definir<string | null>;
  mensagem: string;
  setMensagem: Definir<string>;
  ocupado: Gesto | null;
  setOcupado: Definir<Gesto | null>;
  /** "Emitir agora" recusado porque o modelo da DOF não tem aprovação formal (mesmo estado da DTC; FR-032). */
  modeloSemAprovacao: boolean;
  setModeloSemAprovacao: Definir<boolean>;
  base: BaseGravadaDof;
  setBase: Definir<BaseGravadaDof>;
};

/** Rascunho aberto, textos, processo, motivo e o andamento dos gestos; a base nasce do primeiro retrato. */
export function useRascunhoEmEdicaoDof(
  rascunhoInicial: RascunhoDof | undefined,
  estadoCalculoInicial: EstadoCalculoDof,
): RascunhoEmEdicaoDof {
  const [rascunho, substituirRascunho] = useState<RascunhoDof | null>(rascunhoInicial ?? null);
  const [blocos, setBlocos] = useState<BlocoRascunhoDof[]>(rascunhoInicial?.blocos ?? []);
  const [processo, setProcesso] = useState(rascunhoInicial?.processo ?? '');
  const [removerProcesso, setRemoverProcesso] = useState(false);
  const [motivo, setMotivo] = useState('');
  const [confirmouRemocao, setConfirmouRemocao] = useState(false);
  const [previaRevisada, setPreviaRevisada] = useState<string | null>(null);
  const [mensagem, setMensagem] = useState('');
  const [ocupado, setOcupado] = useState<Gesto | null>(null);
  const [modeloSemAprovacao, setModeloSemAprovacao] = useState(false);
  const [base, setBase] = useState(() => ({
    calculo: retrato(estadoCalculoInicial),
    blocos: retrato(rascunhoInicial?.blocos ?? []),
  }));
  return {
    rascunho,
    substituirRascunho,
    blocos,
    setBlocos,
    processo,
    setProcesso,
    removerProcesso,
    setRemoverProcesso,
    motivo,
    setMotivo,
    confirmouRemocao,
    setConfirmouRemocao,
    previaRevisada,
    setPreviaRevisada,
    mensagem,
    setMensagem,
    ocupado,
    setOcupado,
    modeloSemAprovacao,
    setModeloSemAprovacao,
    base,
    setBase,
  };
}
