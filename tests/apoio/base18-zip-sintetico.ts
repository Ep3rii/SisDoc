// Escritor de ZIP em fluxo para os testes da base de 18 tabelas (spec 003, T030): grava num arquivo, entrada
// por entrada, sem montar o ZIP na memória. Aceita método 0 ou 8, pasta interna, lixo do macOS, ZIP64 forçado
// e ganchos para corromper o pacote (CRC, tamanho declarado, senha, método, disco múltiplo, truncado).
import { once } from 'node:events';
import { mkdtemp, open, rm, stat, truncate, type FileHandle } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { crc32, createDeflateRaw } from 'node:zlib';
import type { ArquivoSintetico } from './base18-sintetica';

/** Cada gancho de entrada recebe o nome do arquivo (sem pasta) que deve sair corrompido. */
export type CorrupcaoZip = {
  crcErrado?: string;
  declaradoMenor?: string;
  senha?: string;
  metodo12?: string;
  discoMultiplo?: boolean;
  truncar?: boolean;
};

export type OpcoesZipSintetico = {
  metodo?: 0 | 8;
  pasta?: string;
  lixoMac?: boolean;
  zip64?: boolean;
  corromper?: CorrupcaoZip;
};

type Ajustes = {
  metodo: 0 | 8;
  zip64: boolean;
  crcErrado: boolean;
  declaradoMenor: boolean;
  senha: boolean;
  metodo12: boolean;
};
type EntradaGravada = {
  nome: Buffer;
  ajustes: Ajustes;
  crc: number;
  compactado: number;
  real: number;
  deslocamento: number;
};
type Escrita = { descritor: FileHandle; posicao: number };

const DATA_DOS = ((2024 - 1980) << 9) | (1 << 5) | 1;
const MAXIMO_32 = 0xffffffff;

async function gravar(escrita: Escrita, bytes: Buffer): Promise<void> {
  await escrita.descritor.write(bytes, 0, bytes.length, escrita.posicao);
  escrita.posicao += bytes.length;
}

async function gravarDados(escrita: Escrita, conteudo: ArquivoSintetico['conteudo'], metodo: 0 | 8) {
  let crc = 0;
  let real = 0;
  const inicio = escrita.posicao;
  const deflate = metodo === 8 ? createDeflateRaw() : null;
  const saida = deflate
    ? (async () => {
        for await (const pedaco of deflate) await gravar(escrita, pedaco);
      })()
    : null;
  for await (const pedaco of conteudo()) {
    crc = crc32(pedaco, crc);
    real += pedaco.length;
    if (!deflate) await gravar(escrita, pedaco);
    else if (!deflate.write(pedaco)) await once(deflate, 'drain');
  }
  deflate?.end();
  await saida;
  return { crc, real, compactado: escrita.posicao - inicio };
}

function declarados(entrada: EntradaGravada) {
  const { ajustes } = entrada;
  return {
    flags: 0x0800 | (ajustes.senha ? 1 : 0),
    metodo: ajustes.metodo12 ? 12 : ajustes.metodo,
    crc: (ajustes.crcErrado ? entrada.crc ^ 1 : entrada.crc) >>> 0,
    descompactado: ajustes.declaradoMenor ? Math.max(entrada.real - 1, 0) : entrada.real,
    versao: ajustes.zip64 ? 45 : 20,
  };
}

function cabecalhoLocal(entrada: EntradaGravada): Buffer {
  const valores = declarados(entrada);
  const zip64 = entrada.ajustes.zip64;
  const cabecalho = Buffer.alloc(30 + entrada.nome.length + (zip64 ? 20 : 0));
  cabecalho.writeUInt32LE(0x04034b50, 0);
  cabecalho.writeUInt16LE(valores.versao, 4);
  cabecalho.writeUInt16LE(valores.flags, 6);
  cabecalho.writeUInt16LE(valores.metodo, 8);
  cabecalho.writeUInt16LE(DATA_DOS, 12);
  cabecalho.writeUInt32LE(valores.crc, 14);
  cabecalho.writeUInt32LE(zip64 ? MAXIMO_32 : entrada.compactado, 18);
  cabecalho.writeUInt32LE(zip64 ? MAXIMO_32 : valores.descompactado, 22);
  cabecalho.writeUInt16LE(entrada.nome.length, 26);
  cabecalho.writeUInt16LE(zip64 ? 20 : 0, 28);
  entrada.nome.copy(cabecalho, 30);
  if (!zip64) return cabecalho;
  const extra = 30 + entrada.nome.length;
  cabecalho.writeUInt16LE(0x0001, extra);
  cabecalho.writeUInt16LE(16, extra + 2);
  cabecalho.writeBigUInt64LE(BigInt(valores.descompactado), extra + 4);
  cabecalho.writeBigUInt64LE(BigInt(entrada.compactado), extra + 12);
  return cabecalho;
}

function entradaCentral(entrada: EntradaGravada): Buffer {
  const valores = declarados(entrada);
  const zip64 = entrada.ajustes.zip64;
  const central = Buffer.alloc(46 + entrada.nome.length + (zip64 ? 28 : 0));
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt16LE(valores.versao, 4);
  central.writeUInt16LE(valores.versao, 6);
  central.writeUInt16LE(valores.flags, 8);
  central.writeUInt16LE(valores.metodo, 10);
  central.writeUInt16LE(DATA_DOS, 14);
  central.writeUInt32LE(valores.crc, 16);
  central.writeUInt32LE(zip64 ? MAXIMO_32 : entrada.compactado, 20);
  central.writeUInt32LE(zip64 ? MAXIMO_32 : valores.descompactado, 24);
  central.writeUInt16LE(entrada.nome.length, 28);
  central.writeUInt16LE(zip64 ? 28 : 0, 30);
  central.writeUInt32LE(zip64 ? MAXIMO_32 : entrada.deslocamento, 42);
  entrada.nome.copy(central, 46);
  if (!zip64) return central;
  const extra = 46 + entrada.nome.length;
  central.writeUInt16LE(0x0001, extra);
  central.writeUInt16LE(24, extra + 2);
  central.writeBigUInt64LE(BigInt(valores.descompactado), extra + 4);
  central.writeBigUInt64LE(BigInt(entrada.compactado), extra + 12);
  central.writeBigUInt64LE(BigInt(entrada.deslocamento), extra + 20);
  return central;
}

async function gravarEntrada(
  escrita: Escrita,
  caminho: string,
  conteudo: ArquivoSintetico['conteudo'],
  ajustes: Ajustes,
): Promise<EntradaGravada> {
  const nome = Buffer.from(caminho, 'utf8');
  const deslocamento = escrita.posicao;
  const provisoria: EntradaGravada = { nome, ajustes, crc: 0, compactado: 0, real: 0, deslocamento };
  await gravar(escrita, Buffer.alloc(cabecalhoLocal(provisoria).length));
  const dados = await gravarDados(escrita, conteudo, ajustes.metodo);
  const entrada = { ...provisoria, ...dados };
  const cabecalho = cabecalhoLocal(entrada);
  await escrita.descritor.write(cabecalho, 0, cabecalho.length, deslocamento);
  return entrada;
}

function fimZip64(total: number, tamanho: number, inicio: number, discoMultiplo: boolean): Buffer {
  const registro = Buffer.alloc(56 + 20);
  registro.writeUInt32LE(0x06064b50, 0);
  registro.writeBigUInt64LE(44n, 4);
  registro.writeUInt16LE(45, 12);
  registro.writeUInt16LE(45, 14);
  registro.writeUInt32LE(discoMultiplo ? 1 : 0, 16);
  registro.writeBigUInt64LE(BigInt(total), 24);
  registro.writeBigUInt64LE(BigInt(total), 32);
  registro.writeBigUInt64LE(BigInt(tamanho), 40);
  registro.writeBigUInt64LE(BigInt(inicio), 48);
  registro.writeUInt32LE(0x07064b50, 56);
  registro.writeBigUInt64LE(BigInt(inicio + tamanho), 64);
  registro.writeUInt32LE(discoMultiplo ? 2 : 1, 72);
  return registro;
}

function fimDiretorio(total: number, tamanho: number, inicio: number, opcoes: OpcoesZipSintetico): Buffer {
  const zip64 = opcoes.zip64 === true;
  const discoMultiplo = opcoes.corromper?.discoMultiplo === true;
  const fim = Buffer.alloc(22);
  fim.writeUInt32LE(0x06054b50, 0);
  fim.writeUInt16LE(discoMultiplo ? 1 : 0, 4);
  fim.writeUInt16LE(zip64 ? 0xffff : total, 8);
  fim.writeUInt16LE(zip64 ? 0xffff : total, 10);
  fim.writeUInt32LE(zip64 ? MAXIMO_32 : tamanho, 12);
  fim.writeUInt32LE(zip64 ? MAXIMO_32 : inicio, 16);
  return zip64 ? Buffer.concat([fimZip64(total, tamanho, inicio, discoMultiplo), fim]) : fim;
}

function ajustesDe(nome: string, opcoes: OpcoesZipSintetico): Ajustes {
  const corromper = opcoes.corromper ?? {};
  return {
    metodo: opcoes.metodo ?? 8,
    zip64: opcoes.zip64 === true,
    crcErrado: corromper.crcErrado === nome,
    declaradoMenor: corromper.declaradoMenor === nome,
    senha: corromper.senha === nome,
    metodo12: corromper.metodo12 === nome,
  };
}

/**
 * Lixo do macOS que o leitor precisa ignorar. De propósito, cada um viria recusado se fosse lido: o
 * `.DS_Store` tem o bit de senha e o arquivo sob `__MACOSX/` declara o método 12.
 */
function lixoDoMac(pasta: string, opcoes: OpcoesZipSintetico): [string, ArquivoSintetico['conteudo'], Ajustes][] {
  const lixo = () => [Buffer.from('lixo do sistema', 'utf8')];
  return [
    [`${pasta}.DS_Store`, lixo, { ...ajustesDe('', opcoes), senha: true }],
    [`__MACOSX/${pasta}._pessoa.csv`, lixo, { ...ajustesDe('', opcoes), metodo12: true }],
  ];
}

function entradasDoZip(arquivos: readonly ArquivoSintetico[], opcoes: OpcoesZipSintetico) {
  const pasta = opcoes.pasta ?? '';
  const entradas: [string, ArquivoSintetico['conteudo'], Ajustes][] = [];
  if (pasta !== '') entradas.push([pasta, () => [], { ...ajustesDe('', opcoes), metodo: 0 }]);
  for (const arquivo of arquivos) {
    entradas.push([`${arquivo.pasta ?? pasta}${arquivo.nome}`, arquivo.conteudo, ajustesDe(arquivo.nome, opcoes)]);
  }
  if (opcoes.lixoMac) entradas.push(...lixoDoMac(pasta, opcoes));
  return entradas;
}

/** Grava o ZIP em `destino` (arquivo numa pasta temporária do teste) e devolve o caminho. */
export async function escreverZipSintetico(
  destino: string,
  arquivos: readonly ArquivoSintetico[],
  opcoes: OpcoesZipSintetico = {},
): Promise<string> {
  const escrita: Escrita = { descritor: await open(destino, 'w'), posicao: 0 };
  try {
    const gravadas: EntradaGravada[] = [];
    for (const [caminho, conteudo, ajustes] of entradasDoZip(arquivos, opcoes)) {
      gravadas.push(await gravarEntrada(escrita, caminho, conteudo, ajustes));
    }
    const inicio = escrita.posicao;
    for (const entrada of gravadas) await gravar(escrita, entradaCentral(entrada));
    await gravar(escrita, fimDiretorio(gravadas.length, escrita.posicao - inicio, inicio, opcoes));
  } finally {
    await escrita.descritor.close();
  }
  if (opcoes.corromper?.truncar) await truncate(destino, Math.floor((await stat(destino)).size / 2));
  return destino;
}

export type PastaTemporaria = { pasta: string; caminho: (nome: string) => string; remover: () => Promise<void> };

export async function pastaTemporariaZip(): Promise<PastaTemporaria> {
  const pasta = await mkdtemp(join(tmpdir(), 'sisdoc-base18-'));
  return {
    pasta,
    caminho: (nome) => join(pasta, nome),
    remover: () => rm(pasta, { recursive: true, force: true }),
  };
}
