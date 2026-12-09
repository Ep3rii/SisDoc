import { campos, type ValoresAno } from '../contexto-editor-dof';

/** Linhas e colunas de um trecho de planilha; a quebra de linha final que a planilha acrescenta não vira linha. */
export function lerColagem(texto: string): string[][] {
  const linhas = texto
    .replace(/\r/g, '')
    .split('\n')
    .filter((linha, indice, todas) => linha !== '' || indice < todas.length - 1);
  return linhas.map((linha) => linha.split('\t').map((celula) => celula.trim()));
}

/** Só números inteiros de dias (ou células vazias). */
export function colagemValida(matriz: string[][]): boolean {
  return !(matriz.length === 0 || matriz.flat().some((celula) => celula !== '' && !/^\d{1,5}$/.test(celula)));
}

function colarNaLinha(atual: ValoresAno | undefined, celulas: string[], coluna: number): ValoresAno {
  const linha = { ...atual };
  celulas.forEach((celula, passo) => {
    const destino = campos[coluna + passo]?.[0];
    if (destino) linha[destino] = celula;
  });
  return linha;
}

/** Valores da tabela com o bloco colado a partir da célula; o que passa do último ano ou da última coluna é ignorado. */
export function colarNaTabela(
  anteriores: Record<number, ValoresAno>,
  matriz: string[][],
  anos: number[],
  linhaInicial: number,
  coluna: number,
): Record<number, ValoresAno> {
  const novos = { ...anteriores };
  matriz.forEach((celulas, deslocamento) => {
    const anoDestino = anos[linhaInicial + deslocamento];
    if (anoDestino === undefined) return;
    novos[anoDestino] = colarNaLinha(novos[anoDestino], celulas, coluna);
  });
  return novos;
}
