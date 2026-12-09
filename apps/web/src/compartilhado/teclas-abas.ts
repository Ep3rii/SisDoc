/**
 * Aba de destino pelo teclado no roving tabindex (APG "Tabs"): setas circulam, Home e End vão às pontas. Outras teclas
 * devolvem `null` e seguem o comportamento padrão do navegador (sem preventDefault).
 */
export function indiceAbaPorTecla(tecla: string, posicao: number, total: number): number | null {
  if (tecla === 'ArrowRight') return (posicao + 1) % total;
  if (tecla === 'ArrowLeft') return (posicao + total - 1) % total;
  if (tecla === 'Home') return 0;
  if (tecla === 'End') return total - 1;
  return null;
}
