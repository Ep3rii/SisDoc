// Leitura do texto dos PDFs emitidos (pdfjs) e conferência de que nada sai da folha A4: rodapé "Página N de M",
// margens laterais de 24,5 pt e nenhum texto abaixo ou acima da folha.
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { expect } from 'vitest';

export type ItemTexto = { texto: string; x: number; y: number; largura: number; altura: number };
export type PaginaPdf = { largura: number; altura: number; itens: ItemTexto[]; texto: string };

export async function lerPaginas(pdf: Buffer): Promise<PaginaPdf[]> {
  const tarefa = getDocument({ data: new Uint8Array(pdf), useSystemFonts: true, verbosity: 0 });
  try {
    const documento = await tarefa.promise;
    const paginas: PaginaPdf[] = [];
    for (let numero = 1; numero <= documento.numPages; numero += 1) {
      const pagina = await documento.getPage(numero);
      const viewport = pagina.getViewport({ scale: 1 });
      const conteudo = await pagina.getTextContent();
      const itens = conteudo.items.flatMap((item) =>
        'str' in item
          ? [
              {
                texto: item.str,
                x: item.transform[4],
                y: item.transform[5],
                largura: item.width,
                altura: item.height,
              },
            ]
          : [],
      );
      paginas.push({
        largura: viewport.width,
        altura: viewport.height,
        itens,
        texto: itens
          .map((item) => item.texto)
          .join(' ')
          .replace(/\s+/g, ' '),
      });
    }
    return paginas;
  } finally {
    await tarefa.destroy();
  }
}

// Confere A4, rodapé "Página N de M" e que nenhum texto ultrapassa as margens (sem corte lateral ou vertical).
export function conferirSemCorte(paginas: PaginaPdf[]): string {
  expect(paginas.length).toBeGreaterThan(0);
  for (const [indice, pagina] of paginas.entries()) {
    expect(Math.abs(pagina.largura - 595.28)).toBeLessThan(1);
    expect(Math.abs(pagina.altura - 841.89)).toBeLessThan(1);
    expect(pagina.texto).toMatch(new RegExp(`Página\\s+${indice + 1}\\s+de\\s+${paginas.length}`));
    for (const item of pagina.itens.filter((elemento) => elemento.texto.trim())) {
      expect(item.x).toBeGreaterThanOrEqual(24.5);
      expect(item.x + item.largura).toBeLessThanOrEqual(pagina.largura - 24.5);
      expect(item.y).toBeGreaterThanOrEqual(0);
      expect(item.y + item.altura).toBeLessThanOrEqual(pagina.altura + 0.5);
    }
  }
  return paginas
    .map((pagina) => pagina.texto)
    .join(' ')
    .replace(/\s+/g, '');
}

export function contem(textoCompacto: string, esperado: string): void {
  // Rótulos podem sair em caixa alta por CSS; a comparação ignora caixa e espaços.
  expect(textoCompacto.toLocaleUpperCase('pt-BR'), esperado).toContain(
    esperado.replace(/\s+/g, '').toLocaleUpperCase('pt-BR'),
  );
}
