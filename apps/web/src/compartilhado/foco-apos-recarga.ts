import { useCallback, useEffect, useRef } from 'react';

/**
 * Alvo substituto do foco quando a ação confirmada tira o acionador da tela (WCAG 2.4.3). O diálogo único devolve
 * o foco à origem ao fechar, mas a recarga seguinte (lista relida, editor fechado) pode remover a origem, e o foco
 * cairia no <body>. A tela chama `marcar()` antes de recarregar; quando o conteúdo volta (`pronto`), o foco vai ao
 * alvo estável (título da lista ou do documento), só se tiver se perdido.
 */
export function useFocoAposRecarga(pronto: boolean, alvo: () => HTMLElement | null | undefined): () => void {
  const pendente = useRef(false);
  const obterAlvo = useRef(alvo);
  obterAlvo.current = alvo;
  useEffect(() => {
    if (!pronto || !pendente.current) return;
    pendente.current = false;
    const ativo = document.activeElement;
    if (!ativo || ativo === document.body) obterAlvo.current()?.focus();
  }, [pronto]);
  return useCallback(() => {
    pendente.current = true;
  }, []);
}
