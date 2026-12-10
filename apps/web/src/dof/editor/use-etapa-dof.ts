import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import type { EtapaDof } from '../../aplicacao/rotas';

export type EtapaEditorDof = {
  etapa: EtapaDof;
  irPara: (destino: EtapaDof, alvo?: string) => void;
  /** Conta as trocas de etapa pedidas pelo operador: cada uma leva o foco ao título ou ao alvo (acessibilidade). */
  focoEtapa: number;
  /** Campo que recebe o foco depois da troca de etapa ("Corrigir"); `null` leva ao título. */
  alvoFoco: RefObject<string | null>;
};

/** Etapa aberta no assistente. A troca é avisada a quem abriu (o endereço guarda a etapa), nunca na montagem. */
export function useEtapaDof(
  etapaInicial: EtapaDof | undefined,
  onEtapa: ((etapa: EtapaDof) => void) | undefined,
): EtapaEditorDof {
  const [etapa, setEtapaInterna] = useState<EtapaDof>(etapaInicial ?? 'lancamentos');
  const etapaAvisada = useRef(etapa);
  const avisarEtapa = useRef(onEtapa);
  avisarEtapa.current = onEtapa;
  useEffect(() => {
    if (etapaAvisada.current === etapa) return;
    etapaAvisada.current = etapa;
    avisarEtapa.current?.(etapa);
  }, [etapa]);
  const [focoEtapa, setFocoEtapa] = useState(0);
  const alvoFoco = useRef<string | null>(null);
  const irPara = useCallback((destino: EtapaDof, alvo?: string) => {
    setEtapaInterna(destino);
    alvoFoco.current = alvo ?? null;
    setFocoEtapa((valor) => valor + 1);
  }, []);
  return { etapa, irPara, focoEtapa, alvoFoco };
}
