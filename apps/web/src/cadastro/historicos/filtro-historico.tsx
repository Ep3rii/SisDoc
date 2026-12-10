import type { JSX, ReactNode } from 'react';

/**
 * Filtro por tipo de registro dos históricos. O id do campo vem de quem chama, que guarda o `useId` (o valor gerado
 * não muda com a extração). O texto de orientação chega como `children`.
 */
export function FiltroDoHistorico({
  filtroId,
  valor,
  tipos,
  rotuloTodos,
  onEscolher,
  children,
}: {
  filtroId: string;
  valor: string | null;
  tipos: ReadonlyArray<readonly [codigo: string, rotulo: string]>;
  rotuloTodos: string;
  /** Recebe o código escolhido, ou `null` para todos os tipos (valor fora da lista também vira `null`). */
  onEscolher: (codigo: string | null) => void;
  children: ReactNode;
}): JSX.Element {
  return (
    <div className="filtros-lista filtros-historico">
      <label htmlFor={filtroId}>Tipo de registro</label>
      <select
        id={filtroId}
        value={valor ?? ''}
        onChange={(evento) => {
          const escolhido = evento.target.value;
          onEscolher(tipos.some(([codigo]) => codigo === escolhido) ? escolhido : null);
        }}
      >
        <option value="">{rotuloTodos}</option>
        {tipos.map(([codigo, rotulo]) => (
          <option key={codigo} value={codigo}>
            {rotulo}
          </option>
        ))}
      </select>
      <p>{children}</p>
    </div>
  );
}
