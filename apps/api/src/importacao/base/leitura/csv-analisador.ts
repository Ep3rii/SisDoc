// Máquina de estados do CSV em fluxo (spec 003, R4), derivada de apps/api/src/arquivos/csv.ts: recebe o
// texto em pedaços e emite registros com a linha física em que começam. O que no analisador atual dependia
// de olhar o caractere seguinte (aspas duplas escapadas e CRLF) aqui fica pendente até o próximo caractere,
// que pode chegar só no pedaço seguinte.
import { RecusaPacote } from './recusa-pacote';

export type RegistroBruto = { linha: number; bruto: string; campos: string[] };

export type AnalisadorCsv = { analisar(texto: string): void; terminar(): void };

type Estado = {
  campos: string[];
  campo: string;
  aspas: boolean;
  aspaPendente: boolean;
  crPendente: boolean;
  anteriorCr: boolean;
  /** Texto do registro vindo de pedaços anteriores; o do pedaço atual começa em `inicioTrecho`. */
  brutoAnterior: string;
  inicioTrecho: number;
  linhaAtual: number;
  inicioRegistro: number;
};

const SEPARADOR = ';';
/** Um registro maior que isso só aparece com aspas sem fechar: recusa antes de esgotar a memória. */
const LIMITE_CARACTERES_REGISTRO = 16 * 1024 * 1024;

function fecharRegistro(estado: Estado, bruto: string, emitir: (registro: RegistroBruto) => void): void {
  estado.campos.push(estado.campo);
  emitir({ linha: estado.inicioRegistro, bruto, campos: estado.campos });
  estado.campos = [];
  estado.campo = '';
  estado.brutoAnterior = '';
}

function consumirForaDeAspas(estado: Estado, texto: string, indice: number, emitir: (registro: RegistroBruto) => void) {
  const caractere = texto[indice];
  if (caractere === '"' && estado.campo === '') {
    estado.aspas = true;
  } else if (caractere === SEPARADOR) {
    estado.campos.push(estado.campo);
    estado.campo = '';
  } else if (caractere === '\r' || caractere === '\n') {
    fecharRegistro(estado, estado.brutoAnterior + texto.slice(estado.inicioTrecho, indice), emitir);
    estado.inicioTrecho = indice + 1;
    // O caractere de fim de linha ainda vai ser contado: o próximo registro começa na linha seguinte.
    estado.inicioRegistro = estado.linhaAtual + 1;
    estado.crPendente = caractere === '\r';
  } else {
    estado.campo += caractere;
  }
}

/** Depois de uma aspa dentro de aspas: outra aspa é literal; qualquer outro caractere fecha as aspas. */
function resolverAspaPendente(estado: Estado, caractere: string): boolean {
  estado.aspaPendente = false;
  if (caractere === '"') {
    estado.campo += '"';
    return true;
  }
  estado.aspas = false;
  return false;
}

function tratarCaractere(estado: Estado, texto: string, indice: number, emitir: (registro: RegistroBruto) => void) {
  const caractere = texto[indice];
  const lfDoCrlf = estado.crPendente && caractere === '\n';
  estado.crPendente = false;
  if (lfDoCrlf) {
    estado.inicioTrecho = indice + 1;
    return;
  }
  if (estado.aspaPendente && resolverAspaPendente(estado, caractere)) return;
  if (!estado.aspas) {
    consumirForaDeAspas(estado, texto, indice, emitir);
    return;
  }
  if (caractere === '"') estado.aspaPendente = true;
  else estado.campo += caractere;
}

function contarLinha(estado: Estado, caractere: string): void {
  if (caractere === '\r' || (caractere === '\n' && !estado.anteriorCr)) estado.linhaAtual += 1;
  estado.anteriorCr = caractere === '\r';
}

export function criarAnalisadorCsv(arquivo: string, emitir: (registro: RegistroBruto) => void): AnalisadorCsv {
  const estado: Estado = {
    campos: [],
    campo: '',
    aspas: false,
    aspaPendente: false,
    crPendente: false,
    anteriorCr: false,
    brutoAnterior: '',
    inicioTrecho: 0,
    linhaAtual: 1,
    inicioRegistro: 1,
  };
  return {
    analisar(texto) {
      estado.inicioTrecho = 0;
      for (let indice = 0; indice < texto.length; indice += 1) {
        tratarCaractere(estado, texto, indice, emitir);
        contarLinha(estado, texto[indice]);
      }
      estado.brutoAnterior += texto.slice(estado.inicioTrecho);
      if (estado.brutoAnterior.length > LIMITE_CARACTERES_REGISTRO) {
        throw new RecusaPacote('LIMITE', arquivo, 'registro acima do tamanho máximo');
      }
    },
    terminar() {
      if (estado.aspas && !estado.aspaPendente) throw new RecusaPacote('P4', arquivo, 'aspas não fechadas');
      const pendente = estado.brutoAnterior !== '' || estado.campos.length > 0;
      if (pendente) fecharRegistro(estado, estado.brutoAnterior, emitir);
    },
  };
}
