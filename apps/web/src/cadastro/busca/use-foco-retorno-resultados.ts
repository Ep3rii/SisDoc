import type { PaginaBuscaServidores } from '@sisdoc/contratos';
import { useEffect, type RefObject } from 'react';
import { memoriaBusca } from './memoria-busca';

/** De volta aos resultados: mesma posição da lista e o foco na linha de onde a ficha foi aberta. */
export function useFocoRetornoResultados(
  mostrarResultados: boolean,
  pagina: PaginaBuscaServidores | null,
  tituloResultados: RefObject<HTMLHeadingElement | null>,
): void {
  useEffect(() => {
    if (!mostrarResultados || !pagina) return;
    const memoria = memoriaBusca.ler();
    if (!memoria || memoria.focoVinculo === null) return;
    const vinculo = memoria.focoVinculo;
    memoriaBusca.atualizar({ focoVinculo: null });
    window.scrollTo(0, memoria.rolagem);
    const origem = document.querySelector<HTMLButtonElement>(`button[data-vinculo="${vinculo}"]`);
    (origem ?? tituloResultados.current)?.focus({ preventScroll: true });
    // tituloResultados é o mesmo objeto de useRef em toda a vida da tela: nas deps, não muda quando o efeito roda.
  }, [mostrarResultados, pagina, tituloResultados]);
}
