import type { PaginaBuscaServidores } from '@sisdoc/contratos';
import type { JSX } from 'react';
import type { Rota } from '../../aplicacao/rotas';
import { memoriaBusca } from '../contexto';

type ItemBusca = PaginaBuscaServidores['itens'][number];

type GrupoPessoa = { pessoaId: string; nome: string; cpfMascarado: string; vinculos: ItemBusca[] };

type AcoesEtiqueta = {
  trocarContexto: (acao: () => void) => void;
  onLimpar: () => void;
  onRota: (rota: Rota, modo: 'push' | 'replace') => void;
};

/** Agrupa as linhas da busca (uma por vínculo) por pessoa, na ordem em que a API as devolveu (FR-006). */
function agruparPorPessoa(itens: ReadonlyArray<ItemBusca>): GrupoPessoa[] {
  const grupos: GrupoPessoa[] = [];
  for (const item of itens) {
    const grupo = grupos.find((atual) => atual.pessoaId === item.pessoaId);
    if (grupo) grupo.vinculos.push(item);
    else grupos.push({ pessoaId: item.pessoaId, nome: item.nome, cpfMascarado: item.cpfMascarado, vinculos: [item] });
  }
  return grupos;
}

/** Uma linha por pessoa, com os vínculos como etiquetas que abrem a ficha. */
export function TabelaResultados({ itens, ...acoes }: AcoesEtiqueta & { itens: ItemBusca[] }): JSX.Element {
  const grupos = agruparPorPessoa(itens);
  return (
    <>
      <p className="nota-tabela">
        {grupos.length === 1 ? '1 pessoa' : `${grupos.length} pessoas`} nesta página (
        {itens.length === 1 ? '1 vínculo' : `${itens.length} vínculos`}). Escolha o vínculo para abrir a ficha.
      </p>
      <div className="tabela">
        <table className="tabela-resultados">
          <thead>
            <tr>
              <th scope="col">Nome</th>
              <th scope="col">CPF</th>
              <th scope="col">Vínculos</th>
            </tr>
          </thead>
          <tbody>
            {grupos.map((grupo) => (
              <tr key={grupo.pessoaId}>
                <td>{grupo.nome}</td>
                <td className="nowrap">{grupo.cpfMascarado}</td>
                <td>
                  <ul className="etiquetas-vinculo">
                    {grupo.vinculos.map((item) => (
                      <li key={item.vinculoId}>
                        <EtiquetaVinculo item={item} {...acoes} />
                      </li>
                    ))}
                  </ul>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function EtiquetaVinculo({ item, trocarContexto, onLimpar, onRota }: AcoesEtiqueta & { item: ItemBusca }): JSX.Element {
  return (
    <button
      type="button"
      className="secundario etiqueta-vinculo"
      data-vinculo={item.vinculoId}
      onClick={() =>
        trocarContexto(() => {
          onLimpar();
          memoriaBusca.atualizar({ focoVinculo: item.vinculoId, rolagem: window.scrollY });
          onRota({ tela: 'servidor', pessoaId: item.pessoaId, vinculo: item.vinculoId }, 'push');
        })
      }
    >
      <span className="sr-only">{`Abrir ficha de ${item.nome}, matrícula ${item.matricula}, vínculo ${item.numeroVinculo}: `}</span>
      <span className="nowrap">{`${item.matricula} · vínculo ${item.numeroVinculo}`}</span>
      {` · ${item.cargo} · ${item.situacao}`}
    </button>
  );
}
