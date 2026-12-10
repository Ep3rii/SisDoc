import type { PreconferenciaDof } from '@sisdoc/contratos';
import { useEffect, useRef, useState } from 'react';
import { api, ErroApi } from '../../infraestrutura/api';
import type { EditorDof } from '../use-editor-dof';

export type VerificacaoConcluirDof = {
  /** Relatório da revisão aberta; `null` sem verificação ou com alterações não salvas. */
  relatorio: PreconferenciaDof | null;
  verificando: boolean;
  /** A etapa já foi aberta: a lista de coordenadores só é pedida a partir daí (nada é consultado antes). */
  visitada: boolean;
};

type ProvaFonte = { revisao: number; prova: string };
type Verificacao = { revisao: number; relatorio: PreconferenciaDof };

type PassosVerificacao = {
  documento: string;
  revisao: number;
  verificarRelatorio: boolean;
  corrente: () => boolean;
  onProvaFonte: (prova: ProvaFonte) => void;
  onVerificacao: (verificacao: Verificacao) => void;
};

/** Relê a prévia (prova da fonte) e, para quem pode concluir, pede a pré-conferência do servidor com essa prova. */
async function verificarRascunhoDof(passos: PassosVerificacao): Promise<void> {
  const fonte = await api.obterPreviaDof(passos.documento);
  if (!passos.corrente()) return;
  if (fonte.documentoId !== passos.documento || fonte.revisao !== passos.revisao) {
    throw new ErroApi(409, 'O rascunho mudou durante a verificação. Reabra-o e confira a prévia de novo.');
  }
  passos.onProvaFonte({ revisao: passos.revisao, prova: fonte.provaFonte });
  if (!passos.verificarRelatorio) return;
  const relatorio = await api.verificarPreconferenciaDof(passos.documento, fonte.provaFonte);
  if (passos.corrente() && relatorio.documentoId === passos.documento && relatorio.revisao === passos.revisao)
    passos.onVerificacao({ revisao: passos.revisao, relatorio });
}

/**
 * A verificação do servidor roda sozinha ao abrir a etapa com o rascunho salvo (sem alterações locais pendentes).
 * O autor com o rascunho encaminhado não confere nem emite: nada a verificar até retirar o encaminhamento.
 */
function precisaVerificarDof(e: EditorDof, ativa: boolean, podeConferir: boolean, podeEmitir: boolean): boolean {
  return (
    ativa &&
    e.rascunho !== null &&
    !e.naoSalvo &&
    (podeConferir || podeEmitir) &&
    e.ocupado === null &&
    !e.edicaoIndisponivel &&
    !e.somenteLeitura
  );
}

/** A etapa já foi aberta alguma vez (começa com o valor de `ativa` e não volta a falso). */
function useEtapaVisitada(ativa: boolean): boolean {
  const [visitada, setVisitada] = useState(ativa);
  useEffect(() => {
    if (ativa) setVisitada(true);
  }, [ativa]);
  return visitada;
}

export function useVerificacaoConcluirDof(
  e: EditorDof,
  ativa: boolean,
  podeConferir: boolean,
  podeEmitir: boolean,
): VerificacaoConcluirDof {
  const [verificacao, setVerificacao] = useState<Verificacao | null>(null);
  const [provaFonte, setProvaFonte] = useState<ProvaFonte | null>(null);
  const [verificando, setVerificando] = useState(false);
  const visitada = useEtapaVisitada(ativa);
  /** Voltar à janela (outra aba, outro programa) relê a fonte: a prova da verificação acompanha a fonte atual. */
  const [atualizacao, setAtualizacao] = useState(0);
  useEffect(() => {
    if (!ativa) return undefined;
    const reler = () => {
      setProvaFonte(null);
      setVerificacao(null);
      setAtualizacao((valor) => valor + 1);
    };
    window.addEventListener('focus', reler);
    return () => window.removeEventListener('focus', reler);
  }, [ativa]);

  const precisaVerificar = precisaVerificarDof(e, ativa, podeConferir, podeEmitir);
  const [revisao, documento] = [e.rascunho?.revisao, e.rascunho?.id];
  const verificarRelatorio = e.podeSalvar && !e.somenteLeitura && !e.edicaoIndisponivel;
  const avisarErro = useRef(e.onErro);
  avisarErro.current = e.onErro;
  useEffect(() => {
    if (!precisaVerificar || !documento || revisao === undefined) return undefined;
    if (provaFonte?.revisao === revisao && (!verificarRelatorio || verificacao?.revisao === revisao)) return undefined;
    let corrente = true;
    setVerificando(true);
    verificarRascunhoDof({
      documento,
      revisao,
      verificarRelatorio,
      corrente: () => corrente,
      onProvaFonte: setProvaFonte,
      onVerificacao: setVerificacao,
    })
      .catch((erro: unknown) => {
        if (corrente) avisarErro.current(erro);
      })
      .finally(() => {
        if (corrente) setVerificando(false);
      });
    return () => {
      corrente = false;
    };
  }, [
    precisaVerificar,
    documento,
    revisao,
    verificarRelatorio,
    provaFonte?.revisao,
    verificacao?.revisao,
    atualizacao,
  ]);

  const relatorio = verificacao && verificacao.revisao === revisao && !e.naoSalvo ? verificacao.relatorio : null;
  return { relatorio, verificando, visitada };
}
