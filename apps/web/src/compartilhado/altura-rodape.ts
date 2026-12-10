import { useEffect, type RefObject } from 'react';

/**
 * Altura real do rodapé fixo dos assistentes em `--altura-rodape`, para o espaço inferior e o scroll-padding: o foco
 * por Tab nunca fica sob o rodapé, mesmo quando ele quebra em mais de uma linha (achado 7 da revisão). O gatilho é o
 * estado que tira o rodapé da tela (a emissão): ao mudar, a medida recomeça ou a variável sai da raiz.
 */
export function useAlturaRodape(rodape: RefObject<HTMLElement | null>, gatilho: unknown): void {
  useEffect(() => {
    const elemento = rodape.current;
    if (!elemento || typeof ResizeObserver === 'undefined') return undefined;
    const raiz = document.documentElement;
    const medir = () =>
      raiz.style.setProperty('--altura-rodape', `${Math.ceil(elemento.getBoundingClientRect().height)}px`);
    medir();
    const observador = new ResizeObserver(medir);
    observador.observe(elemento);
    return () => {
      observador.disconnect();
      raiz.style.removeProperty('--altura-rodape');
    };
  }, [rodape, gatilho]);
}
