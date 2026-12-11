import type { AnoCalculo } from '@sisdoc/contratos';
import type { JSX } from 'react';
import { DEDUCOES_ANUAIS, INCORPORACOES_ANUAIS, type CampoAnual } from '../../compartilhado/glossario';
import { limiteDoCampo, ordinal } from './base-etapa-dtc';

type AlterarAno = (ano: number, campo: CampoAnual, valor: string) => void;

/** Grade anual de um período: cabeçalho em dois níveis (Deduções, Incorporações) e a coluna Ano fixa (a nota das incorporações fica uma vez, na etapa). */
export function GradePeriodo({
  id,
  indice,
  anos,
  onAlterar,
}: {
  id: string;
  indice: number;
  anos: readonly AnoCalculo[];
  onAlterar: AlterarAno;
}): JSX.Element {
  const sufixo = indice > 0 ? ` do ${ordinal(indice)} período` : '';
  return (
    <div className="tabela tabela-dtc" role="region" aria-label={`Grade do ${ordinal(indice)} período`} tabIndex={0}>
      <table>
        <caption className="sr-only">
          Dias anuais do {ordinal(indice)} período: deduções e incorporações por ano
        </caption>
        <CabecalhoGradeDtc />
        <tbody>
          {anos.map((linha) => (
            <LinhaAnoGradeDtc
              key={linha.ano}
              id={id}
              indice={indice}
              linha={linha}
              sufixo={sufixo}
              onAlterar={onAlterar}
            />
          ))}
        </tbody>
      </table>
    </div>
  );
}

function CabecalhoGradeDtc(): JSX.Element {
  return (
    <thead>
      <tr>
        <th scope="col" rowSpan={2} className="coluna-ano">
          Ano
        </th>
        <th scope="colgroup" colSpan={DEDUCOES_ANUAIS.length}>
          Deduções
        </th>
        <th scope="colgroup" colSpan={INCORPORACOES_ANUAIS.length} className="grupo-incorporacoes">
          Incorporações
        </th>
      </tr>
      <tr>
        {[...DEDUCOES_ANUAIS, ...INCORPORACOES_ANUAIS].map(([campo, rotulo]) => (
          <th key={campo} scope="col">
            {rotulo}
          </th>
        ))}
      </tr>
    </thead>
  );
}

function LinhaAnoGradeDtc({
  id,
  indice,
  linha,
  sufixo,
  onAlterar,
}: {
  id: string;
  indice: number;
  linha: AnoCalculo;
  sufixo: string;
  onAlterar: AlterarAno;
}): JSX.Element {
  return (
    <tr>
      <th scope="row" className="coluna-ano">
        {linha.ano}
        {linha.abrangencia === 'intervalo_declarado' ? ' (parcial)' : ''}
      </th>
      {[...DEDUCOES_ANUAIS, ...INCORPORACOES_ANUAIS].map(([campo, rotulo]) => {
        const campoId = `${id}-p${indice}-${linha.ano}-${campo}`;
        return (
          <td key={campo}>
            <label className="sr-only" htmlFor={campoId}>
              {rotulo} em {linha.ano}
              {sufixo}
            </label>
            <input
              id={campoId}
              className="dias-anuais"
              type="number"
              min={0}
              inputMode="numeric"
              max={limiteDoCampo(campo)}
              value={linha[campo]}
              onChange={(evento) => onAlterar(linha.ano, campo, evento.target.value)}
            />
          </td>
        );
      })}
    </tr>
  );
}
