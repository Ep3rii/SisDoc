// G8 e G9: números (spec 003, FR-024, FR-025). Decimal com vírgula só nos padrões `123,45` e `1.234,56` é
// normalizado (G8); outro texto não numérico, inclusive vírgula fora do padrão, rejeita (G9). Inteiro com zeros
// à esquerda é o mesmo inteiro; em `vinculo.cod_pessoa` a troca vira ocorrência (K8a).
import { normalizacao, rejeicao, semMudanca, type PassoCampo } from '../ocorrencia-linha';

const DECIMAL = /^-?[0-9]{1,15}(\.[0-9]{1,6})?$/;
const VIRGULA = /^-?[0-9]+,[0-9]{1,2}$/;
const VIRGULA_COM_MILHAR = /^-?[0-9]{1,3}(\.[0-9]{3})+,[0-9]{1,2}$/;
const INTEIRO = /^-?[0-9]+$/;

export function lerDecimal(campo: string, texto: string): PassoCampo {
  if (DECIMAL.test(texto)) return semMudanca(texto);
  if (VIRGULA.test(texto) || VIRGULA_COM_MILHAR.test(texto)) {
    const normalizado = texto.replaceAll('.', '').replace(',', '.');
    if (DECIMAL.test(normalizado))
      return { texto: normalizado, ocorrencia: normalizacao('G8', campo, texto, normalizado) };
  }
  return { recusa: rejeicao('G9', campo, texto) };
}

/** `regraZeros`: código da ocorrência quando os zeros à esquerda são retirados (K8a), ou nulo. */
export function lerInteiro(campo: string, texto: string, regraZeros: string | null): PassoCampo {
  if (!INTEIRO.test(texto)) return { recusa: rejeicao('G9', campo, texto) };
  const semZeros = texto.replace(/^(-?)0+(?=[0-9])/, '$1');
  if (semZeros.replace('-', '').length > 18) return { recusa: rejeicao('G9', campo, texto) };
  if (semZeros === texto || regraZeros === null) return semMudanca(semZeros);
  return { texto: semZeros, ocorrencia: normalizacao(regraZeros, campo, texto, semZeros) };
}
