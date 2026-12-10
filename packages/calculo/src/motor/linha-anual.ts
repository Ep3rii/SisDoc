import type { AnoCalculo } from '@sisdoc/contratos';
import type { dividirIntervaloPorAno } from '../calendario';
import { falhaCalculo, somaSegura } from './somas';
import type { AvisoCalculo, DadosCalculo, FalhaCalculo, LinhaAnual, TotaisCalculo } from './tipos-calculo';

export type SegmentoAnual = ReturnType<typeof dividirIntervaloPorAno>[number];

/** Acumulados que atravessam os anos do período; a função anual os atualiza no lugar. */
export type EstadoAcumulados = {
  acumuladoTs: number;
  acumuladoPf: number;
  excessoTsPeriodo: number;
  excessoPfPeriodo: number;
};

/** O que cada ano precisa saber do período: regras, escopo, ordem informada e avisos acumulados. */
export type ContextoPeriodo = {
  dados: DadosCalculo;
  escopo: 'vinculo' | 'periodo';
  ordem: number;
  avisos: AvisoCalculo[];
};

type DeducoesAno = {
  excessoTs: number;
  excessoPf: number;
  deducaoContribuicao: number;
  deducaoExercicio: number;
};

function informadosNoAno(entradaAno: AnoCalculo): number {
  return somaSegura(
    entradaAno.faltas,
    entradaAno.ts,
    entradaAno.pf,
    entradaAno.ip,
    entradaAno.outros,
    entradaAno.pb,
    entradaAno.pv,
    entradaAno.licencaPremio,
  );
}

function afastamentosNoAno(entradaAno: AnoCalculo): number {
  return somaSegura(entradaAno.faltas, entradaAno.ts, entradaAno.pf, entradaAno.ip, entradaAno.outros);
}

function anoCivilCompleto(segmento: SegmentoAnual): boolean {
  const anoTexto = String(segmento.ano).padStart(4, '0');
  return segmento.inicio === `${anoTexto}-01-01` && segmento.fim === `${anoTexto}-12-31`;
}

/** Confere intervalo parcial, incorporações da DTC e afastamentos antes de acumular o ano. */
function verificarEntradaAno(
  segmento: SegmentoAnual,
  entradaAno: AnoCalculo,
  contexto: ContextoPeriodo,
): FalhaCalculo | null {
  const { dados, ordem, avisos } = contexto;
  const { ano } = segmento;
  // A soma é feita antes da condição porque pode lançar RangeError (limite_numerico) mesmo em ano completo.
  const informados = informadosNoAno(entradaAno);
  if (!anoCivilCompleto(segmento) && entradaAno.abrangencia === 'ano_civil' && informados > 0) {
    return falhaCalculo(
      avisos,
      'ano_parcial_nao_confirmado',
      'Confirme os valores referentes ao intervalo parcial, sem rateio automático.',
      ordem,
      ano,
    );
  }
  if (dados.tipo !== 'DOF' && (entradaAno.pb > 0 || entradaAno.pv > 0 || entradaAno.licencaPremio > 0)) {
    avisos.push({
      codigo: 'incorporacao_dtc_provisoria',
      mensagem:
        'Incorporações anuais informadas na DTC são provisórias e exigem validação documental e aprovação do modelo.',
      periodo: ordem,
      ano,
    });
  }
  if (afastamentosNoAno(entradaAno) <= segmento.dias) return null;
  avisos.push({
    codigo: 'deducoes_excedem_dias',
    mensagem: 'Os afastamentos informados excedem os dias disponíveis no ano.',
    periodo: ordem,
    ano,
  });
  return falhaCalculo(avisos, 'afastamentos_excedem_dias', 'Revise os afastamentos antes de calcular.', ordem, ano);
}

function montarLinhaAnual(segmento: SegmentoAnual, entradaAno: AnoCalculo, deducoes: DeducoesAno): LinhaAnual {
  const bruto = segmento.dias;
  return {
    ano: segmento.ano,
    inicio: segmento.inicio,
    fim: segmento.fim,
    diasBrutos: bruto,
    faltas: entradaAno.faltas,
    ts: entradaAno.ts,
    pf: entradaAno.pf,
    ip: entradaAno.ip,
    outros: entradaAno.outros,
    excessoTs: deducoes.excessoTs,
    excessoPf: deducoes.excessoPf,
    deducaoContribuicao: deducoes.deducaoContribuicao,
    deducaoExercicio: deducoes.deducaoExercicio,
    contribuicao: bruto - deducoes.deducaoContribuicao,
    efetivoExercicio: bruto - deducoes.deducaoExercicio,
    pb: entradaAno.pb,
    pv: entradaAno.pv,
    licencaPremio: entradaAno.licencaPremio,
  };
}

/** Totais que a linha anual soma ao período; a contribuição total é refeita no fim do período. */
export function totaisDaLinha(linha: LinhaAnual): TotaisCalculo {
  return {
    diasBrutos: linha.diasBrutos,
    contribuicaoMunicipio: linha.contribuicao,
    efetivoExercicio: linha.efetivoExercicio,
    totalContribuicao: linha.contribuicao,
    pb: linha.pb,
    pv: linha.pv,
    licencaPremio: linha.licencaPremio,
  };
}

/**
 * Calcula um ano do período e atualiza os acumulados recebidos.
 * No escopo vínculo o excesso anual é só a parte do limite ultrapassada neste ano.
 */
export function calcularLinhaAnual(
  segmento: SegmentoAnual,
  porAno: Map<number, AnoCalculo>,
  estado: EstadoAcumulados,
  contexto: ContextoPeriodo,
): LinhaAnual | FalhaCalculo {
  const { regras } = contexto.dados;
  const entradaAno = porAno.get(segmento.ano);
  if (!entradaAno) {
    return falhaCalculo(contexto.avisos, 'anos_incompletos', 'Faltam valores anuais.', contexto.ordem, segmento.ano);
  }
  const falhaAno = verificarEntradaAno(segmento, entradaAno, contexto);
  if (falhaAno) return falhaAno;
  const anteriorAnoTs = estado.acumuladoTs;
  const anteriorAnoPf = estado.acumuladoPf;
  estado.acumuladoTs = somaSegura(estado.acumuladoTs, entradaAno.ts);
  estado.acumuladoPf = somaSegura(estado.acumuladoPf, entradaAno.pf);
  const excessoTs =
    contexto.escopo === 'vinculo'
      ? Math.max(0, estado.acumuladoTs - regras.limiteTs) - Math.max(0, anteriorAnoTs - regras.limiteTs)
      : 0;
  const excessoPf =
    contexto.escopo === 'vinculo' && regras.pfEntraNaSoma
      ? Math.max(0, estado.acumuladoPf - regras.limitePf) - Math.max(0, anteriorAnoPf - regras.limitePf)
      : 0;
  estado.excessoTsPeriodo = somaSegura(estado.excessoTsPeriodo, excessoTs);
  estado.excessoPfPeriodo = somaSegura(estado.excessoPfPeriodo, excessoPf);
  const deducaoContribuicao = somaSegura(entradaAno.faltas, entradaAno.ip, entradaAno.outros);
  const deducaoExercicio = somaSegura(deducaoContribuicao, excessoTs, excessoPf);
  return montarLinhaAnual(segmento, entradaAno, { excessoTs, excessoPf, deducaoContribuicao, deducaoExercicio });
}
