import type { ReferenciaServidor, ResultadoCalculoDof } from '@sisdoc/contratos';
import type { EtapaDof } from '../../aplicacao/rotas';
import type { AlteracoesDof } from './alteracoes-dof';
import type { FontesPreviaDof, PreviaNaTelaDof } from './previa-editor-dof';
import type { SituacaoEdicaoDof } from './situacao-edicao-dof';
import type { CalculoDof } from './use-calculo-dof';
import type { EtapaEditorDof } from './use-etapa-dof';
import type { GestosDof } from './use-gestos-dof';
import type { LancamentosDof } from './use-lancamentos-dof';
import type { RascunhoEmEdicaoDof } from './use-rascunho-em-edicao-dof';

export type PreviaLocal =
  { resultado: ResultadoCalculoDof; erro?: undefined } | { erro: string; resultado?: undefined };
export type Gesto = 'salvar' | 'encaminhar' | 'emitir' | 'conferir' | 'recolher' | 'confirmar-inicio';
export type Pendencia = { id: string; etapa: EtapaDof; mensagem: string; alvo?: string };
export type BloqueioSalvar = { mensagem: string; etapa: EtapaDof; alvo?: string };

/** Tudo o que o assistente da DOF lê do editor: o estado de cada parte, os derivados e os gestos. */
export type EditorDof = EtapaEditorDof &
  LancamentosDof &
  CalculoDof &
  SituacaoEdicaoDof &
  FontesPreviaDof &
  PreviaNaTelaDof &
  RascunhoEmEdicaoDof &
  GestosDof &
  AlteracoesDof & {
    id: string;
    nome: string;
    matricula: string;
    csrf: string;
    onErro: (erro: unknown) => void;
    onLimpar: () => void;
    somenteLeitura: boolean;
    podeSalvar: boolean;
    referencia: ReferenciaServidor | null;
    bloqueioSalvar: BloqueioSalvar | null;
    pendencias: Pendencia[];
  };
