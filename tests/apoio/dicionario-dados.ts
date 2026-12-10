// Lê o dicionário de dados contratual (specs/000-baseline/data-model.md) e devolve as colunas
// físicas esperadas dos esquemas nucleo e importacao. É a fonte única do teste de estrutura:
// se o esquema e o dicionário divergirem, o teste falha (constituição, "Restrições de modelagem").
import { readFileSync } from 'node:fs';
import path from 'node:path';

export type ColunaEsperada = { tabela: string; coluna: string; tipos: string[]; obrigatoria: boolean };

const ARQUIVO = path.join(process.cwd(), 'specs', '000-baseline', 'data-model.md');

/** Colunas 🔒 com nome físico no feminino (as demais recebem `_cifrado`). */
const FEMININAS = new Set(['habilitacao', 'agencia', 'conta_corrente', 'descricao', 'observacao']);

/** Colunas físicas de apoio que não aparecem no dicionário como linha própria. */
export const COLUNAS_DE_APOIO: Record<string, string[]> = {
  'nucleo.pessoa': ['nome_busca'],
};

function tiposFisicos(tipo: string): string[] {
  if (/^TEXTO\(\d+\)$/.test(tipo)) return ['text'];
  switch (tipo) {
    case 'DATA':
      return ['date'];
    case 'INTEIRO':
      return ['integer', 'bigint'];
    case 'UUID':
      return ['uuid'];
    case 'MOMENTO':
      return ['timestamp with time zone'];
    case 'DECIMAL(15,2)':
      return ['numeric'];
    case 'HORA':
      return ['time without time zone'];
    case 'JSON':
      return ['jsonb'];
    case 'BINÁRIO':
      return ['bytea'];
    default:
      throw new Error(`Tipo desconhecido no dicionário: ${tipo}`);
  }
}

/** Colunas físicas de uma linha do dicionário: a cifrada ganha o sufixo e, com #, a coluna de hash. */
function colunasDaLinha(tabela: string, nome: string, tipoBruto: string, obr: string): ColunaEsperada[] {
  const cifrada = tipoBruto.includes('🔒');
  const hmac = tipoBruto.includes('#');
  const tipo = tipoBruto.replace(/[🔒#]/gu, '').trim();
  const obrigatoria = obr === 'S';
  if (!cifrada) return [{ tabela, coluna: nome, tipos: tiposFisicos(tipo), obrigatoria }];
  const colunas: ColunaEsperada[] = [
    {
      tabela,
      coluna: `${nome}_${FEMININAS.has(nome) ? 'cifrada' : 'cifrado'}`,
      tipos: ['bytea'],
      obrigatoria,
    },
  ];
  if (hmac) colunas.push({ tabela, coluna: `${nome}_hash`, tipos: ['bytea'], obrigatoria });
  return colunas;
}

export function colunasEsperadas(): ColunaEsperada[] {
  const texto = readFileSync(ARQUIVO, 'utf8').replace(/\r\n/g, '\n');
  const colunas: ColunaEsperada[] = [];
  let esquema: string | null = null;
  let tabela: string | null = null;
  for (const linha of texto.split('\n')) {
    const cabecalhoEsquema = /^## Esquema `(\w+)`/.exec(linha);
    if (cabecalhoEsquema) {
      esquema = cabecalhoEsquema[1];
      tabela = null;
      continue;
    }
    if (/^## /.test(linha)) {
      esquema = null;
      tabela = null;
      continue;
    }
    const cabecalhoTabela = /^### `(\w+)`/.exec(linha);
    if (cabecalhoTabela && esquema) {
      tabela = `${esquema}.${cabecalhoTabela[1]}`;
      continue;
    }
    if (!tabela || !linha.startsWith('| ') || /^\| (Coluna|---)/.test(linha)) continue;
    const [nome, tipoBruto, obr] = linha
      .split('|')
      .slice(1, 4)
      .map((parte) => parte.trim());
    colunas.push(...colunasDaLinha(tabela, nome, tipoBruto, obr));
  }
  return colunas;
}
