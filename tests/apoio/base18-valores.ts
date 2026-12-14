// Valores fictícios da base de 18 tabelas (spec 003, T030): PRNG com semente fixa e valores no formato
// canônico do contrato (datas aaaa-mm-dd, decimais com ponto, SIM/NÃO, inteiros). Nada vem de dado real.
import type { CampoPlanilha } from '@sisdoc/contratos';
import { cpfSintetico } from './dados-sinteticos';

export type Sorteio = () => number;

/** mulberry32: PRNG pequeno e determinístico; a mesma semente dá sempre a mesma sequência em [0, 1). */
export function mulberry32(semente: number): Sorteio {
  let estado = semente >>> 0;
  return () => {
    estado = (estado + 0x6d2b79f5) >>> 0;
    let mistura = Math.imul(estado ^ (estado >>> 15), estado | 1);
    mistura ^= mistura + Math.imul(mistura ^ (mistura >>> 7), mistura | 61);
    return ((mistura ^ (mistura >>> 14)) >>> 0) / 4294967296;
  };
}

export function inteiroEntre(sorteio: Sorteio, minimo: number, maximo: number): number {
  return minimo + Math.floor(sorteio() * (maximo - minimo + 1));
}

const LETRAS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const PALAVRAS = ['ALFA', 'BETA', 'GAMA', 'DELTA', 'SETOR', 'NUCLEO', 'GERENCIA', 'DIVISAO', 'TECNICO', 'APOIO'];
const UFS = ['SP', 'RJ', 'MG', 'PR', 'BA', 'RS'];

function letras(sorteio: Sorteio, tamanho: number): string {
  let texto = '';
  for (let posicao = 0; posicao < tamanho; posicao += 1) texto += LETRAS[inteiroEntre(sorteio, 0, LETRAS.length - 1)];
  return texto;
}

export function dataSorteada(sorteio: Sorteio, anoMinimo = 1990, anoMaximo = 2024): string {
  const ano = inteiroEntre(sorteio, anoMinimo, anoMaximo);
  const mes = String(inteiroEntre(sorteio, 1, 12)).padStart(2, '0');
  const dia = String(inteiroEntre(sorteio, 1, 28)).padStart(2, '0');
  return `${ano}-${mes}-${dia}`;
}

function textoSorteado(sorteio: Sorteio, campo: CampoPlanilha): string {
  const tamanho = campo.tamanho ?? 60;
  if (campo.nome === 'sexo') return sorteio() < 0.5 ? 'M' : 'F';
  if (tamanho === 2) return UFS[inteiroEntre(sorteio, 0, UFS.length - 1)];
  if (tamanho <= 5) return letras(sorteio, Math.min(tamanho, 2));
  const palavra = PALAVRAS[inteiroEntre(sorteio, 0, PALAVRAS.length - 1)];
  return `${palavra} ${letras(sorteio, 3)}`.slice(0, tamanho).trimEnd();
}

/** Valor genérico pelo tipo do campo, para os campos que não são chave entre planilhas. */
export function valorPorTipo(sorteio: Sorteio, campo: CampoPlanilha): string {
  switch (campo.tipo) {
    case 'inteiro':
      return String(inteiroEntre(sorteio, 1, 999));
    case 'decimal':
      return (inteiroEntre(sorteio, 100, 999999) / 100).toFixed(2);
    case 'data':
      return dataSorteada(sorteio);
    case 'sim_nao':
      return sorteio() < 0.5 ? 'SIM' : 'NÃO';
    case 'texto_longo':
      return `${PALAVRAS[inteiroEntre(sorteio, 0, PALAVRAS.length - 1)]} ${letras(sorteio, 12)} ÁÉÇÃ`;
    default:
      return textoSorteado(sorteio, campo);
  }
}

/** Chaves de um servidor fictício, coerentes entre as planilhas (CPF de `cpfSintetico`). */
export type ServidorSintetico = {
  indice: number;
  codPessoa: string;
  cpf: string;
  numfunc: string;
  numvinc: string;
  matricula: string;
  idFuncionario: string;
};

/** A matrícula do SIARH tem 7 dígitos (K7); a matrícula NÚMERO-N do SisDoc é numfunc-numvinc. */
export function servidorSintetico(indice: number): ServidorSintetico {
  return {
    indice,
    codPessoa: String(500000 + indice),
    cpf: cpfSintetico(indice),
    numfunc: String(10000 + indice),
    numvinc: '1',
    matricula: String(1000000 + indice),
    idFuncionario: String(900000 + indice),
  };
}

/** Catálogos compartilhados: eventos da folha e fatores da avaliação. */
export const TOTAL_EVENTOS = 40;
export const TOTAL_FATORES = 5;

export const codigoEvento = (posicao: number): string => String(1000 + (posicao % TOTAL_EVENTOS));
export const codigoFator = (posicao: number): string => String(1 + (posicao % TOTAL_FATORES));
