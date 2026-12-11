import { ErroPlanilha } from './erro-planilha';
import { acrescentarLinha, LIMITE_ARQUIVO_BYTES, type Planilha } from './planilha-lida';
import { decodificarXml, textoRico } from './xml-planilha';
import { ehZip, extrairTexto, lerZip, type EntradaZip } from './zip-leitura';

type Folha = { nome: string; relacao: string | undefined };

function indiceColuna(referencia: string): number {
  let indice = 0;
  for (const letra of referencia) indice = indice * 26 + (letra.charCodeAt(0) - 64);
  return indice - 1;
}

function lerTextosCompartilhados(
  conteudo: Buffer,
  entradas: Map<string, EntradaZip>,
  consumido: { bytes: number },
): string[] {
  const textos = extrairTexto(conteudo, entradas, 'xl/sharedStrings.xml', consumido);
  if (!textos) return [];
  return [...textos.matchAll(/<si\b[^>]*?(?:\/>|>([\s\S]*?)<\/si>)/g)].map((item) => textoRico(item[1] ?? ''));
}

/** Folhas do livro, na ordem; a folha sem atributo name fica com nome vazio. */
function listarFolhas(livro: string | null): Folha[] {
  if (!livro) return [];
  return [...livro.matchAll(/<sheet\b[^>]*>/g)].map((item) => ({
    nome: decodificarXml(/\bname="([^"]+)"/.exec(item[0])?.[1] ?? ''),
    relacao: /\br:id="([^"]+)"/.exec(item[0])?.[1],
  }));
}

/** Caminho da planilha apontado pela relação; relação sem Target não encerra a busca. */
function alvoDaRelacao(relacoes: string, idRelacao: string): string | undefined {
  for (const relacao of relacoes.matchAll(/<Relationship\b[^>]*>/g)) {
    if (!relacao[0].includes(`Id="${idRelacao}"`)) continue;
    const alvo = /Target="([^"]+)"/.exec(relacao[0])?.[1];
    if (!alvo) continue;
    return alvo.startsWith('/') ? alvo.slice(1) : `xl/${alvo.replace(/^\.\//, '')}`;
  }
  return undefined;
}

function caminhoDaPlanilha(
  conteudo: Buffer,
  entradas: Map<string, EntradaZip>,
  consumido: { bytes: number },
  aba?: string,
): string {
  const livro = extrairTexto(conteudo, entradas, 'xl/workbook.xml', consumido);
  const relacoes = extrairTexto(conteudo, entradas, 'xl/_rels/workbook.xml.rels', consumido);
  const folhas = listarFolhas(livro);
  const selecionada = aba ? folhas.find((item) => item.nome === aba) : folhas[0];
  if (aba && !selecionada) throw new ErroPlanilha('A aba selecionada não existe neste XLSX.');
  const idRelacao = selecionada?.relacao;
  const alvo = idRelacao && relacoes ? alvoDaRelacao(relacoes, idRelacao) : undefined;
  if (alvo !== undefined) return alvo;
  if (aba) throw new ErroPlanilha('Não foi possível resolver a aba selecionada neste XLSX.');
  return 'xl/worksheets/sheet1.xml';
}

function textoDaCelula(atributos: string, corpo: string, compartilhadas: readonly string[]): string {
  const tipo = /\bt="([^"]+)"/.exec(atributos)?.[1];
  const valor = /<v>([\s\S]*?)<\/v>/.exec(corpo)?.[1];
  if (tipo === 's') return compartilhadas[Number(valor)] ?? '';
  if (tipo === 'inlineStr') return textoRico(corpo);
  if (valor !== undefined) return decodificarXml(valor);
  return '';
}

function lerLinhaXlsx(corpoLinha: string, compartilhadas: readonly string[]): string[] {
  const linha: string[] = [];
  let proxima = 0;
  for (const celula of corpoLinha.matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
    const atributos = celula[1];
    const referencia = /\br="([A-Z]+)\d*"/.exec(atributos)?.[1];
    const coluna = referencia ? indiceColuna(referencia) : proxima;
    proxima = coluna + 1;
    if (coluna > 16383) throw new ErroPlanilha('O arquivo XLSX possui colunas além do limite.');
    const texto = textoDaCelula(atributos, celula[2] ?? '', compartilhadas);
    while (linha.length < coluna) linha.push('');
    linha[coluna] = texto;
  }
  return linha;
}

export function listarAbasXlsx(conteudo: Buffer): string[] {
  if (!ehZip(conteudo)) throw new ErroPlanilha('Seleção de abas exige um arquivo XLSX.');
  if (conteudo.length > LIMITE_ARQUIVO_BYTES) throw new ErroPlanilha('O arquivo excede 64 MB.');
  const entradas = lerZip(conteudo);
  const livro = extrairTexto(conteudo, entradas, 'xl/workbook.xml', { bytes: 0 });
  if (!livro) throw new ErroPlanilha('O XLSX não contém livro legível.');
  const abas = [...livro.matchAll(/<sheet\b[^>]*\bname="([^"]+)"[^>]*>/g)].map((item) => decodificarXml(item[1]));
  if (!abas.length || new Set(abas).size !== abas.length) throw new ErroPlanilha('Abas inexistentes ou ambíguas.');
  return abas;
}

export function lerXlsx(conteudo: Buffer, aba?: string): Planilha {
  const entradas = lerZip(conteudo);
  const consumido = { bytes: 0 };
  const compartilhadas = lerTextosCompartilhados(conteudo, entradas, consumido);
  const xml = extrairTexto(conteudo, entradas, caminhoDaPlanilha(conteudo, entradas, consumido, aba), consumido);
  if (!xml) throw new ErroPlanilha('O arquivo XLSX não contém planilha legível.');
  const planilha: Planilha = { linhas: [], numeros: [] };
  let numero = 0;
  for (const linhaXml of xml.matchAll(/<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g)) {
    // Número da linha: atributo r (linhas totalmente vazias nem aparecem no XML); sem ele, a seguinte.
    const referenciaLinha = /\br="(\d+)"/.exec(linhaXml[1])?.[1];
    numero = referenciaLinha ? Number(referenciaLinha) : numero + 1;
    if (numero > 1_048_576) throw new ErroPlanilha('O arquivo XLSX possui linhas além do limite.');
    acrescentarLinha(planilha, lerLinhaXlsx(linhaXml[2] ?? '', compartilhadas), numero);
  }
  return planilha;
}

/** Lê todas as abas de um XLSX, pelo nome da aba (cada aba com seu próprio limite descompactado). */
export function lerTodasAbasXlsx(conteudo: Buffer): Map<string, Planilha> {
  const abas = new Map<string, Planilha>();
  for (const aba of listarAbasXlsx(conteudo)) abas.set(aba, lerXlsx(conteudo, aba));
  return abas;
}
