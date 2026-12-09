// Monta arquivos de carga (CSV e ZIP) a partir de um pacote sintético do modelo novo,
// no layout de specs/000-baseline/contracts/layout-carga.md.
import { crc32 } from 'node:zlib';
import { COLUNAS_CARGA, TABELAS_CARGA, type TabelaCarga } from '@sisdoc/contratos';
import type { PacoteSintetico } from './modelo-sintetico';

function campoCsv(valor: unknown): string {
  if (valor === null || valor === undefined) return '';
  const texto = String(valor);
  return /[;"\r\n]/.test(texto) ? `"${texto.replaceAll('"', '""')}"` : texto;
}

/** CSV UTF-8 com separador `;` e cabeçalho com os nomes lógicos das colunas. */
export function csvDaTabela(
  tabela: TabelaCarga,
  linhas: readonly Record<string, unknown>[],
  colunas = COLUNAS_CARGA[tabela],
): Buffer {
  const texto = [
    colunas.join(';'),
    ...linhas.map((linha) => colunas.map((coluna) => campoCsv(linha[coluna])).join(';')),
  ].join('\n');
  return Buffer.from(`${texto}\n`, 'utf8');
}

/** ZIP sem compactação (método 0) com os arquivos informados. */
export function zipDe(arquivos: Record<string, Buffer>): Buffer {
  const locais: Buffer[] = [];
  const centrais: Buffer[] = [];
  let deslocamento = 0;
  for (const [nome, dados] of Object.entries(arquivos)) {
    const nomeBytes = Buffer.from(nome, 'utf8');
    const crc = crc32(dados) >>> 0;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6);
    local.writeUInt16LE(0, 8);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(dados.length, 18);
    local.writeUInt32LE(dados.length, 22);
    local.writeUInt16LE(nomeBytes.length, 26);
    locais.push(local, nomeBytes, dados);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(dados.length, 20);
    central.writeUInt32LE(dados.length, 24);
    central.writeUInt16LE(nomeBytes.length, 28);
    central.writeUInt32LE(deslocamento, 42);
    centrais.push(central, nomeBytes);
    deslocamento += 30 + nomeBytes.length + dados.length;
  }
  const diretorio = Buffer.concat(centrais);
  const fim = Buffer.alloc(22);
  fim.writeUInt32LE(0x06054b50, 0);
  fim.writeUInt16LE(Object.keys(arquivos).length, 8);
  fim.writeUInt16LE(Object.keys(arquivos).length, 10);
  fim.writeUInt32LE(diretorio.length, 12);
  fim.writeUInt32LE(deslocamento, 16);
  return Buffer.concat([...locais, diretorio, fim]);
}

/** ZIP com um CSV por tabela não vazia do pacote (ou só das tabelas pedidas). */
export function zipDoPacote(pacote: PacoteSintetico, tabelas: readonly TabelaCarga[] = TABELAS_CARGA): Buffer {
  return zipDe(
    Object.fromEntries(
      tabelas
        .filter((tabela) => pacote[tabela].length)
        .map((tabela) => [`${tabela}.csv`, csvDaTabela(tabela, pacote[tabela] as readonly Record<string, unknown>[])]),
    ),
  );
}
