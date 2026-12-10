import type { Dispatch, JSX, ReactNode, RefObject, SetStateAction } from 'react';
import { PreviaDocumento } from './previa-documento';

type Props = {
  /** Título acessível da prévia renderizada. */
  titulo: string;
  html: string | null;
  rodape: RefObject<HTMLElement | null>;
  recolhida: boolean;
  onRecolher: Dispatch<SetStateAction<boolean>>;
  /** O que aparece no lugar da prévia quando ela ainda não pode ser montada. */
  aviso: ReactNode;
};

/** Painel lateral de prévia dos assistentes (DOF e DTC): reflete a tela, inclusive o não salvo, e pode ser recolhido. */
export function PainelPreviaAssistente({ titulo, html, rodape, recolhida, onRecolher, aviso }: Props): JSX.Element {
  return (
    <aside className="painel-previa" aria-label="Prévia do documento">
      <p className="identificador-documento">Prévia do documento · sem validade oficial</p>
      {!recolhida && (
        <p>Reflete o que está na tela, inclusive o que ainda não foi salvo. Contém dados pessoais: proteja a tela.</p>
      )}
      {html ? (
        <PreviaDocumento
          titulo={titulo}
          html={html}
          rodape={rodape}
          recolhivel
          recolhida={recolhida}
          onRecolher={onRecolher}
        />
      ) : (
        <>
          {!recolhida && (
            <p className="aviso" role="status">
              {aviso}
            </p>
          )}
          <button
            type="button"
            className="secundario"
            aria-expanded={!recolhida}
            onClick={() => onRecolher((valor) => !valor)}
          >
            {recolhida ? 'Mostrar prévia' : 'Recolher prévia'}
          </button>
        </>
      )}
    </aside>
  );
}
