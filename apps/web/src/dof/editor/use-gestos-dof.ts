import type { RascunhoDof, SituacaoEmissao } from '@sisdoc/contratos';
import { useRef } from 'react';
import { useAtalhoSalvar } from '../../compartilhado/atalho-salvar';
import type { ChaveEmissaoRevisao } from '../../compartilhado/chave-emissao';
import { conferirDof, emitirDof, encaminharDof, recolherDof } from './conclusao-dof';
import {
  criarAplicarSalvo,
  gravarRascunhoDof,
  type ContextoGestosDof,
  type EntradaGestosDof,
  type PassosGravacaoDof,
} from './gravacao-dof';
import type { Gesto } from './tipos-editor-dof';

export type GestosDof = {
  /** Aplica um rascunho gravado (inclusive por outro gesto, como a confirmação do início). */
  setRascunho: (salvo: RascunhoDof) => void;
  gravar: (gesto?: Gesto) => Promise<RascunhoDof | null>;
  encaminhar: (destinatarioId: string, destinatarioNome: string) => Promise<boolean>;
  emitir: () => Promise<SituacaoEmissao | null>;
  conferir: () => Promise<boolean>;
  recolher: (motivoRetirada: string) => Promise<boolean>;
};

/**
 * Gravação (botão ou Ctrl+S) e gestos compostos "Salvar e encaminhar", "Emitir agora" e "Salvar e conferir". São
 * refeitos a cada render, sem memorização: cada gesto fecha sobre os valores do render em que começou.
 */
export function useGestosDof(entrada: EntradaGestosDof): GestosDof {
  const avisarSalvo = useRef(entrada.onSalvo);
  avisarSalvo.current = entrada.onSalvo;
  const blocosNaTela = useRef(entrada.blocos);
  blocosNaTela.current = entrada.blocos;
  const processoNaTela = useRef({ processo: entrada.processo, removerProcesso: entrada.removerProcesso });
  processoNaTela.current = { processo: entrada.processo, removerProcesso: entrada.removerProcesso };
  const salvando = useRef(false);
  const chaveEmissao = useRef<ChaveEmissaoRevisao | null>(null);
  const contexto: ContextoGestosDof = { ...entrada, avisarSalvo, blocosNaTela, processoNaTela, salvando, chaveEmissao };
  const aplicarSalvo = criarAplicarSalvo(contexto);
  const passos: PassosGravacaoDof = {
    aplicarSalvo,
    gravar: (gesto = 'salvar') => gravarRascunhoDof(contexto, aplicarSalvo, gesto),
  };
  useAtalhoSalvar(entrada.podeSalvar && !entrada.edicaoIndisponivel, passos.gravar);
  return {
    setRascunho: aplicarSalvo,
    gravar: passos.gravar,
    encaminhar: (destinatarioId, destinatarioNome) => encaminharDof(contexto, passos, destinatarioId, destinatarioNome),
    emitir: () => emitirDof(contexto, passos),
    conferir: () => conferirDof(contexto, passos),
    recolher: (motivoRetirada) => recolherDof(contexto, passos, motivoRetirada),
  };
}
