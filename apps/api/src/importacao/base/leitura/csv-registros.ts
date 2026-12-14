// Registros do CSV pelo nome do cabeçalho (spec 003, R4, FR-003, FR-007, FR-038): o primeiro registro é o
// cabeçalho; coluna do dicionário ausente recusa o pacote (G1), coluna a mais vira aviso e é ignorada (G2),
// registro com número de campos diferente do cabeçalho segue sem valores (G3) e o limite de linhas recusa
// assim que é excedido. As linhas em branco do fim do arquivo não contam.
import type { RegistroBruto } from './csv-analisador';
import { RecusaPacote } from './recusa-pacote';

export type RegistroCsv = {
  /** Linha física onde o registro começa; o cabeçalho é a linha 1. */
  linha: number;
  /** Texto do registro como veio, sem o fim de linha. */
  bruto: string;
  /** Nulo quando o número de campos difere do cabeçalho (G3). */
  valores: Readonly<Record<string, string>> | null;
};

export type AvisoCsv = { regra: 'G2'; coluna: string };

export type OpcoesRegistros = { colunas: readonly string[]; limiteLinhas: number; arquivo: string };

export type MontadorRegistros = {
  receber(registro: RegistroBruto): void;
  terminar(): void;
  contagens(): { linhas: number; rejeitadasG3: number; avisos: readonly AvisoCsv[] };
};

type Cabecalho = { posicoes: ReadonlyMap<string, number>; campos: number };

function lerCabecalho(registro: RegistroBruto, opcoes: OpcoesRegistros, avisos: AvisoCsv[]): Cabecalho {
  if (registro.bruto === '') throw new RecusaPacote('P4', opcoes.arquivo, 'arquivo sem cabeçalho');
  const posicoes = new Map<string, number>();
  registro.campos.forEach((campo, posicao) => {
    const nome = campo.trim();
    if (opcoes.colunas.includes(nome) && !posicoes.has(nome)) posicoes.set(nome, posicao);
    else avisos.push({ regra: 'G2', coluna: nome });
  });
  const ausente = opcoes.colunas.find((coluna) => !posicoes.has(coluna));
  if (ausente !== undefined) {
    throw new RecusaPacote('G1', opcoes.arquivo, `coluna do dicionário ausente do cabeçalho: ${ausente}`);
  }
  return { posicoes, campos: registro.campos.length };
}

function valoresDe(cabecalho: Cabecalho, colunas: readonly string[], campos: readonly string[]) {
  if (campos.length !== cabecalho.campos) return null;
  return Object.fromEntries(colunas.map((coluna) => [coluna, campos[cabecalho.posicoes.get(coluna) ?? 0]]));
}

export function criarMontadorRegistros(
  opcoes: OpcoesRegistros,
  entregar: (registro: RegistroCsv) => void,
): MontadorRegistros {
  const avisos: AvisoCsv[] = [];
  let cabecalho: Cabecalho | null = null;
  let linhas = 0;
  let rejeitadasG3 = 0;
  // Linhas em branco ficam pendentes: só viram registro (em geral G3) se aparecer outro registro depois delas.
  let emBranco: number[] = [];

  const entregarDados = (atual: Cabecalho, registro: RegistroBruto): void => {
    linhas += 1;
    if (linhas > opcoes.limiteLinhas) {
      throw new RecusaPacote('LIMITE', opcoes.arquivo, 'limite de linhas por arquivo excedido');
    }
    const valores = valoresDe(atual, opcoes.colunas, registro.campos);
    if (valores === null) rejeitadasG3 += 1;
    entregar({ linha: registro.linha, bruto: registro.bruto, valores });
  };

  return {
    receber(registro) {
      if (cabecalho === null) {
        cabecalho = lerCabecalho(registro, opcoes, avisos);
        return;
      }
      if (registro.bruto === '') {
        emBranco.push(registro.linha);
        return;
      }
      for (const linha of emBranco) entregarDados(cabecalho, { linha, bruto: '', campos: [''] });
      emBranco = [];
      entregarDados(cabecalho, registro);
    },
    terminar() {
      if (cabecalho === null) throw new RecusaPacote('P4', opcoes.arquivo, 'arquivo vazio');
    },
    contagens: () => ({ linhas, rejeitadasG3, avisos }),
  };
}
