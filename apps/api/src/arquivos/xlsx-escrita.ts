import { codificarXml } from './xml-planilha';
import { montarZipSemCompactacao } from './zip-escrita';

const CABECALHO_XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const TIPOS_DE_CONTEUDO = `${CABECALHO_XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>`;
const RELACOES_DO_PACOTE = `${CABECALHO_XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`;
const RELACOES_DO_LIVRO = `${CABECALHO_XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`;

function referenciaColuna(indice: number): string {
  let texto = '';
  let valor = indice + 1;
  while (valor > 0) {
    const resto = (valor - 1) % 26;
    texto = String.fromCharCode(65 + resto) + texto;
    valor = Math.floor((valor - 1) / 26);
  }
  return texto;
}

function linhaXml(linha: readonly string[], indiceLinha: number): string {
  const celulas = linha
    .map(
      (valor, indice) =>
        `<c r="${referenciaColuna(indice)}${indiceLinha + 1}" t="inlineStr"><is><t xml:space="preserve">${codificarXml(valor)}</t></is></c>`,
    )
    .join('');
  return `<row r="${indiceLinha + 1}">${celulas}</row>`;
}

function partesDoLivro(linhasXml: string, nomeAba: string): Array<[string, string]> {
  return [
    ['[Content_Types].xml', TIPOS_DE_CONTEUDO],
    ['_rels/.rels', RELACOES_DO_PACOTE],
    [
      'xl/workbook.xml',
      `${CABECALHO_XML}<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${codificarXml(nomeAba)}" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    ],
    ['xl/_rels/workbook.xml.rels', RELACOES_DO_LIVRO],
    [
      'xl/worksheets/sheet1.xml',
      `${CABECALHO_XML}<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${linhasXml}</sheetData></worksheet>`,
    ],
  ];
}

export function escreverXlsx(linhas: readonly (readonly string[])[], nomeAba = 'Dados'): Buffer {
  const linhasXml = linhas.map((linha, indiceLinha) => linhaXml(linha, indiceLinha)).join('');
  return montarZipSemCompactacao(partesDoLivro(linhasXml, nomeAba));
}
