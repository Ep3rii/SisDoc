import { ErroPlanilha } from './erro-planilha';

export const LIMITE_ARQUIVO_BYTES = 64 * 1024 * 1024;
const LIMITE_LINHAS = 500_000;

/**
 * Linhas não vazias da planilha, na ordem. `numeros[i]` é o número real da linha `linhas[i]` na
 * planilha (1 = primeira linha do arquivo, como o Excel mostra): as linhas em branco ficam fora da
 * leitura, mas continuam contando, para a posição das ocorrências apontar a linha certa.
 */
export type Planilha = { linhas: string[][]; numeros: number[] };

/** Linha sem conteúdo: todas as células vazias ou só com espaços (vale para CSV e XLSX). */
const linhaEmBranco = (linha: readonly string[]): boolean => linha.every((valor) => valor.trim() === '');

/**
 * Guarda a linha lida (se não estiver em branco) com o seu número e só depois confere o limite de
 * linhas, que por isso conta o cabeçalho e as linhas já guardadas.
 */
export function acrescentarLinha(planilha: Planilha, linha: string[], numero: number): void {
  if (!linhaEmBranco(linha)) {
    planilha.linhas.push(linha);
    planilha.numeros.push(numero);
  }
  if (planilha.linhas.length > LIMITE_LINHAS) throw new ErroPlanilha('O arquivo excede o limite de 500 mil linhas.');
}
