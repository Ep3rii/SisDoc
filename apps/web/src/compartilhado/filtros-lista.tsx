import { useState, type Dispatch, type JSX, type ReactNode, type SetStateAction } from 'react';

export type FiltroLista<T> = { busca: string; setBusca: Dispatch<SetStateAction<string>>; itens: T[]; total: number };

/** Normaliza acentos e caixa exclusivamente para comparação, sem alterar valores exibidos. */
function normalizar(valor: string): string {
  return valor
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase('pt-BR');
}

/** Filtra apenas itens carregados e preserva a contagem original; não pesquisa outras páginas. */
export function useFiltroLista<T>(itens: readonly T[], texto: (item: T) => string): FiltroLista<T> {
  const [busca, setBusca] = useState('');
  const termo = normalizar(busca).trim();
  const filtrados = itens.filter((item) => normalizar(texto(item)).includes(termo));
  return { busca, setBusca, itens: filtrados, total: itens.length };
}

/** Padroniza busca e atualização da lista com guarda opcional para formulários pendentes. */
export function FiltrosLista({
  filtro,
  onAtualizar,
  antesAlterar,
  children,
}: {
  filtro: { busca: string; setBusca: (valor: string) => void; itens: readonly unknown[]; total: number };
  onAtualizar?: () => void;
  antesAlterar?: () => boolean;
  children?: ReactNode;
}): JSX.Element {
  const podeAlterar = (): boolean => !antesAlterar || antesAlterar();
  return (
    <div className="filtros-lista" role="search" aria-label="Filtros da lista carregada">
      {children}
      <label>
        Filtrar lista carregada
        <input
          type="search"
          autoComplete="off"
          maxLength={200}
          placeholder="Nome, matrícula, situação ou outro valor exibido"
          value={filtro.busca}
          onChange={(evento) => {
            if (podeAlterar()) filtro.setBusca(evento.target.value);
          }}
        />
      </label>
      <button
        type="button"
        className="secundario"
        disabled={!filtro.busca}
        onClick={() => {
          if (podeAlterar()) filtro.setBusca('');
        }}
      >
        Limpar filtro
      </button>
      {onAtualizar && (
        <button
          type="button"
          className="secundario"
          onClick={() => {
            if (podeAlterar()) onAtualizar();
          }}
        >
          Atualizar lista
        </button>
      )}
      <p role="status">
        {filtro.itens.length} de {filtro.total} registros carregados. O filtro não pesquisa outras páginas.
      </p>
      {filtro.busca && filtro.itens.length === 0 && <p>Nenhum registro corresponde ao filtro nesta lista.</p>}
    </div>
  );
}
