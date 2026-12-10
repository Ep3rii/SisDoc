import { useEffect, useRef, type RefObject } from 'react';

/**
 * Diz se a tela ainda está montada quando uma resposta da API chega: depois de fechada, a resposta atrasada não mexe
 * no estado nem mostra erro.
 */
export function useTelaAtiva(): RefObject<boolean> {
  const ativa = useRef(true);
  useEffect(() => {
    ativa.current = true;
    return () => {
      ativa.current = false;
    };
  }, []);
  return ativa;
}
