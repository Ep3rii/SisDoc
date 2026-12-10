import type { AnoCalculo } from '@sisdoc/contratos';
import { diasEntre } from '../calendario';
import { falhaCalculo, somaSegura } from './somas';
import type { AvisoCalculo, DadosCalculo, FalhaCalculo, PeriodoOrdenado } from './tipos-calculo';

type EscopoCalculo = 'vinculo' | 'periodo';

/** Dados para conferir o acumulado anterior informado contra a posse e o período anterior. */
export type ContextoAcumulado = {
  periodo: PeriodoOrdenado;
  inicio: string;
  escopo: EscopoCalculo;
  posse: string;
  anteriorTs: number;
  anteriorPf: number;
};

/** Avisos que acompanham todo cálculo; regra_provisoria vem sempre primeiro. */
export function avisosIniciais(dados: DadosCalculo): AvisoCalculo[] {
  const avisos: AvisoCalculo[] = [
    {
      codigo: 'regra_provisoria',
      mensagem: 'Regra provisória de referência; a emissão depende de aprovação.',
    },
  ];
  if (dados.tipo === 'DTC_COMISSIONADO' || dados.tipo === 'DTC_INSS') {
    avisos.push({
      codigo: 'perfil_inferido',
      mensagem: 'O perfil de cálculo deste documento é inferido e depende de aprovação.',
    });
  }
  return avisos;
}

/** Ordena por início, guardando a ordem informada para a saída e os erros. */
export function ordenarPeriodos(periodos: DadosCalculo['periodos']): PeriodoOrdenado[] {
  return periodos
    .map((periodo, indice) => ({ ...periodo, ordem: indice + 1 }))
    .sort((a, b) => (a.inicio < b.inicio ? -1 : a.inicio > b.inicio ? 1 : 0));
}

/** Confere datas e sobreposição de todos os períodos antes de qualquer conta. */
export function validarIntervalos(
  ordenados: PeriodoOrdenado[],
  dataReferencia: string,
  avisos: AvisoCalculo[],
): FalhaCalculo | null {
  for (let indice = 0; indice < ordenados.length; indice += 1) {
    const periodo = ordenados[indice];
    if (periodo.fim < periodo.inicio || periodo.fim > dataReferencia) {
      return falhaCalculo(
        avisos,
        'datas_invalidas',
        'Verifique o início, o fim e a data de referência.',
        periodo.ordem,
      );
    }
    if (indice > 0 && periodo.inicio <= ordenados[indice - 1].fim) {
      return falhaCalculo(avisos, 'periodos_sobrepostos', 'Os períodos não podem se sobrepor.', periodo.ordem);
    }
  }
  return null;
}

/** Os testes vêm em curto-circuito: a soma e a contagem de dias só rodam se os anteriores falharem. */
function acumuladoInconsistente(contexto: ContextoAcumulado): boolean {
  const { periodo, inicio, posse, anteriorTs, anteriorPf } = contexto;
  const acumuladoTs = periodo.acumuladoAnterior?.ts ?? 0;
  const acumuladoPf = periodo.acumuladoAnterior?.pf ?? 0;
  return (
    (inicio === posse && (acumuladoTs !== 0 || acumuladoPf !== 0)) ||
    acumuladoTs < anteriorTs ||
    acumuladoPf < anteriorPf ||
    somaSegura(acumuladoTs, acumuladoPf) > diasEntre(posse, inicio)
  );
}

/** Confere se o acumulado anterior é exigido, admitido e coerente com o escopo da regra. */
export function validarAcumuladoAnterior(contexto: ContextoAcumulado, avisos: AvisoCalculo[]): FalhaCalculo | null {
  const { periodo, inicio, escopo, posse } = contexto;
  if (escopo === 'vinculo' && inicio > posse && !periodo.acumuladoAnterior) {
    return falhaCalculo(
      avisos,
      'acumulado_anterior_necessario',
      'Informe o acumulado anterior ao período e sua origem.',
      periodo.ordem,
    );
  }
  if (escopo === 'periodo' && periodo.acumuladoAnterior) {
    return falhaCalculo(
      avisos,
      'acumulado_incompativel',
      'O perfil por período não usa acumulado anterior.',
      periodo.ordem,
    );
  }
  if (escopo === 'vinculo' && acumuladoInconsistente(contexto)) {
    return falhaCalculo(
      avisos,
      'acumulado_inconsistente',
      'O acumulado anterior é incompatível com o vínculo ou período anterior.',
      periodo.ordem,
    );
  }
  return null;
}

/** Indexa os anos informados e exige exatamente um registro por ano do período efetivo. */
export function indexarAnos(
  periodo: PeriodoOrdenado,
  inicioEfetivo: string,
  avisos: AvisoCalculo[],
): Map<number, AnoCalculo> | FalhaCalculo {
  const inicioAno = Number(inicioEfetivo.slice(0, 4));
  const fimAno = Number(periodo.fim.slice(0, 4));
  const porAno = new Map<number, AnoCalculo>();
  for (const item of periodo.anos) {
    if (item.ano < inicioAno || item.ano > fimAno || porAno.has(item.ano)) {
      return falhaCalculo(
        avisos,
        'anos_inconsistentes',
        'Cada ano do período deve constar uma única vez.',
        periodo.ordem,
        item.ano,
      );
    }
    porAno.set(item.ano, item);
  }
  if (porAno.size !== fimAno - inicioAno + 1) {
    return falhaCalculo(
      avisos,
      'anos_incompletos',
      'Informe explicitamente os valores de todos os anos do período.',
      periodo.ordem,
    );
  }
  return porAno;
}
