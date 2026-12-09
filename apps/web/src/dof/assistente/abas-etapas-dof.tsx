import type { JSX } from 'react';
import { indiceAbaPorTecla } from '../../compartilhado/teclas-abas';
import { ETAPAS_ASSISTENTE } from '../contexto-editor-dof';
import type { EditorDof } from '../use-editor-dof';

/** Abas das 3 etapas (roving tabindex): trocar de etapa não grava nada; o teclado leva o foco à aba ativada. */
export function AbasEtapasDof({ e }: { e: EditorDof }): JSX.Element {
  return (
    <div className="abas-dof etapas-dof" role="tablist" aria-label="Etapas da DOF">
      {ETAPAS_ASSISTENTE.map(([codigo, rotulo], posicao) => (
        <button
          key={codigo}
          type="button"
          role="tab"
          id={`${e.id}-aba-${codigo}`}
          aria-controls={`${e.id}-painel-${codigo}`}
          aria-selected={e.etapa === codigo}
          tabIndex={e.etapa === codigo ? 0 : -1}
          onClick={() => {
            if (codigo !== e.etapa) e.irPara(codigo);
          }}
          onKeyDown={(evento) => {
            const destino = indiceAbaPorTecla(evento.key, posicao, ETAPAS_ASSISTENTE.length);
            if (destino === null) return;
            evento.preventDefault();
            const alvo = ETAPAS_ASSISTENTE[destino][0];
            if (alvo !== e.etapa) e.irPara(alvo, `${e.id}-aba-${alvo}`);
          }}
        >
          {posicao + 1}. {rotulo}
        </button>
      ))}
    </div>
  );
}
