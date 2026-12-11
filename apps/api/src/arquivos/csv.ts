import { ErroPlanilha } from './erro-planilha';
import { acrescentarLinha, type Planilha } from './planilha-lida';

/** Estado da leitura do CSV, avançado caractere a caractere (unidades UTF-16, por índice). */
type EstadoCsv = { linha: string[]; campo: string; aspas: boolean; indice: number; numero: number };

function detectarDelimitador(texto: string): string {
  let pontoVirgula = 0;
  let virgula = 0;
  let aspas = false;
  for (const caractere of texto) {
    if (caractere === '"') aspas = !aspas;
    else if (!aspas && (caractere === '\n' || caractere === '\r')) break;
    else if (!aspas && caractere === ';') pontoVirgula += 1;
    else if (!aspas && caractere === ',') virgula += 1;
  }
  return pontoVirgula >= virgula ? ';' : ',';
}

function decodificarUtf8(conteudo: Buffer): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(conteudo);
  } catch {
    throw new ErroPlanilha('O CSV deve estar codificado em UTF-8.');
  }
}

// Cada registro do CSV é uma linha da planilha, inclusive os em branco. Quebra de linha dentro de
// campo entre aspas não abre linha nova: o Excel mostra o registro numa linha só.
function fecharLinha(estado: EstadoCsv, planilha: Planilha): void {
  estado.linha.push(estado.campo);
  estado.campo = '';
  estado.numero += 1;
  acrescentarLinha(planilha, estado.linha, estado.numero);
  estado.linha = [];
}

function consumirEntreAspas(texto: string, estado: EstadoCsv): void {
  const caractere = texto[estado.indice];
  if (caractere !== '"') {
    estado.campo += caractere;
    return;
  }
  if (texto[estado.indice + 1] === '"') {
    estado.campo += '"';
    estado.indice += 1;
    return;
  }
  estado.aspas = false;
}

function consumirForaDeAspas(texto: string, estado: EstadoCsv, delimitador: string, planilha: Planilha): void {
  const caractere = texto[estado.indice];
  if (caractere === '"' && estado.campo === '') {
    estado.aspas = true;
  } else if (caractere === delimitador) {
    estado.linha.push(estado.campo);
    estado.campo = '';
  } else if (caractere === '\r') {
    if (texto[estado.indice + 1] === '\n') estado.indice += 1;
    fecharLinha(estado, planilha);
  } else if (caractere === '\n') {
    fecharLinha(estado, planilha);
  } else {
    estado.campo += caractere;
  }
}

export function lerCsv(conteudo: Buffer): Planilha {
  const texto = decodificarUtf8(conteudo).replace(/^\uFEFF/, '');
  const delimitador = detectarDelimitador(texto);
  const planilha: Planilha = { linhas: [], numeros: [] };
  const estado: EstadoCsv = { linha: [], campo: '', aspas: false, indice: 0, numero: 0 };
  while (estado.indice < texto.length) {
    if (estado.aspas) consumirEntreAspas(texto, estado);
    else consumirForaDeAspas(texto, estado, delimitador, planilha);
    estado.indice += 1;
  }
  if (estado.aspas) throw new ErroPlanilha('O CSV possui aspas não fechadas.');
  if (estado.campo !== '' || estado.linha.length > 0) fecharLinha(estado, planilha);
  return planilha;
}

export function escreverCsv(linhas: readonly (readonly string[])[]): Buffer {
  const texto = linhas
    .map((linha) => linha.map((valor) => (/[;"\r\n]/.test(valor) ? `"${valor.replace(/"/g, '""')}"` : valor)).join(';'))
    .join('\r\n');
  return Buffer.from(`\uFEFF${texto}\r\n`, 'utf8');
}
