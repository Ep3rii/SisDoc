import type { JSX, ReactNode } from 'react';
import { indiceAbaPorTecla } from './teclas-abas';

type PropsAbasEtapas<E extends string> = {
  id: string;
  etapas: ReadonlyArray<readonly [E, string]>;
  etapa: E;
  irPara: (destino: E, alvo?: string) => void;
  /** Nome acessível da lista de abas ("Etapas da DOF", "Etapas da DTC"). */
  rotulo: string;
};

/** Abas das etapas (roving tabindex): trocar de etapa não grava nada; o teclado leva o foco à aba ativada. */
export function AbasEtapas<E extends string>({ id, etapas, etapa, irPara, rotulo }: PropsAbasEtapas<E>): JSX.Element {
  return (
    <div className="abas-dof etapas-dof" role="tablist" aria-label={rotulo}>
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
            if (codigo !== etapa) irPara(codigo);
          }}
          onKeyDown={(evento) => {
            const destino = indiceAbaPorTecla(evento.key, posicao, etapas.length);
            if (destino === null) return;
            evento.preventDefault();
            const alvo = etapas[destino][0];
            if (alvo !== etapa) irPara(alvo, `${id}-aba-${alvo}`);
          }}
        >
          {posicao + 1}. {nome}
        </button>
      ))}
    </div>
  );
}

/** Painel de uma etapa: todos ficam montados e só o da etapa aberta aparece (o que foi digitado não se perde). */
export function PainelEtapa<E extends string>({
  id,
  codigo,
  etapa,
  children,
}: {
  id: string;
  codigo: E;
  etapa: E;
  children: ReactNode;
}): JSX.Element {
  return (
    <div
      role="tabpanel"
      id={`${id}-painel-${codigo}`}
      aria-labelledby={`${id}-aba-${codigo}`}
      hidden={etapa !== codigo}
    >
      {children}
    </div>
  );
}

/**
 * Foco depois da troca de etapa pedida pelo operador: o campo que o "Corrigir" apontou ou, pelas setas, Home e End, a
 * aba ativada. Alvo desabilitado ou oculto não recebe foco: vai ao título da etapa.
 */
export function focarAposTrocaDeEtapa(alvoId: string | null, titulo: HTMLElement | null): void {
  const alvo = alvoId ? document.getElementById(alvoId) : null;
  const focavel =
    alvo && !alvo.matches(':disabled') && !alvo.closest('[hidden]') && alvo.getClientRects().length > 0 ? alvo : null;
  (focavel ?? titulo)?.focus();
}
