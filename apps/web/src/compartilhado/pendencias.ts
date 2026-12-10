import { useCallback, useEffect, useMemo, useRef } from 'react';

export type PendenciasTela = {
  parte: (chave: string) => (valor: boolean) => void;
  limpar: () => void;
};

/**
 * Soma as pendências de várias partes da mesma tela: uma parte que conclui ou cancela limpa só a sua,
 * sem apagar o aviso de alterações não salvas de outra (ex.: exclusão em uma linha e cancelamento em outra).
 */
export function usePendencias(onPendente: (valor: boolean) => void): PendenciasTela {
  const avisar = useRef(onPendente);
  useEffect(() => {
    avisar.current = onPendente;
  }, [onPendente]);
  const ativas = useRef(new Set<string>());
  const partes = useRef(new Map<string, (valor: boolean) => void>());
  const parte = useCallback((chave: string) => {
    let marcar = partes.current.get(chave);
    if (!marcar) {
      marcar = (valor: boolean) => {
        if (valor) ativas.current.add(chave);
        else ativas.current.delete(chave);
        avisar.current(ativas.current.size > 0);
      };
      partes.current.set(chave, marcar);
    }
    return marcar;
  }, []);
  /** Descarta todas as pendências da tela (o usuário já confirmou a saída). */
  const limpar = useCallback(() => {
    ativas.current.clear();
    avisar.current(false);
  }, []);
  return useMemo(() => ({ parte, limpar }), [parte, limpar]);
}
