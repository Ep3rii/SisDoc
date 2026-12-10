import { useEffect, useLayoutEffect, useRef, useState, type JSX, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';

const LARGURA_MENU = 208;

/** Posição do quadro logo abaixo do botão, alinhado à direita dele e sem sair da janela. */
function posicaoMenu(ancora: HTMLElement, largura: number): { top: number; left: number } {
  const retangulo = ancora.getBoundingClientRect();
  return {
    top: retangulo.bottom + 4,
    left: Math.max(8, Math.min(retangulo.right - largura, window.innerWidth - largura - 8)),
  };
}

/** Esc fecha (e devolve o foco à âncora), o clique fora fecha; rolar ou redimensionar reposiciona o quadro. */
function useFechamentoMenu(
  quadro: RefObject<HTMLDivElement | null>,
  ancora: HTMLElement,
  fechar: RefObject<(focar: boolean) => void>,
  setMovimento: (mudar: (atual: number) => number) => void,
): void {
  useEffect(() => {
    const tecla = (evento: KeyboardEvent): void => {
      if (evento.key !== 'Escape') return;
      evento.preventDefault();
      fechar.current(true);
    };
    const clique = (evento: MouseEvent): void => {
      const alvo = evento.target as Node;
      if (!quadro.current?.contains(alvo) && !ancora.contains(alvo)) fechar.current(false);
    };
    const mover = (): void => setMovimento((atual) => atual + 1);
    document.addEventListener('keydown', tecla);
    document.addEventListener('mousedown', clique);
    window.addEventListener('resize', mover);
    window.addEventListener('scroll', mover, true);
    return () => {
      document.removeEventListener('keydown', tecla);
      document.removeEventListener('mousedown', clique);
      window.removeEventListener('resize', mover);
      window.removeEventListener('scroll', mover, true);
    };
  }, [ancora, quadro, fechar, setMovimento]);
}

/**
 * Menu "Mais ações" num quadro fixo sobre a página (a tabela rola na horizontal e cortaria um menu dentro dela). O
 * quadro acompanha o botão ao rolar ou redimensionar; fecha com Esc, clique fora ou foco fora.
 */
export function MenuAcoesEmissao({
  ancora,
  rotulo,
  onFechar,
  children,
}: {
  ancora: HTMLElement;
  rotulo: string;
  onFechar: (focar: boolean) => void;
  children: ReactNode;
}): JSX.Element {
  const quadro = useRef<HTMLDivElement>(null);
  const [, setMovimento] = useState(0);
  const fechar = useRef(onFechar);
  fechar.current = onFechar;
  const posicao = posicaoMenu(ancora, LARGURA_MENU);
  useLayoutEffect(() => {
    quadro.current?.querySelector<HTMLButtonElement>('button')?.focus({ preventScroll: true });
  }, []);
  useFechamentoMenu(quadro, ancora, fechar, setMovimento);
  return createPortal(
    <div
      ref={quadro}
      role="group"
      aria-label={rotulo}
      className="menu-acoes"
      style={{ top: posicao.top, left: posicao.left, width: LARGURA_MENU }}
      onBlur={(evento) => {
        const destino = evento.relatedTarget as Node | null;
        if (destino && !quadro.current?.contains(destino) && !ancora.contains(destino)) fechar.current(false);
      }}
    >
      {children}
    </div>,
    document.body,
  );
}
