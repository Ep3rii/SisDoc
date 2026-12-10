import type { RascunhoDof } from '@sisdoc/contratos';
import { celulasDaLinha, somarColuna } from '../formatacao';
import { escapar } from '../html';

/** Totais da frequência: somas anuais das deduções e totais já calculados, sem alterar a regra. */
function totaisFrequenciaDof(resultado: RascunhoDof['resultado']): Array<number> {
  const linhas = resultado.periodo.linhas;
  return [
    somarColuna(linhas, 'faltas'),
    somarColuna(linhas, 'ts'),
    somarColuna(linhas, 'pf'),
    somarColuna(linhas, 'ip'),
    somarColuna(linhas, 'outros'),
    somarColuna(linhas, 'deducaoContribuicao'),
    resultado.totais.pb,
    resultado.totais.pv,
    resultado.totais.licencaPremio,
    resultado.totais.efetivoExercicio,
    resultado.totais.contribuicaoMunicipio,
  ];
}

/** Tabela de frequência do formulário DOF, com cabeçalho de quatro linhas e linha de TOTAL em negrito. */
export function tabelaFrequenciaDof(resultado: RascunhoDof['resultado']): string {
  const linhas = resultado.periodo.linhas
    .map(
      (linha) =>
        `<tr>${celulasDaLinha([
          linha.ano,
          linha.faltas,
          linha.ts,
          linha.pf,
          linha.ip,
          linha.outros,
          linha.deducaoContribuicao,
          linha.pb,
          linha.pv,
          linha.licencaPremio,
          linha.efetivoExercicio,
          linha.contribuicao,
        ])}</tr>`,
    )
    .join('');
  const totais = totaisFrequenciaDof(resultado)
    .map((valor) => `<td><strong>${escapar(valor)}</strong></td>`)
    .join('');
  return `<table class="frequencia"><thead>
<tr><th rowspan="4">ANO</th><th colspan="11">FREQUÊNCIA</th></tr>
<tr><th colspan="6">DEDUÇÕES</th><th colspan="5">TEMPO EM DIAS</th></tr>
<tr><th rowspan="2">FALTAS</th><th colspan="3">LICENÇAS</th><th rowspan="2">OUTROS</th><th rowspan="2">SOMA DEDUÇÕES</th><th colspan="3">INCORPORADO</th><th colspan="2">TEMPO</th></tr>
<tr><th>T/S</th><th>P/F</th><th>I/P</th><th>PB</th><th>PV</th><th>LIC/PRE</th><th>EFETIVO EXERCÍCIO</th><th>CONTRIBUIÇÃO</th></tr>
</thead><tbody>${linhas}<tr><th>TOTAL</th>${totais}</tr></tbody></table>`;
}
