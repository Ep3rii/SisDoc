// Progressão e promoção, etapa (a): N24 a N28, N30 a N32 (spec 003; catálogo regras-dominio-carreira.ts). Entre
// os obrigatórios condicionais, só a N31 rejeita (medicao-regras-cr.md, decisão 2).
import { LETRAS_PADRAO, RESULTADO_CONCEDIDA } from '@sisdoc/contratos';
import { antes, numero, ocorrencia, porCampo, somarAnos, texto, type RegraLinha } from './apoio-regras';

const concedida = (valores: Parameters<RegraLinha>[0]): boolean => texto(valores, 'resultado') === RESULTADO_CONCEDIDA;

const N24 = porCampo('N24', 'rejeitada', ['padrao_anterior', 'padrao_novo'], (letra) => LETRAS_PADRAO.includes(letra));

/** N25 e N26 só olham padrões válidos: com a N24 disparada, a linha já está rejeitada. */
const avancoDePadrao: RegraLinha = (valores) => {
  const anterior = LETRAS_PADRAO.indexOf(texto(valores, 'padrao_anterior') ?? '');
  const novo = LETRAS_PADRAO.indexOf(texto(valores, 'padrao_novo') ?? '');
  if (anterior < 0 || novo < 0) return [];
  if (novo - anterior > 1) return [ocorrencia('N25', 'padrao_novo', 'rejeitada', valores)];
  return concedida(valores) && novo <= anterior ? [ocorrencia('N26', 'padrao_novo', 'aviso', valores)] : [];
};

function mediaDaConcedida(regra: string, campo: string): RegraLinha {
  return (valores) => {
    const media = numero(valores, campo);
    return concedida(valores) && media !== null && media < 70 ? [ocorrencia(regra, campo, 'rejeitada', valores)] : [];
  };
}

const n30: RegraLinha = (valores) => {
  const inicio = texto(valores, 'inicio_intersticio');
  const processamento = texto(valores, 'data_processamento');
  return inicio !== null && antes(processamento, somarAnos(inicio, 3))
    ? [ocorrencia('N30', 'data_processamento', 'rejeitada', valores)]
    : [];
};

const efeitoFinanceiro: RegraLinha = (valores) => {
  const efeito = texto(valores, 'data_efeito_financeiro');
  if (concedida(valores) && efeito === null) return [ocorrencia('N31', 'data_efeito_financeiro', 'rejeitada', valores)];
  return antes(efeito, texto(valores, 'data_processamento'))
    ? [ocorrencia('N32', 'data_efeito_financeiro', 'aviso', valores)]
    : [];
};

export const REGRAS_PROGRESSAO: readonly RegraLinha[] = [
  N24,
  avancoDePadrao,
  mediaDaConcedida('N27', 'media_avaliacoes'),
  n30,
  efeitoFinanceiro,
];

export const REGRAS_PROMOCAO: readonly RegraLinha[] = [
  mediaDaConcedida('N28', 'media_3_ultimas'),
  n30,
  efeitoFinanceiro,
];
