import { useId, useRef, type JSX, type ReactNode } from 'react';
import { indiceAbaPorTecla } from './teclas-abas';

type ItemAba = { id: string; titulo: string; conteudo: ReactNode };

type PropsListaAbas = {
  itens: ReadonlyArray<ItemAba>;
  atual: string;
  base: string;
  rotulo: string;
  classe: string;
  onSelecionar: (id: string) => void;
};

/** Botões das abas, com roving tabindex: só a aba atual entra na ordem do Tab. */
function ListaAbas({ itens, atual, base, rotulo, classe, onSelecionar }: PropsListaAbas): JSX.Element {
  return (
    <div className={classe} role="tablist" aria-label={rotulo}>
      {itens.map((item, indice) => (
        <button
          key={item.id}
          type="button"
          role="tab"
          id={`${base}-aba-${item.id}`}
          aria-controls={`${base}-painel-${item.id}`}
          aria-selected={atual === item.id}
          tabIndex={atual === item.id ? 0 : -1}
          onClick={() => onSelecionar(item.id)}
          onKeyDown={(evento) => {
            const destino = indiceAbaPorTecla(evento.key, indice, itens.length);
            if (destino === null) return;
            evento.preventDefault();
            const proxima = itens[destino];
            onSelecionar(proxima.id);
            document.getElementById(`${base}-aba-${proxima.id}`)?.focus();
          }}
        >
          {item.titulo}
        </button>
      ))}
    </div>
  );
}

type PropsPaineisAbas = {
  itens: ReadonlyArray<ItemAba>;
  atual: string;
  base: string;
  /** Abas já abertas, com a atual incluída antes desta renderização. */
  abertas: ReadonlySet<string>;
  montarAoAbrir: boolean;
};

/** Painéis das abas: o oculto continua montado (atributo `hidden`), preservando o estado. */
function PaineisAbas({ itens, atual, base, abertas, montarAoAbrir }: PropsPaineisAbas): JSX.Element {
  return (
    <>
      {itens.map((item) => (
        <div
          key={item.id}
          role="tabpanel"
          className="conteudo-aba"
          id={`${base}-painel-${item.id}`}
          aria-labelledby={`${base}-aba-${item.id}`}
          hidden={atual !== item.id}
        >
          {!montarAoAbrir || abertas.has(item.id) ? item.conteudo : null}
        </div>
      ))}
    </>
  );
}

/**
 * Alterna painéis por clique ou teclado (setas, Home e End) mantendo componentes montados e estado preservado.
 * A aba é controlada (`atual`/`onSelecionar`): a tela pode guardá-la no endereço (fatia 7, ficha: `aba` por
 * replaceState). Com `montarAoAbrir`, o painel só monta na primeira vez que é aberto e continua montado (oculto) depois,
 * com o estado preservado. O conteúdo oculto não deve ler a API por conta própria: a ficha mantém no histórico oculto o
 * vínculo com que ele foi exibido e só passa o novo quando a aba volta a ser exibida (princípio VII).
 */
export function Abas({
  itens,
  atual,
  onSelecionar,
  rotulo,
  classe = 'abas-dof',
  montarAoAbrir = false,
}: {
  itens: ReadonlyArray<ItemAba>;
  atual: string;
  onSelecionar: (id: string) => void;
  rotulo: string;
  classe?: string;
  montarAoAbrir?: boolean;
}): JSX.Element {
  const base = useId();
  const abertas = useRef(new Set<string>());
  abertas.current.add(atual);
  return (
    <>
      <ListaAbas itens={itens} atual={atual} base={base} rotulo={rotulo} classe={classe} onSelecionar={onSelecionar} />
      <PaineisAbas itens={itens} atual={atual} base={base} abertas={abertas.current} montarAoAbrir={montarAoAbrir} />
    </>
  );
}
