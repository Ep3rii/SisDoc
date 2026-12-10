import type { JSX } from 'react';

/**
 * Motivo de um botão desabilitado por regra de negócio, em texto ao lado dele (FR-032).
 * O botão aponta para este texto com `aria-describedby={motivo ? id : undefined}`. Durante uma
 * operação em andamento ("Salvando...") o motivo é `null` e nada aparece.
 */
export function MotivoBloqueio({ id, motivo }: { id: string; motivo: string | null }): JSX.Element | null {
  return motivo ? (
    <span id={id} className="motivo-bloqueio">
      {motivo}
    </span>
  ) : null;
}
