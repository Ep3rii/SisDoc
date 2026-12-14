// Leitor de ZIP em fluxo do pacote da base de 18 tabelas (spec 003, T045, R3; contracts/pacote-zip.md):
// diretório central por leitura posicional, regras do ZIP e da soma declarada conferidas no abrir, antes
// de ler qualquer entrada, e cada entrada lida em fluxo, contando os bytes reais e conferindo o CRC-32.
import { createReadStream } from 'node:fs';
import { open, type FileHandle } from 'node:fs/promises';
import { pipeline, Readable } from 'node:stream';
import { crc32, createInflateRaw } from 'node:zlib';
import { lerDiretorioCentral, lerPosicao, zipCorrompido, type EntradaDeclarada } from './zip-diretorio';
import { RecusaPacote } from './recusa-pacote';

export type LimitesZip = { somaDeclaradaMaxima: number; taxaMaxima: number };

/** Padrões a confirmar (contracts/pacote-zip.md, seção 3): soma declarada até 3 GB e taxa até 100:1 (D7). */
export const LIMITES_ZIP_PADRAO: LimitesZip = { somaDeclaradaMaxima: 3 * 1024 ** 3, taxaMaxima: 100 };

export type EntradaZip = {
  caminho: string;
  /** Nome do arquivo sem a pasta. */
  nome: string;
  metodo: 0 | 8;
  compactado: number;
  descompactado: number;
  crc32: number;
  deslocamento: number;
};

export type ZipAberto = {
  entradas: readonly EntradaZip[];
  ler(entrada: EntradaZip): Readable;
  fechar(): Promise<void>;
};

type ArquivoZip = { arquivo: string; descritor: FileHandle; tamanho: number };

const ASSINATURA_LOCAL = 0x04034b50;
const TAMANHO_LOCAL = 30;
const TAMANHO_PEDACO = 64 * 1024;

function recusaZip(arquivo: string, mensagem: string, causa?: unknown): RecusaPacote {
  return new RecusaPacote('ZIP', arquivo, mensagem, causa === undefined ? undefined : { cause: causa });
}

function partesDoCaminho(caminho: string): string[] {
  return caminho.split(/[\\/]/);
}

/** Pastas, nomes que começam com ponto e tudo sob `__MACOSX/` não fazem parte do pacote (FR-002). */
function ignorada(caminho: string): boolean {
  const partes = partesDoCaminho(caminho);
  const nome = partes[partes.length - 1];
  return nome === '' || nome.startsWith('.') || partes.includes('__MACOSX');
}

function conferirEntrada(declarada: EntradaDeclarada, limites: LimitesZip): EntradaZip {
  const partes = partesDoCaminho(declarada.caminho);
  const nome = partes[partes.length - 1];
  if (declarada.disco !== 0) throw recusaZip(nome, 'ZIP em disco múltiplo não é aceito');
  if ((declarada.flags & 1) !== 0) throw recusaZip(nome, 'protegido por senha');
  if (declarada.metodo !== 0 && declarada.metodo !== 8) throw recusaZip(nome, 'método de compactação não suportado');
  if (declarada.descompactado > declarada.compactado * limites.taxaMaxima) {
    throw recusaZip(nome, 'taxa de compressão anômala');
  }
  const { caminho, metodo, compactado, descompactado, crc32: crc, deslocamento } = declarada;
  return { caminho, nome, metodo: metodo === 0 ? 0 : 8, compactado, descompactado, crc32: crc, deslocamento };
}

function conferirPacote(declaradas: readonly EntradaDeclarada[], limites: LimitesZip): EntradaZip[] {
  const entradas = declaradas.filter((item) => !ignorada(item.caminho)).map((item) => conferirEntrada(item, limites));
  const soma = entradas.reduce((total, entrada) => total + entrada.descompactado, 0);
  if (soma > limites.somaDeclaradaMaxima) {
    throw new RecusaPacote('LIMITE', null, 'soma dos tamanhos descompactados declarados acima do limite');
  }
  return entradas;
}

/** O tamanho do nome e do extra vem do cabeçalho local, que pode diferir do diretório central. */
async function inicioDosDados(zip: ArquivoZip, entrada: EntradaZip): Promise<number> {
  if (entrada.deslocamento + TAMANHO_LOCAL > zip.tamanho) throw zipCorrompido(entrada.nome);
  const local = await lerPosicao(zip.descritor, entrada.deslocamento, TAMANHO_LOCAL);
  if (local.readUInt32LE(0) !== ASSINATURA_LOCAL) throw zipCorrompido(entrada.nome);
  const inicio = entrada.deslocamento + TAMANHO_LOCAL + local.readUInt16LE(26) + local.readUInt16LE(28);
  if (inicio + entrada.compactado > zip.tamanho) throw zipCorrompido(entrada.nome);
  return inicio;
}

function fluxoDescompactado(zip: ArquivoZip, inicio: number, entrada: EntradaZip): Readable {
  const fim = inicio + entrada.compactado - 1;
  const bruto =
    entrada.compactado === 0
      ? Readable.from([])
      : createReadStream(zip.arquivo, { start: inicio, end: fim, highWaterMark: TAMANHO_PEDACO });
  if (entrada.metodo === 0) return bruto;
  // O pipeline destrói os dois fluxos com o erro de qualquer um; quem itera o inflate recebe o erro.
  return pipeline(bruto, createInflateRaw(), () => undefined);
}

function erroDoZlib(erro: unknown): boolean {
  const codigo = (erro as { code?: unknown } | null)?.code;
  return typeof codigo === 'string' && codigo.startsWith('Z_');
}

type Conferencia = { real: number; crc: number };

/** Conta os bytes reais (bomba de compressão: para no primeiro pedaço acima do declarado) e acumula o CRC-32. */
function conferirPedaco(conferencia: Conferencia, entrada: EntradaZip, pedaco: Buffer): Buffer {
  conferencia.real += pedaco.length;
  if (conferencia.real > entrada.descompactado) throw recusaZip(entrada.nome, 'tamanho real acima do declarado');
  conferencia.crc = crc32(pedaco, conferencia.crc);
  return pedaco;
}

async function* lerDados(zip: ArquivoZip, entrada: EntradaZip): AsyncGenerator<Buffer> {
  const fonte = fluxoDescompactado(zip, await inicioDosDados(zip, entrada), entrada);
  const conferencia: Conferencia = { real: 0, crc: 0 };
  try {
    for await (const pedaco of fonte) yield conferirPedaco(conferencia, entrada, pedaco as Buffer);
  } catch (erro) {
    if (!erroDoZlib(erro)) throw erro;
    throw recusaZip(entrada.nome, 'dados compactados corrompidos', erro);
  } finally {
    fonte.destroy();
  }
  if (conferencia.crc >>> 0 !== entrada.crc32) throw recusaZip(entrada.nome, 'CRC-32 errado');
  if (conferencia.real !== entrada.descompactado) throw recusaZip(entrada.nome, 'tamanho real abaixo do declarado');
}

/**
 * Abre o ZIP e confere o diretório central (disco múltiplo, senha, método, taxa e soma declarada) sem ler
 * nenhuma entrada. Quem abre chama `fechar` ao terminar.
 */
export async function abrirZip(arquivo: string, limites: LimitesZip = LIMITES_ZIP_PADRAO): Promise<ZipAberto> {
  const descritor = await open(arquivo, 'r');
  try {
    const { size: tamanho } = await descritor.stat();
    const entradas = conferirPacote(await lerDiretorioCentral(descritor, tamanho), limites);
    const zip: ArquivoZip = { arquivo, descritor, tamanho };
    return {
      entradas,
      ler: (entrada) => Readable.from(lerDados(zip, entrada), { objectMode: false }),
      fechar: () => descritor.close(),
    };
  } catch (erro) {
    await descritor.close();
    throw erro;
  }
}
