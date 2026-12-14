// Regras de domínio do vínculo, etapa (a): N6 a N14 (spec 003; catálogo regras-dominio-cadastro.ts). Entre os
// obrigatórios condicionais do vínculo, só a N7 e a N10 rejeitam (medicao-regras-cr.md, decisão 2).
import { LETRAS_PADRAO } from '@sisdoc/contratos';
import { antes, numero, ocorrencia, porCampo, texto, type RegraLinha } from './apoio-regras';

const DEMISSAO = 'data_demissao';

const demissao: RegraLinha = (valores, contexto) => {
  const data = texto(valores, DEMISSAO);
  const demitido = valores.demitido;
  const regras: [string, 'rejeitada' | 'aviso', boolean][] = [
    ['N6', 'rejeitada', antes(data, texto(valores, 'data_admissao'))],
    ['N7', 'rejeitada', demitido === true && data === null],
    ['N8', 'aviso', demitido === false && data !== null],
    ['N9', 'aviso', data !== null && data > contexto.dataCorte],
  ];
  return regras.filter(([, , dispara]) => dispara).map(([regra, tipo]) => ocorrencia(regra, DEMISSAO, tipo, valores));
};

const n10: RegraLinha = (valores) =>
  valores.comissionado === true && valores.cod_cargo_comissionado === null
    ? [ocorrencia('N10', 'cod_cargo_comissionado', 'rejeitada', valores)]
    : [];

const salario: RegraLinha = (valores) => {
  const valor = numero(valores, 'valor_salario');
  if (valor === null || valor > 0) return [];
  return [ocorrencia(valor < 0 ? 'N13' : 'N14', 'valor_salario', valor < 0 ? 'rejeitada' : 'aviso', valores)];
};

export const REGRA_LETRA_PADRAO = porCampo('N11', 'rejeitada', ['letra_padrao'], (letra) =>
  LETRAS_PADRAO.includes(letra),
);

export const REGRAS_VINCULO: readonly RegraLinha[] = [
  demissao,
  n10,
  REGRA_LETRA_PADRAO,
  porCampo('N12', 'rejeitada', ['horas_semanais'], (horas) => ['20', '30', '40'].includes(horas)),
  salario,
];
