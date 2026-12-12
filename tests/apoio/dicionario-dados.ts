// Lê o dicionário de dados contratual (specs/000-baseline/data-model.md) e devolve as colunas
// físicas esperadas dos esquemas nucleo, importacao e preparo. É a fonte única do teste de estrutura:
// se o esquema e o dicionário divergirem, o teste falha (constituição, "Restrições de modelagem").
import { readFileSync } from 'node:fs';
import path from 'node:path';

/** `logica`: nome da linha do dicionário (sem `_cifrado`); `tamanho`: o n de TEXTO(n), quando houver. */
export type ColunaEsperada = {
  tabela: string;
  coluna: string;
  logica: string;
  tipos: string[];
  obrigatoria: boolean;
  tamanho: number | null;
};

const ARQUIVO = path.join(process.cwd(), 'specs', '000-baseline', 'data-model.md');

/** Colunas 🔒 com nome físico no feminino (as demais recebem `_cifrado`). */
const FEMININAS = new Set(['habilitacao', 'agencia', 'conta_corrente', 'descricao', 'observacao']);

/** Colunas físicas de apoio que não aparecem no dicionário como linha própria. */
export const COLUNAS_DE_APOIO: Record<string, string[]> = {
  'nucleo.pessoa': ['nome_busca'],
};

function tiposFisicos(tipo: string): string[] {
  if (/^TEXTO(\(\d+\))?$/.test(tipo)) return ['text'];
  if (/^DECIMAL(\(\d+,\d+\))?$/.test(tipo)) return ['numeric'];
  switch (tipo) {
    case 'DATA':
      return ['date'];
    case 'INTEIRO':
      return ['integer', 'bigint'];
    case 'UUID':
      return ['uuid'];
    case 'MOMENTO':
      return ['timestamp with time zone'];
    case 'BOOLEANO':
      return ['boolean'];
    case 'LISTA DE INTEIROS':
      return ['ARRAY'];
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
  const tamanho = Number(/^TEXTO\((\d+)\)$/.exec(tipo)?.[1] ?? Number.NaN);
  const base = { tabela, logica: nome, obrigatoria, tamanho: Number.isNaN(tamanho) ? null : tamanho };
  if (!cifrada) return [{ ...base, coluna: nome, tipos: tiposFisicos(tipo) }];
  const colunas: ColunaEsperada[] = [
    { ...base, coluna: `${nome}_${FEMININAS.has(nome) ? 'cifrada' : 'cifrado'}`, tipos: ['bytea'] },
  ];
  if (hmac) colunas.push({ ...base, coluna: `${nome}_hash`, tipos: ['bytea'], tamanho: null });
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
