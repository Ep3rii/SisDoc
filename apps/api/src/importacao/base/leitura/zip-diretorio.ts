// Fim e diretório central do ZIP por leitura posicional (spec 003, R3): lê só a cauda do arquivo e o
// diretório central, nunca o ZIP inteiro. Aceita ZIP64 (registro de fim 64 e campo extra 0x0001) e recusa
// disco múltiplo e estrutura corrompida ou truncada.
import type { FileHandle } from 'node:fs/promises';
import { RecusaPacote } from './recusa-pacote';

/** Entrada do diretório central como está declarada, antes de conferir as regras do pacote. */
export type EntradaDeclarada = {
  caminho: string;
  flags: number;
  metodo: number;
  crc32: number;
  compactado: number;
  descompactado: number;
  deslocamento: number;
  disco: number;
};

type FimDiretorio = { total: number; tamanho: number; inicio: number };

const ASSINATURA_FIM = 0x06054b50;
const ASSINATURA_FIM64 = 0x06064b50;
const ASSINATURA_LOCALIZADOR64 = 0x07064b50;
const ASSINATURA_CENTRAL = 0x02014b50;
const TAMANHO_FIM = 22;
const MAXIMO_COMENTARIO = 0xffff;
const MAXIMO_16 = 0xffff;
const MAXIMO_32 = 0xffffffff;
/** O pacote tem algumas dezenas de arquivos; um diretório central maior que isso não é um pacote da base. */
const LIMITE_DIRETORIO_BYTES = 16 * 1024 * 1024;

export function zipCorrompido(arquivo: string | null): RecusaPacote {
  return new RecusaPacote('ZIP', arquivo, 'estrutura corrompida ou truncada');
}

function discoMultiplo(): RecusaPacote {
  return new RecusaPacote('ZIP', null, 'ZIP em disco múltiplo não é aceito');
}

export async function lerPosicao(descritor: FileHandle, posicao: number, tamanho: number): Promise<Buffer> {
  const bytes = Buffer.alloc(tamanho);
  const { bytesRead } = await descritor.read(bytes, 0, tamanho, posicao);
  if (bytesRead < tamanho) throw zipCorrompido(null);
  return bytes;
}

function numero64(bytes: Buffer, posicao: number): number {
  const valor = bytes.readBigUInt64LE(posicao);
  if (valor > BigInt(Number.MAX_SAFE_INTEGER)) throw zipCorrompido(null);
  return Number(valor);
}

function localizarFim(cauda: Buffer): number {
  for (let posicao = cauda.length - TAMANHO_FIM; posicao >= 0; posicao -= 1) {
    if (cauda.readUInt32LE(posicao) === ASSINATURA_FIM) return posicao;
  }
  return -1;
}

async function lerFim64(descritor: FileHandle, posicaoFim: number): Promise<FimDiretorio | null> {
  if (posicaoFim < 20) return null;
  const localizador = await lerPosicao(descritor, posicaoFim - 20, 20);
  if (localizador.readUInt32LE(0) !== ASSINATURA_LOCALIZADOR64) return null;
  if (localizador.readUInt32LE(4) !== 0 || localizador.readUInt32LE(16) > 1) throw discoMultiplo();
  const registro = await lerPosicao(descritor, numero64(localizador, 8), 56);
  if (registro.readUInt32LE(0) !== ASSINATURA_FIM64) throw zipCorrompido(null);
  const total = numero64(registro, 32);
  const separado = registro.readUInt32LE(16) !== 0 || registro.readUInt32LE(20) !== 0;
  if (separado || numero64(registro, 24) !== total) throw discoMultiplo();
  return { total, tamanho: numero64(registro, 40), inicio: numero64(registro, 48) };
}

function fimSimples(fim: Buffer): FimDiretorio {
  const total = fim.readUInt16LE(10);
  if (fim.readUInt16LE(4) !== 0 || fim.readUInt16LE(6) !== 0 || fim.readUInt16LE(8) !== total) throw discoMultiplo();
  return { total, tamanho: fim.readUInt32LE(12), inicio: fim.readUInt32LE(16) };
}

async function lerFim(descritor: FileHandle, tamanhoArquivo: number): Promise<FimDiretorio> {
  const tamanhoCauda = Math.min(tamanhoArquivo, TAMANHO_FIM + MAXIMO_COMENTARIO);
  const inicioCauda = tamanhoArquivo - tamanhoCauda;
  const cauda = await lerPosicao(descritor, inicioCauda, tamanhoCauda);
  const posicao = localizarFim(cauda);
  if (posicao < 0) throw zipCorrompido(null);
  const fim64 = await lerFim64(descritor, inicioCauda + posicao);
  return fim64 ?? fimSimples(cauda.subarray(posicao, posicao + TAMANHO_FIM));
}

/** Campo extra 0x0001: só traz, nesta ordem, os valores que no registro estão no máximo (ZIP64). */
function aplicarZip64(campos: Buffer, entrada: EntradaDeclarada): void {
  let posicao = 0;
  const proximo = (): number => {
    if (posicao + 8 > campos.length) throw zipCorrompido(null);
    posicao += 8;
    return numero64(campos, posicao - 8);
  };
  if (entrada.descompactado === MAXIMO_32) entrada.descompactado = proximo();
  if (entrada.compactado === MAXIMO_32) entrada.compactado = proximo();
  if (entrada.deslocamento === MAXIMO_32) entrada.deslocamento = proximo();
  if (entrada.disco === MAXIMO_16 && posicao + 4 <= campos.length) entrada.disco = campos.readUInt32LE(posicao);
}

function lerExtras(extras: Buffer, entrada: EntradaDeclarada): void {
  let posicao = 0;
  while (posicao + 4 <= extras.length) {
    const tamanho = extras.readUInt16LE(posicao + 2);
    if (extras.readUInt16LE(posicao) === 0x0001)
      aplicarZip64(extras.subarray(posicao + 4, posicao + 4 + tamanho), entrada);
    posicao += 4 + tamanho;
  }
}

function lerEntrada(diretorio: Buffer, posicao: number): { entrada: EntradaDeclarada; proxima: number } {
  if (posicao + 46 > diretorio.length || diretorio.readUInt32LE(posicao) !== ASSINATURA_CENTRAL) {
    throw zipCorrompido(null);
  }
  const tamanhoNome = diretorio.readUInt16LE(posicao + 28);
  const inicioExtras = posicao + 46 + tamanhoNome;
  const fimExtras = inicioExtras + diretorio.readUInt16LE(posicao + 30);
  const proxima = fimExtras + diretorio.readUInt16LE(posicao + 32);
  if (proxima > diretorio.length) throw zipCorrompido(null);
  const entrada: EntradaDeclarada = {
    caminho: diretorio.toString('utf8', posicao + 46, inicioExtras),
    flags: diretorio.readUInt16LE(posicao + 8),
    metodo: diretorio.readUInt16LE(posicao + 10),
    crc32: diretorio.readUInt32LE(posicao + 16),
    compactado: diretorio.readUInt32LE(posicao + 20),
    descompactado: diretorio.readUInt32LE(posicao + 24),
    deslocamento: diretorio.readUInt32LE(posicao + 42),
    disco: diretorio.readUInt16LE(posicao + 34),
  };
  lerExtras(diretorio.subarray(inicioExtras, fimExtras), entrada);
  return { entrada, proxima };
}

/** Todas as entradas do diretório central, na ordem do ZIP, sem filtrar nem conferir regras. */
export async function lerDiretorioCentral(descritor: FileHandle, tamanhoArquivo: number): Promise<EntradaDeclarada[]> {
  const fim = await lerFim(descritor, tamanhoArquivo);
  if (fim.inicio + fim.tamanho > tamanhoArquivo) throw zipCorrompido(null);
  if (fim.tamanho > LIMITE_DIRETORIO_BYTES) throw new RecusaPacote('LIMITE', null, 'diretório central acima do limite');
  const diretorio = await lerPosicao(descritor, fim.inicio, fim.tamanho);
  const entradas: EntradaDeclarada[] = [];
  let posicao = 0;
  for (let item = 0; item < fim.total; item += 1) {
    const { entrada, proxima } = lerEntrada(diretorio, posicao);
    entradas.push(entrada);
    posicao = proxima;
  }
  return entradas;
}
