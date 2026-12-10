import { useEffect, useRef } from 'react';

/**
 * Ctrl+S (ou Cmd+S) salva de qualquer etapa; nunca a página do navegador. Com um diálogo aberto, a tecla é engolida
 * sem gravar. A gravação chamada é sempre a da última renderização.
 */
export function useAtalhoSalvar(habilitado: boolean, gravar: (gesto: 'salvar') => unknown): void {
  const gravarAtual = useRef(gravar);
  gravarAtual.current = gravar;
  useEffect(() => {
    if (!habilitado) return undefined;
    const atalho = (evento: KeyboardEvent): void => {
      if ((evento.ctrlKey || evento.metaKey) && !evento.altKey && evento.key.toLowerCase() === 's') {
        evento.preventDefault();
        if (document.querySelector('dialog[open]')) return;
        void gravarAtual.current('salvar');
      }
    };
    window.addEventListener('keydown', atalho);
    return () => window.removeEventListener('keydown', atalho);
  }, [habilitado]);
}
