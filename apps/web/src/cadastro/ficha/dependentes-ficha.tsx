import { mascararCpf, type FichaServidor } from '@sisdoc/contratos';
import type { JSX } from 'react';
import { dataTabela } from '../../compartilhado/datas-tabela';
import { EstadoConteudo } from '../../compartilhado/estado-conteudo';

/** CPF do dependente parcialmente mascarado (D8), como o do titular na faixa; o completo fica no cadastro de origem. */
function cpfParcial(cpf: string): string {
  try {
    return mascararCpf(cpf);
  } catch {
    return 'CPF em formato inesperado';
  }
}

export function DependentesFicha({ detalhe }: { detalhe: FichaServidor }): JSX.Element {
  return (
    <section aria-label="Dependentes do servidor">
      {detalhe.dependentes.length === 0 ? (
        <EstadoConteudo tipo="vazio" texto="Nenhum dependente cadastrado." />
      ) : (
        <div className="tabela tabela-historico" role="region" aria-label="Tabela de dependentes" tabIndex={0}>
          <table>
            <thead>
              <tr>
                <th scope="col">Nome</th>
                <th scope="col">CPF do dependente</th>
                <th scope="col">Parentesco</th>
                <th scope="col">Nascimento</th>
              </tr>
            </thead>
            <tbody>
              {detalhe.dependentes.map((d) => (
                <tr key={d.seq}>
                  <td>{d.nome}</td>
                  <td className="nowrap">{d.cpf ? cpfParcial(d.cpf) : 'Não consta'}</td>
                  <td>{d.parentesco}</td>
                  <td className="nowrap">{dataTabela(d.dataNascimento)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
