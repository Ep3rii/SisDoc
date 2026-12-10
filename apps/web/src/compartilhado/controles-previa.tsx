import type { JSX, ReactNode } from 'react';
import type { ModoPrevia } from './dimensoes-previa';

const NIVEIS_ZOOM = [0.5, 0.75, 1, 1.25, 1.5];

/** "Recolher prévia"/"Mostrar prévia" (FR-010), ligado à janela que controla. */
export function BotaoRecolherPrevia({
  recolhida,
  controla,
  onRecolher,
}: {
  recolhida: boolean;
  controla: string;
  onRecolher?: (recolhida: boolean) => void;
}): JSX.Element {
  return (
    <button
      type="button"
      className="secundario"
      aria-expanded={!recolhida}
      aria-controls={controla}
      onClick={() => onRecolher?.(!recolhida)}
    >
      {recolhida ? 'Mostrar prévia' : 'Recolher prévia'}
    </button>
  );
}

type PropsControlesPrevia = {
  /** Botão de recolher, quando a prévia é recolhível. */
  alternar: ReactNode;
  modo: ModoPrevia;
  zoom: number;
  onModo: (modo: ModoPrevia) => void;
  onZoom: (zoom: number) => void;
};

/** Ajuste à largura, página inteira e zoom manual da prévia. */
export function ControlesPrevia({ alternar, modo, zoom, onModo, onZoom }: PropsControlesPrevia): JSX.Element {
  return (
    <div className="acoes controles-previa" role="group" aria-label="Exibição da prévia">
      {alternar}
      <button type="button" className="secundario" onClick={() => onModo('largura')}>
        Ajustar à largura
      </button>
      <button type="button" className="secundario" onClick={() => onModo('pagina')}>
        Página inteira
      </button>
      <label>
        Zoom
        <select
          value={modo === 'manual' ? zoom : ''}
          onChange={(e) => {
            onZoom(Number(e.target.value));
            onModo('manual');
          }}
        >
          <option value="" disabled>
            Automático
          </option>
          {NIVEIS_ZOOM.map((valor) => (
            <option key={valor} value={valor}>
              {valor * 100}%
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}
