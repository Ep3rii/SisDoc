import { dividirIntervaloPorAno } from '../calendario';
import { calcularLinhaAnual, totaisDaLinha, type ContextoPeriodo, type EstadoAcumulados } from './linha-anual';
import { falhaCalculo, somaSegura, somarTotais, totaisVazios } from './somas';
import type {
  AvisoCalculo,
  DadosCalculo,
  FalhaCalculo,
  LinhaAnual,
  PeriodoCalculado,
  PeriodoOrdenado,
  ResultadoCalculo,
  TotaisCalculo,
} from './tipos-calculo';
import { indexarAnos, validarAcumuladoAnterior } from './validacao-calculo';

type AcumuladosAnteriores = { ts: number; pf: number };

type PeriodoConcluido = { periodo: PeriodoCalculado; acumuladoTs: number; acumuladoPf: number };

/** Ajusta excessos por período, emite os avisos de limite e fecha a contribuição total. */
function finalizarTotaisPeriodo(
  estado: EstadoAcumulados,
  totais: TotaisCalculo,
  contexto: ContextoPeriodo,
): FalhaCalculo | null {
  const { dados, escopo, ordem, avisos } = contexto;
  const { regras } = dados;
  if (escopo === 'periodo') {
    estado.excessoTsPeriodo = Math.max(0, estado.acumuladoTs - regras.limiteTs);
    estado.excessoPfPeriodo = regras.pfEntraNaSoma ? Math.max(0, estado.acumuladoPf - regras.limitePf) : 0;
    totais.efetivoExercicio -= somaSegura(estado.excessoTsPeriodo, estado.excessoPfPeriodo);
  }
  if (estado.acumuladoTs > regras.limiteTs) {
    avisos.push({
      codigo: 'limite_ts_excedido',
      mensagem: 'O limite provisório de T/S foi ultrapassado.',
      periodo: ordem,
    });
  }
  if (estado.acumuladoPf > regras.limitePf) {
    avisos.push({
      codigo: 'limite_pf_excedido',
      mensagem: 'O limite provisório de P/F foi ultrapassado.',
      periodo: ordem,
    });
  }
  if (totais.efetivoExercicio < 0) {
    avisos.push({
      codigo: 'deducoes_excedem_dias',
      mensagem: 'As deduções excedem os dias disponíveis.',
      periodo: ordem,
    });
    return falhaCalculo(avisos, 'deducoes_excedem_periodo', 'Revise as deduções antes de calcular.', ordem);
  }
  totais.totalContribuicao = somaSegura(totais.contribuicaoMunicipio, totais.pb, totais.pv, totais.licencaPremio);
  return null;
}

/** Ajusta à posse o início anterior a ela e registra o aviso de que a mudança exige confirmação. */
function inicioAjustadoPosse(periodo: PeriodoOrdenado, posse: string, avisos: AvisoCalculo[]): string {
  const inicio = periodo.inicio < posse ? posse : periodo.inicio;
  if (inicio !== periodo.inicio) {
    avisos.push({
      codigo: 'inicio_ajustado_posse',
      mensagem: 'O início foi ajustado à posse; a alteração exige confirmação.',
      periodo: periodo.ordem,
    });
  }
  return inicio;
}

/** Calcula um período a partir dos acumulados que o período anterior deixou. */
function calcularPeriodo(
  periodo: PeriodoOrdenado,
  dados: DadosCalculo,
  anteriores: AcumuladosAnteriores,
  avisos: AvisoCalculo[],
): PeriodoConcluido | FalhaCalculo {
  const inicio = inicioAjustadoPosse(periodo, dados.posse, avisos);
  if (inicio > periodo.fim) {
    return falhaCalculo(avisos, 'periodo_antes_posse', 'O período termina antes da posse.', periodo.ordem);
  }
  const escopo = dados.regras.escopoPorTipo[dados.tipo];
  const contextoAcumulado = {
    periodo,
    inicio,
    escopo,
    posse: dados.posse,
    anteriorTs: anteriores.ts,
    anteriorPf: anteriores.pf,
  };
  const falhaAcumulado = validarAcumuladoAnterior(contextoAcumulado, avisos);
  if (falhaAcumulado) return falhaAcumulado;
  const porAno = indexarAnos(periodo, inicio, avisos);
  if (!(porAno instanceof Map)) return porAno;
  const contexto: ContextoPeriodo = { dados, escopo, ordem: periodo.ordem, avisos };
  const estado: EstadoAcumulados = {
    acumuladoTs: periodo.acumuladoAnterior?.ts ?? 0,
    acumuladoPf: periodo.acumuladoAnterior?.pf ?? 0,
    excessoTsPeriodo: 0,
    excessoPfPeriodo: 0,
  };
  const linhas: LinhaAnual[] = [];
  const totais = totaisVazios();
  for (const segmento of dividirIntervaloPorAno(inicio, periodo.fim)) {
    const linha = calcularLinhaAnual(segmento, porAno, estado, contexto);
    if ('sucesso' in linha) return linha;
    linhas.push(linha);
    somarTotais(totais, totaisDaLinha(linha));
  }
  const falhaTotais = finalizarTotaisPeriodo(estado, totais, contexto);
  if (falhaTotais) return falhaTotais;
  return {
    periodo: {
      ordem: periodo.ordem,
      inicioInformado: periodo.inicio,
      inicioEfetivo: inicio,
      fim: periodo.fim,
      linhas,
      excessoTs: estado.excessoTsPeriodo,
      excessoPf: estado.excessoPfPeriodo,
      aplicacaoExcessos: escopo === 'vinculo' ? 'anual' : 'total_periodo',
      totais,
    },
    acumuladoTs: estado.acumuladoTs,
    acumuladoPf: estado.acumuladoPf,
  };
}

/**
 * Percorre os períodos em ordem cronológica levando o acumulado de T/S e P/F adiante.
 * Pode lançar RangeError; quem chama converte em limite_numerico.
 */
export function calcularPeriodos(
  dados: DadosCalculo,
  ordenados: PeriodoOrdenado[],
  avisos: AvisoCalculo[],
): ResultadoCalculo {
  const saida: PeriodoCalculado[] = [];
  const totaisGerais = totaisVazios();
  let anteriores: AcumuladosAnteriores = { ts: 0, pf: 0 };
  for (const periodo of ordenados) {
    const calculado = calcularPeriodo(periodo, dados, anteriores, avisos);
    if ('sucesso' in calculado) return calculado;
    anteriores = { ts: calculado.acumuladoTs, pf: calculado.acumuladoPf };
    saida.push(calculado.periodo);
    somarTotais(totaisGerais, calculado.periodo.totais);
  }
  return { sucesso: true, regras: dados.regras, avisos, periodos: saida, totais: totaisGerais };
}
