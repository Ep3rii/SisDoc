import type { JSX } from 'react';
import { indiceAbaPorTecla } from '../../compartilhado/teclas-abas';
import type { PropsParteAssistenteDtc } from './use-assistente-dtc';

/** Abas das etapas (roving tabindex): trocar de etapa não grava nada; o teclado leva o foco à aba ativada. */
export function AbasEtapasDtc({ assistente }: PropsParteAssistenteDtc): JSX.Element {
  const { id, etapa, etapas } = assistente;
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
            if (codigo !== etapa) assistente.irPara(codigo);
          }}
          onKeyDown={(evento) => {
            const destino = indiceAbaPorTecla(evento.key, posicao, etapas.length);
            if (destino === null) return;
            evento.preventDefault();
            const alvo = etapas[destino][0];
            if (alvo !== etapa) assistente.irPara(alvo, `${id}-aba-${alvo}`);
          }}
        >
          {posicao + 1}. {nome}
        </button>
      ))}
    </div>
  );
}
