// K1, K2 e K3: CPF (spec 003, FR-024, FR-025). Máscara `999.999.999-99` é retirada (K1); CPF com menos de 11
// dígitos é completado com zeros à esquerda só se o dígito verificador conferir depois (K2); o resto (DV errado,
// 11 dígitos iguais, texto) rejeita (K3). O valor nunca é deduzido.
import { normalizacao, rejeicao, semMudanca, type PassoCampo } from '../ocorrencia-linha';

const MASCARA = /^[0-9]{3}\.[0-9]{3}\.[0-9]{3}-[0-9]{2}$/;
const CURTO = /^[0-9]{1,10}$/;
const COMPLETO = /^[0-9]{11}$/;

function digitoVerificador(digitos: readonly number[]): number {
  const soma = digitos.reduce((total, digito, posicao) => total + digito * (digitos.length + 1 - posicao), 0);
  const resto = (soma * 10) % 11;
  return resto === 10 ? 0 : resto;
}

export function cpfValido(texto: string): boolean {
  if (!COMPLETO.test(texto) || /^(.)\1{10}$/.test(texto)) return false;
  const digitos = texto.split('').map(Number);
  return (
    digitoVerificador(digitos.slice(0, 9)) === digitos[9] && digitoVerificador(digitos.slice(0, 10)) === digitos[10]
  );
}

export function lerCpf(campo: string, texto: string): PassoCampo {
  if (COMPLETO.test(texto)) return cpfValido(texto) ? semMudanca(texto) : { recusa: rejeicao('K3', campo, texto) };
  const regra = MASCARA.test(texto) ? 'K1' : CURTO.test(texto) ? 'K2' : null;
  const normalizado = regra === 'K1' ? texto.replace(/[.-]/g, '') : texto.padStart(11, '0');
  if (regra === null || !cpfValido(normalizado)) return { recusa: rejeicao('K3', campo, texto) };
  return { texto: normalizado, ocorrencia: normalizacao(regra, campo, texto, normalizado) };
}
