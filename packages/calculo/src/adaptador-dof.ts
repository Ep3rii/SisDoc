import { resultadoCalculoDofSchema, type ResultadoCalculoDof, type SolicitarCalculoDof } from '@sisdoc/contratos';
import { calcular } from './motor';
import { REGRAS_PLANILHA } from './regras';
import { mensagensUnicas, referenciaRegra } from './resumo-calculo';
import { linhasDeclaracaoDof } from './texto';

/** Prévia da DOF; as propriedades opostas ficam opcionais para a web ler .resultado e .erro sem estreitar. */
export function calcularPreviaDof(
  dados: SolicitarCalculoDof,
  admissao: string,
  dataReferencia: string,
): { resultado: ResultadoCalculoDof; erro?: undefined } | { erro: string; resultado?: undefined } {
  const admissaoConsiderada = dados.ajustesCadastro?.admissao ?? admissao;
  const calculo = calcular({
    tipo: 'DOF',
    posse: admissaoConsiderada,
    dataReferencia,
    periodos: [
      {
        inicio: dados.inicio,
        fim: dados.fim,
        anos: dados.anos,
        ...(dados.acumuladoAnterior ? { acumuladoAnterior: dados.acumuladoAnterior } : {}),
      },
    ],
    regras: REGRAS_PLANILHA,
  });
  if (!calculo.sucesso) return { erro: mensagensUnicas(calculo.erros.map((erro) => erro.mensagem)) };
  const periodo = calculo.periodos[0];
  return {
    resultado: resultadoCalculoDofSchema.parse({
      admissaoConsiderada,
      regra: referenciaRegra(calculo.regras),
      periodo: {
        inicioInformado: periodo.inicioInformado,
        inicioEfetivo: periodo.inicioEfetivo,
        fim: periodo.fim,
        linhas: periodo.linhas,
      },
      totais: calculo.totais,
      declaracao: linhasDeclaracaoDof(calculo.totais, calculo.regras),
      avisos: calculo.avisos,
    }),
  };
}
