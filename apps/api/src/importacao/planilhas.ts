// Ponto de entrada da leitura e escrita de planilhas (CSV e XLSX). Os formatos de arquivo ficam em
// ../arquivos, fora do domínio; aqui ficam a escolha do formato e a API pública usada pela importação,
// pelos testes e pelos scripts (dist/importacao/planilhas.js).
import { lerCsv } from '../arquivos/csv';
import { ErroPlanilha } from '../arquivos/erro-planilha';
import { LIMITE_ARQUIVO_BYTES, type Planilha } from '../arquivos/planilha-lida';
import { lerXlsx } from '../arquivos/xlsx-leitura';
import { ehZip } from '../arquivos/zip-leitura';

export { escreverCsv, lerCsv } from '../arquivos/csv';
export { ErroPlanilha } from '../arquivos/erro-planilha';
export { LIMITE_ARQUIVO_BYTES } from '../arquivos/planilha-lida';
export type { Planilha } from '../arquivos/planilha-lida';
export { escreverXlsx } from '../arquivos/xlsx-escrita';
export { lerTodasAbasXlsx, lerXlsx, listarAbasXlsx } from '../arquivos/xlsx-leitura';
export { ehZip, lerArquivosZip, zipEhXlsx } from '../arquivos/zip-leitura';

export function lerPlanilha(conteudo: Buffer, aba?: string): Planilha {
  if (conteudo.length === 0) throw new ErroPlanilha('O arquivo está vazio.');
  if (conteudo.length > LIMITE_ARQUIVO_BYTES) throw new ErroPlanilha('O arquivo excede o limite de 64 MB.');
  if (ehZip(conteudo)) return lerXlsx(conteudo, aba);
  if (aba) throw new ErroPlanilha('Seleção de aba só se aplica a XLSX.');
  const inicio = conteudo
    .toString('utf8')
    .replace(/^\uFEFF/, '')
    .trimStart();
  if (inicio.startsWith('<')) throw new ErroPlanilha('Arquivos XML não são aceitos; envie CSV ou XLSX.');
  return lerCsv(conteudo);
}
