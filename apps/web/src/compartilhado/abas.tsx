import { useId, useRef, type ReactNode } from 'react';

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
  itens: ReadonlyArray<{ id: string; titulo: string; conteudo: ReactNode }>;
  atual: string;
  onSelecionar: (id: string) => void;
  rotulo: string;
  classe?: string;
  montarAoAbrir?: boolean;
}) {
  const base = useId();
  const abertas = useRef(new Set<string>());
  abertas.current.add(atual);
  return (
    <>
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
              let destino: number;
              if (evento.key === 'ArrowRight') destino = (indice + 1) % itens.length;
              else if (evento.key === 'ArrowLeft') destino = (indice + itens.length - 1) % itens.length;
              else if (evento.key === 'Home') destino = 0;
              else if (evento.key === 'End') destino = itens.length - 1;
              else return;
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
      {itens.map((item) => (
        <div
          key={item.id}
          role="tabpanel"
          className="conteudo-aba"
          id={`${base}-painel-${item.id}`}
          aria-labelledby={`${base}-aba-${item.id}`}
          hidden={atual !== item.id}
        >
          {!montarAoAbrir || abertas.current.has(item.id) ? item.conteudo : null}
        </div>
      ))}
    </>
  );
}
