import { useEffect } from 'react';

/** "/" leva à busca do cabeçalho (ou à do Início); fora de campos de texto, sem buscar: a busca só roda com Enter. */
function focarBusca(evento: KeyboardEvent): void {
  if (evento.key !== '/' || evento.ctrlKey || evento.altKey || evento.metaKey || evento.isComposing) return;
  const alvo = evento.target;
  if (alvo instanceof HTMLElement && (alvo.closest('input, textarea, select') || alvo.isContentEditable)) return;
  if (document.querySelector('[role="dialog"], dialog[open]')) return;
  const campo =
    document.querySelector<HTMLInputElement>('.busca-inicio input[name="q"]') ??
    document.querySelector<HTMLInputElement>('.cabecalho input[name="q"]');
  if (!campo) return;
  evento.preventDefault();
  campo.focus();
}

export function useAtalhoBusca(): void {
  useEffect(() => {
    window.addEventListener('keydown', focarBusca);
    return () => window.removeEventListener('keydown', focarBusca);
  }, []);
}
