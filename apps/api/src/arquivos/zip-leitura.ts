import { inflateRawSync } from 'node:zlib';
import { ErroPlanilha } from './erro-planilha';

/** Assinaturas dos registros do ZIP: cabeçalho local, entrada do diretório central e fim do diretório. */
export const ASSINATURA_CABECALHO_LOCAL = 0x04034b50;
export const ASSINATURA_ENTRADA_CENTRAL = 0x02014b50;
export const ASSINATURA_FIM_DIRETORIO = 0x06054b50;

const LIMITE_DESCOMPACTADO_BYTES = 256 * 1024 * 1024;
const MENSAGEM_CORROMPIDO = 'O arquivo XLSX está corrompido.';

export type EntradaZip = { metodo: number; compactado: number; tamanho: number; deslocamento: number };

/** Indica se os bytes são um ZIP (XLSX também é ZIP). */
export function ehZip(conteudo: Buffer): boolean {
  return conteudo.length >= 4 && conteudo.readUInt32LE(0) === ASSINATURA_CABECALHO_LOCAL;
}

/** Procura o fim do diretório central de trás para frente (o comentário do ZIP tem até 64 KB). */
function localizarFimDoDiretorio(conteudo: Buffer): number {
  const minimo = Math.max(0, conteudo.length - 65557);
  for (let posicao = conteudo.length - 22; posicao >= minimo; posicao -= 1) {
    if (conteudo.readUInt32LE(posicao) === ASSINATURA_FIM_DIRETORIO) return posicao;
  }
  return -1;
}

function lerEntradaCentral(conteudo: Buffer, posicao: number): { nome: string; entrada: EntradaZip; proxima: number } {
  if (posicao + 46 > conteudo.length || conteudo.readUInt32LE(posicao) !== ASSINATURA_ENTRADA_CENTRAL) {
    throw new ErroPlanilha(MENSAGEM_CORROMPIDO);
  }
  const tamanhoNome = conteudo.readUInt16LE(posicao + 28);
  const nome = conteudo.toString('utf8', posicao + 46, posicao + 46 + tamanhoNome);
  const entrada: EntradaZip = {
    metodo: conteudo.readUInt16LE(posicao + 10),
    compactado: conteudo.readUInt32LE(posicao + 20),
    tamanho: conteudo.readUInt32LE(posicao + 24),
    deslocamento: conteudo.readUInt32LE(posicao + 42),
  };
  const proxima =
    posicao + 46 + tamanhoNome + conteudo.readUInt16LE(posicao + 30) + conteudo.readUInt16LE(posicao + 32);
  return { nome, entrada, proxima };
}

export function lerZip(conteudo: Buffer): Map<string, EntradaZip> {
  const fim = localizarFimDoDiretorio(conteudo);
  if (fim < 0) throw new ErroPlanilha(MENSAGEM_CORROMPIDO);
  const total = conteudo.readUInt16LE(fim + 10);
  let posicao = conteudo.readUInt32LE(fim + 16);
  const entradas = new Map<string, EntradaZip>();
  for (let item = 0; item < total; item += 1) {
    const { nome, entrada, proxima } = lerEntradaCentral(conteudo, posicao);
    entradas.set(nome, entrada);
    posicao = proxima;
  }
  return entradas;
}

function inicioDosDados(conteudo: Buffer, entrada: EntradaZip): number {
  const local = entrada.deslocamento;
  if (local + 30 > conteudo.length || conteudo.readUInt32LE(local) !== ASSINATURA_CABECALHO_LOCAL) {
    throw new ErroPlanilha(MENSAGEM_CORROMPIDO);
  }
  return local + 30 + conteudo.readUInt16LE(local + 26) + conteudo.readUInt16LE(local + 28);
}

function descompactar(entrada: EntradaZip, dados: Buffer): Buffer {
  if (entrada.metodo === 0) return Buffer.from(dados);
  if (entrada.metodo !== 8) throw new ErroPlanilha('O arquivo XLSX usa compactação não suportada.');
  try {
    return inflateRawSync(dados, { maxOutputLength: Math.max(entrada.tamanho, 1) });
  } catch {
    throw new ErroPlanilha('O arquivo XLSX está corrompido ou excede o limite permitido.');
  }
}

/**
 * Extrai uma entrada do ZIP. O limite é conferido pelo tamanho declarado antes de descompactar, e o
 * consumido soma o tamanho real obtido.
 */
export function extrairBytes(
  conteudo: Buffer,
  entradas: Map<string, EntradaZip>,
  nome: string,
  consumido: { bytes: number },
): Buffer | null {
  const entrada = entradas.get(nome);
  if (!entrada) return null;
  const inicio = inicioDosDados(conteudo, entrada);
  const dados = conteudo.subarray(inicio, inicio + entrada.compactado);
  if (entrada.tamanho > LIMITE_DESCOMPACTADO_BYTES - consumido.bytes) {
    throw new ErroPlanilha('O conteúdo descompactado do XLSX excede o limite permitido.');
  }
  const bruto = descompactar(entrada, dados);
  consumido.bytes += bruto.length;
  return bruto;
}

export function extrairTexto(
  conteudo: Buffer,
  entradas: Map<string, EntradaZip>,
  nome: string,
  consumido: { bytes: number },
): string | null {
  return extrairBytes(conteudo, entradas, nome, consumido)?.toString('utf8') ?? null;
}

/** Indica se um ZIP é uma pasta de trabalho XLSX (tem xl/workbook.xml). */
export function zipEhXlsx(conteudo: Buffer): boolean {
  return lerZip(conteudo).has('xl/workbook.xml');
}

/** Pastas, arquivos ocultos e os metadados do macOS não entram na leitura. */
function ignorarNoZip(nome: string, base: string): boolean {
  return nome.endsWith('/') || base === '' || base.startsWith('.') || nome.startsWith('__MACOSX/');
}

/**
 * Extrai os arquivos de um ZIP comum (não XLSX), respeitando os mesmos limites de tamanho
 * descompactado do leitor de XLSX. Pastas e arquivos ocultos são ignorados.
 */
export function lerArquivosZip(conteudo: Buffer): Map<string, Buffer> {
  const entradas = lerZip(conteudo);
  const consumido = { bytes: 0 };
  const arquivos = new Map<string, Buffer>();
  for (const nome of entradas.keys()) {
    const base = nome.split('/').pop() ?? '';
    if (ignorarNoZip(nome, base)) continue;
    if (arquivos.has(base)) throw new ErroPlanilha(`O arquivo ${base.slice(0, 60)} aparece mais de uma vez no ZIP.`);
    const bytes = extrairBytes(conteudo, entradas, nome, consumido);
    if (bytes) arquivos.set(base, bytes);
  }
  return arquivos;
}
