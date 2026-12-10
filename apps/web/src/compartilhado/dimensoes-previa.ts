import { useCallback, useEffect, useLayoutEffect, useState, type RefObject } from 'react';

/** Largura de uma página A4 a 96 dpi, em pixels. */
export const LARGURA_PAGINA = 794;
/** Altura de uma página A4 a 96 dpi, em pixels. */
const ALTURA_PAGINA = 1123;

export type ModoPrevia = 'largura' | 'pagina' | 'manual';
export type DimensoesPrevia = { largura: number; altura: number };

/**
 * Altura da janela da prévia: em telas estreitas, 65% da janela; nas largas, até o rodapé fixo (ou o fim da janela),
 * sem passar de 65%. Nunca menos de 240px.
 */
function alturaJanelaPrevia(elemento: HTMLElement, limite: number): number {
  if (window.innerWidth <= 900) return Math.max(240, Math.floor(window.innerHeight * 0.65));
  return Math.max(
    240,
    Math.min(Math.floor(window.innerHeight * 0.65), limite - elemento.getBoundingClientRect().top - 16),
  );
}

/** Escala do documento na janela: o zoom manual, ou o ajuste à largura ou à página inteira. */
export function escalaPrevia(modo: ModoPrevia, zoom: number, { largura, altura }: DimensoesPrevia): number {
  if (modo === 'manual') return zoom;
  return Math.min(largura / LARGURA_PAGINA, modo === 'pagina' ? altura / ALTURA_PAGINA : 2);
}

/**
 * Mede a janela da prévia e acompanha mudanças de tamanho (janela, painel, rodapé) e rolagem. A medida é refeita
 * quando o conteúdo ou o estado recolhido mudam.
 */
export function useDimensoesPrevia(
  destino: RefObject<HTMLDivElement | null>,
  rodape: RefObject<HTMLElement | null> | undefined,
  html: string,
  recolhida: boolean,
): DimensoesPrevia {
  const [largura, setLargura] = useState(LARGURA_PAGINA);
  const [altura, setAltura] = useState(320);
  const atualizarDimensoes = useCallback(() => {
    const elemento = destino.current;
    if (!elemento) return;
    const limite = rodape?.current ? rodape.current.getBoundingClientRect().top : window.innerHeight - 24;
    setLargura(elemento.clientWidth);
    setAltura(alturaJanelaPrevia(elemento, limite));
    // `destino` é a ref da própria prévia (mesmo objeto a vida toda): só o rodapé recria a medida.
  }, [destino, rodape]);
  // `html` e `recolhida` não são lidos, mas a medida tem de ser refeita quando o conteúdo ou a recolhida mudam.
  useLayoutEffect(atualizarDimensoes, [atualizarDimensoes, html, recolhida]);
  useEffect(() => {
    const elemento = destino.current;
    if (!elemento) return undefined;
    const atualizar = atualizarDimensoes;
    atualizar();
    const observador = new ResizeObserver(atualizar);
    observador.observe(elemento);
    if (elemento.parentElement) observador.observe(elemento.parentElement);
    const painel = elemento.closest('.painel-previa, .previa-documento');
    if (painel) observador.observe(painel);
    if (rodape?.current) observador.observe(rodape.current);
    window.addEventListener('resize', atualizar);
    window.addEventListener('scroll', atualizar, { passive: true });
    return () => {
      observador.disconnect();
      window.removeEventListener('resize', atualizar);
      window.removeEventListener('scroll', atualizar);
    };
    // `recolhida` não é lida: os observadores são reinstalados quando a janela volta a existir.
  }, [atualizarDimensoes, destino, recolhida, rodape]);
  return { largura, altura };
}
