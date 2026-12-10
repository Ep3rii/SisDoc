import { calcular, type PeriodoCalculado, type TotaisCalculo } from './motor';
import { REGRAS_PLANILHA, type RegrasVersao } from './regras';
import { mensagensUnicas, referenciaRegra } from './resumo-calculo';
import { textoPeriodos, textoTempo } from './texto';
import { converterDias } from './calendario';
import {
  resultadoCalculoDtcSchema,
  type ConteudoDtc,
  type LinhaTotalDtc,
  type ResultadoCalculoDtc,
  type TipoDtc,
} from '@sisdoc/contratos';

const ROTULOS_TOTAIS: ReadonlyArray<[LinhaTotalDtc['codigo'], string, boolean]> = [
  ['total_contribuicao', 'Tempo Total de Contribuição', false],
  ['efetivo_exercicio', 'Tempo de Efetivo Exercício na PMSL', false],
  ['incorporacao_pb', 'Tempo de Incorporação de PB', true],
  ['incorporacao_pv', 'Tempo de Incorporação de PV', true],
  ['incorporacao_pb_pv', 'Tempo de Incorporação de PB/PV', true],
  ['licenca_premio', 'Tempo de Incorporação de Licença-prêmio', true],
];

function linhasTotaisDtc(tipo: TipoDtc, totais: TotaisCalculo, regras: RegrasVersao): LinhaTotalDtc[] {
  const dias: Record<LinhaTotalDtc['codigo'], number> = {
    total_contribuicao: totais.totalContribuicao,
    efetivo_exercicio: totais.efetivoExercicio,
    incorporacao_pb: totais.pb,
    incorporacao_pv: totais.pv,
    incorporacao_pb_pv: totais.pb + totais.pv,
    licenca_premio: totais.licencaPremio,
  };
  return ROTULOS_TOTAIS.map(([codigo, rotulo, incorporacao]) => {
    const convertido = converterDias(dias[codigo], regras);
    return {
      codigo,
      rotulo,
      dias: dias[codigo],
      anos: convertido.anos,
      meses: convertido.meses,
      diasRestantes: convertido.dias,
      texto: textoTempo(dias[codigo], regras),
      // Incorporações não têm regra aprovada para DTC; no Comissionado e no INSS todo o bloco é inferido.
      provisoria: incorporacao || tipo !== 'DTC_IPAM',
    };
  });
}

function periodosDtc(periodos: PeriodoCalculado[]): ResultadoCalculoDtc['periodos'] {
  return periodos.map((periodo) => ({
    ordem: periodo.ordem,
    inicioInformado: periodo.inicioInformado,
    inicioEfetivo: periodo.inicioEfetivo,
    fim: periodo.fim,
    linhas: periodo.linhas,
    excessoTs: periodo.excessoTs,
    excessoPf: periodo.excessoPf,
    totais: periodo.totais,
  }));
}

/** Adapta o motor puro às linhas e avisos da DTC, sem consultar banco ou decidir autorização. */
export function calcularDtc(
  tipo: TipoDtc,
  conteudo: ConteudoDtc,
  admissao: string,
  dataReferencia: string,
): { resultado: ResultadoCalculoDtc } | { erro: string } {
  const admissaoConsiderada = conteudo.ajustesCadastro?.admissao ?? admissao;
  const calculo = calcular({
    tipo,
    posse: admissaoConsiderada,
    dataReferencia,
    periodos: conteudo.periodos.map((periodo) => ({ inicio: periodo.inicio, fim: periodo.fim, anos: periodo.anos })),
    regras: REGRAS_PLANILHA,
  });
  if (!calculo.sucesso) {
    return {
      erro: mensagensUnicas(
        calculo.erros.map((erro) => (erro.periodo ? `${erro.periodo}º período: ${erro.mensagem}` : erro.mensagem)),
      ),
    };
  }
  const { totais } = calculo;
  return {
    resultado: resultadoCalculoDtcSchema.parse({
      tipo,
      admissaoConsiderada,
      regra: referenciaRegra(calculo.regras),
      periodos: periodosDtc(calculo.periodos),
      totais,
      textoPeriodos: textoPeriodos(calculo.periodos),
      textoTotal: textoTempo(totais.totalContribuicao, calculo.regras),
      linhasTotais: linhasTotaisDtc(tipo, totais, calculo.regras),
      avisos: calculo.avisos,
    }),
  };
}
