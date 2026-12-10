import type { JSX } from 'react';
import { indiceAbaPorTecla } from '../../compartilhado/teclas-abas';
import type { EstadoAssistenteDtc } from './use-assistente-dtc';

/** Abas das etapas (roving tabindex): trocar de etapa não grava nada; o teclado leva o foco à aba ativada. */
export function AbasEtapasDtc({ e }: { e: EstadoAssistenteDtc }): JSX.Element {
  const { id, etapa, etapas } = e;
  return (
    <div className="abas-dof etapas-dof" role="tablist" aria-label="Etapas da DTC">
      {etapas.map(([codigo, nome], posicao) => (
        <button
          key={codigo}
          type="button"
          role="tab"
          id={`${id}-aba-${codigo}`}
          aria-controls={`${id}-painel-${codigo}`}
          aria-selected={etapa === codigo}
          tabIndex={etapa === codigo ? 0 : -1}
          onClick={() => {
            if (codigo !== etapa) e.irPara(codigo);
          }}
          onKeyDown={(evento) => {
            const destino = indiceAbaPorTecla(evento.key, posicao, etapas.length);
            if (destino === null) return;
            evento.preventDefault();
            const alvo = etapas[destino][0];
            if (alvo !== etapa) e.irPara(alvo, `${id}-aba-${alvo}`);
          }}
        >
          {posicao + 1}. {nome}
        </button>
      ))}
    </div>
  );
}
