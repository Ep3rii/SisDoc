import { crc32 } from 'node:zlib';
import { ASSINATURA_CABECALHO_LOCAL, ASSINATURA_ENTRADA_CENTRAL, ASSINATURA_FIM_DIRETORIO } from './zip-leitura';

// Versão 2.0 do formato, nomes em UTF-8 (flag 0x0800), sem compactação e com data/hora zeradas: o
// mesmo conteúdo gera sempre os mesmos bytes.
const VERSAO_ZIP = 20;
const FLAG_NOME_UTF8 = 0x0800;

function cabecalhoLocal(nomeBytes: Buffer, dados: Buffer, verificador: number): Buffer {
  const local = Buffer.alloc(30);
  local.writeUInt32LE(ASSINATURA_CABECALHO_LOCAL, 0);
  local.writeUInt16LE(VERSAO_ZIP, 4);
  local.writeUInt16LE(FLAG_NOME_UTF8, 6);
  local.writeUInt32LE(verificador, 14);
  local.writeUInt32LE(dados.length, 18);
  local.writeUInt32LE(dados.length, 22);
  local.writeUInt16LE(nomeBytes.length, 26);
  return local;
}

function entradaCentral(nomeBytes: Buffer, dados: Buffer, verificador: number, deslocamento: number): Buffer {
  const central = Buffer.alloc(46);
  central.writeUInt32LE(ASSINATURA_ENTRADA_CENTRAL, 0);
  central.writeUInt16LE(VERSAO_ZIP, 4);
  central.writeUInt16LE(VERSAO_ZIP, 6);
  central.writeUInt16LE(FLAG_NOME_UTF8, 8);
  central.writeUInt32LE(verificador, 16);
  central.writeUInt32LE(dados.length, 20);
  central.writeUInt32LE(dados.length, 24);
  central.writeUInt16LE(nomeBytes.length, 28);
  central.writeUInt32LE(deslocamento, 42);
  return central;
}

function fimDoDiretorio(quantidade: number, tamanhoDiretorio: number, deslocamento: number): Buffer {
  const fim = Buffer.alloc(22);
  fim.writeUInt32LE(ASSINATURA_FIM_DIRETORIO, 0);
  fim.writeUInt16LE(quantidade, 8);
  fim.writeUInt16LE(quantidade, 10);
  fim.writeUInt32LE(tamanhoDiretorio, 12);
  fim.writeUInt32LE(deslocamento, 16);
  return fim;
}

/** Monta um ZIP sem compactação com os arquivos de texto informados, na ordem dada. */
export function montarZipSemCompactacao(arquivos: ReadonlyArray<readonly [string, string]>): Buffer {
  const locais: Buffer[] = [];
  const centrais: Buffer[] = [];
  let deslocamento = 0;
  for (const [nome, texto] of arquivos) {
    const nomeBytes = Buffer.from(nome, 'utf8');
    const dados = Buffer.from(texto, 'utf8');
    const verificador = crc32(dados);
    const local = cabecalhoLocal(nomeBytes, dados, verificador);
    locais.push(local, nomeBytes, dados);
    centrais.push(entradaCentral(nomeBytes, dados, verificador, deslocamento), nomeBytes);
    deslocamento += local.length + nomeBytes.length + dados.length;
  }
  const diretorio = Buffer.concat(centrais);
  return Buffer.concat([...locais, diretorio, fimDoDiretorio(arquivos.length, diretorio.length, deslocamento)]);
}
