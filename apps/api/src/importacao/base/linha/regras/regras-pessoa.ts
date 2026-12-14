// Regras de domínio da pessoa, etapa (a): N1 a N5 (spec 003; catálogo regras-dominio-cadastro.ts).
import { UFS_BRASIL } from '@sisdoc/contratos';
import { ocorrencia, porCampo, texto, type RegraLinha } from './apoio-regras';

const PESOS_PIS = [3, 2, 9, 8, 7, 6, 5, 4, 3, 2];

export function pisValido(valor: string): boolean {
  if (!/^[0-9]{11}$/.test(valor)) return false;
  const soma = PESOS_PIS.reduce((total, peso, posicao) => total + peso * Number(valor[posicao]), 0);
  const resto = 11 - (soma % 11);
  return (resto >= 10 ? 0 : resto) === Number(valor[10]);
}

const n1: RegraLinha = (valores, contexto) => {
  const nascimento = texto(valores, 'data_nascimento');
  return nascimento !== null && nascimento > contexto.dataCorte
    ? [ocorrencia('N1', 'data_nascimento', 'rejeitada', valores)]
    : [];
};

export const REGRAS_PESSOA: readonly RegraLinha[] = [
  n1,
  porCampo('N2', 'rejeitada', ['uf_nascimento', 'rg_uf', 'ctps_uf', 'endereco_uf'], (uf) => UFS_BRASIL.includes(uf)),
  porCampo('N3', 'aviso', ['endereco_cep'], (cep) => /^[0-9]{8}$/.test(cep)),
  porCampo('N4', 'aviso', ['pis_pasep'], pisValido),
  porCampo('N5', 'rejeitada', ['sexo'], (sexo) => sexo === 'F' || sexo === 'M'),
];
