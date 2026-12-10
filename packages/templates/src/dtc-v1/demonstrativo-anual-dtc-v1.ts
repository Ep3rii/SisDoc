import type { ResultadoCalculoDtc } from '@sisdoc/contratos';
import { celulasDaLinha, somarColuna } from '../formatacao';
import { data, escapar } from '../html';
import type { DadosDocumentoDtc } from '../dtc/dados-documento-dtc';

type PeriodoCalculadoDtc = ResultadoCalculoDtc['periodos'][number];

/** Linha de total com as deduções somadas do resultado existente, sem recalcular as regras do domínio. */
function linhaTotalDtcV1(periodo: PeriodoCalculadoDtc): string {
  return `<tr class="total"><th>TOTAL</th>${celulasDaLinha([
    periodo.totais.diasBrutos,
    somarColuna(periodo.linhas, 'faltas'),
    somarColuna(periodo.linhas, 'ts'),
    somarColuna(periodo.linhas, 'pf'),
    somarColuna(periodo.linhas, 'ip'),
    somarColuna(periodo.linhas, 'outros'),
    periodo.totais.contribuicaoMunicipio,
    periodo.totais.efetivoExercicio,
  ])}</tr>`;
}

/** Nota dos excedentes de T/S e P/F deduzidos do efetivo exercício, quando houver. */
function notaExcedentesDtcV1(periodo: PeriodoCalculadoDtc): string {
  return periodo.excessoTs + periodo.excessoPf > 0
    ? `<p class="nota">Excedentes deduzidos do efetivo exercício no período: T/S ${escapar(periodo.excessoTs)} dia(s); P/F ${escapar(periodo.excessoPf)} dia(s).</p>`
    : '';
}

/** Monta a tabela anual de um período, com a linha de total e a nota de excedentes. */
function tabelaAnualDoPeriodoDtcV1(periodo: PeriodoCalculadoDtc): string {
  const linhas = periodo.linhas
    .map(
      (linha) =>
        `<tr>${celulasDaLinha([
          linha.ano,
          linha.diasBrutos,
          linha.faltas,
          linha.ts,
          linha.pf,
          linha.ip,
          linha.outros,
          linha.contribuicao,
          linha.efetivoExercicio,
        ])}</tr>`,
    )
    .join('');
  return `
<section class="periodo-anual">
<h3>${escapar(periodo.ordem)}º período — ${escapar(data(periodo.inicioEfetivo))} A ${escapar(data(periodo.fim))}</h3>
<table class="anual"><thead><tr><th>Ano</th><th>Dias</th><th>Faltas</th><th>T/S</th><th>P/F</th><th>I/P</th><th>Outros</th><th>Contribuição</th><th>Efetivo exercício</th></tr></thead>
<tbody>${linhas}${linhaTotalDtcV1(periodo)}</tbody></table>${notaExcedentesDtcV1(periodo)}
</section>`;
}

/** Monta demonstrativo de cada período com somas e excedentes, sem recalcular as regras do domínio. */
export function tabelasAnuaisDtcV1(dados: DadosDocumentoDtc): string {
  return dados.resultado.periodos.map(tabelaAnualDoPeriodoDtcV1).join('');
}
