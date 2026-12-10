import type { FichaServidor } from '@sisdoc/contratos';
import type { JSX } from 'react';
import { dataTabela } from '../../compartilhado/datas-tabela';

type Matricula = FichaServidor['matriculas'][number];

/** Vínculos da pessoa no Resumo, com o escolhido na faixa destacado. */
export function TabelaVinculos({ detalhe, vinculo }: { detalhe: FichaServidor; vinculo: string }): JSX.Element {
  return (
    <div className="tabela tabela-historico" role="region" aria-label="Tabela de vínculos" tabIndex={0}>
      <table>
        <thead>
          <tr>
            <th scope="col">Matrícula</th>
            <th scope="col">Vínculo</th>
            <th scope="col">Situação</th>
            <th scope="col">Cargo / referência</th>
            <th scope="col">Regime</th>
            <th scope="col">Órgão / setor</th>
            <th scope="col">Admissão</th>
            <th scope="col">Desligamento</th>
            <th scope="col">Classe / nível</th>
            <th scope="col">Turno / jornada</th>
          </tr>
        </thead>
        <tbody>
          {detalhe.matriculas.flatMap((matricula) =>
            matricula.vinculos.map((item) => (
              <LinhaVinculo key={item.id} matricula={matricula} item={item} escolhido={item.id === vinculo} />
            )),
          )}
        </tbody>
      </table>
    </div>
  );
}

function LinhaVinculo({
  matricula,
  item,
  escolhido,
}: {
  matricula: Matricula;
  item: Matricula['vinculos'][number];
  escolhido: boolean;
}): JSX.Element {
  return (
    <tr className={escolhido ? 'vinculo-escolhido' : undefined}>
      <td className="nowrap">
        {matricula.matricula}
        {matricula.matricula2 ? ` (matrícula 2: ${matricula.matricula2})` : ''}
      </td>
      <td className="nowrap">
        {item.numeroVinculo}
        {escolhido && (
          <>
            {' '}
            <span className="selo-situacao">Escolhido</span>
          </>
        )}
      </td>
      <td>{item.situacao}</td>
      <td>{[item.cargo, item.referencia].filter(Boolean).join(' / ')}</td>
      <td>{[item.regimeJuridico, item.categoria].filter(Boolean).join(' · ')}</td>
      <td>{[item.orgao, item.setor].filter(Boolean).join(' / ') || 'Não informado'}</td>
      <td className="nowrap">{dataTabela(item.admissao)}</td>
      <td className="nowrap">{item.desligamento ? dataTabela(item.desligamento) : 'Não informado'}</td>
      <td>{[item.classe, item.nivel].filter(Boolean).join(' / ') || '—'}</td>
      <td>
        {[item.turno, item.jornadaSemanal ? `${item.jornadaSemanal} h semanais` : null].filter(Boolean).join(' / ') ||
          '—'}
      </td>
    </tr>
  );
}
