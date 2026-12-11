// Leitura do pacote da importação única pelo canal arquivo (spec 000-baseline,
// contracts/layout-carga.md). Converte as linhas dos arquivos nos registros lógicos do modelo e
// valida cada linha; nada é corrigido, completado ou inferido (princípio II).
import {
  COLUNAS_CARGA,
  linhaCargaSchemas,
  TABELAS_CARGA,
  validarLinhaCarga,
  type OcorrenciaCarga,
  type TabelaCarga,
} from '@sisdoc/contratos';
import type { z } from 'zod';
import {
  ehZip,
  ErroPlanilha,
  lerArquivosZip,
  lerPlanilha,
  lerTodasAbasXlsx,
  zipEhXlsx,
  type Planilha,
} from './planilhas';
import { converterCelula } from './conversao-celulas';

/** Registro lógico validado, com a posição de origem (linha do arquivo ou item da API). */
export type Registro<T extends TabelaCarga = TabelaCarga> = {
  posicao: number;
  dado: z.infer<(typeof linhaCargaSchemas)[T]>;
};

/**
 * Chave (só as colunas que identificam o registro) de uma linha recusada na leitura — no pull, de todas
 * as linhas do item que teve linha recusada. No modo completa, o registro veio no envio e por isso não
 * é acusado como ausente. Nunca aparece em relatório nem é gravada.
 */
export type ChaveRecusada = { [T in TabelaCarga]: { tabela: T; chave: Partial<Registro<T>['dado']> } }[TabelaCarga];

/** Pacote no formato interno, comum aos canais arquivo e API. */
export type PacoteInterno = { [T in TabelaCarga]: Registro<T>[] } & {
  /** Chaves das linhas recusadas na leitura (ver ChaveRecusada); ausente equivale a nenhuma. */
  recusadas?: ChaveRecusada[];
};

export type PacoteLido = { pacote: PacoteInterno; tabelas: TabelaCarga[]; ocorrencias: OcorrenciaCarga[] };

/** Falha do pacote inteiro (formato, cabeçalho, tabela desconhecida): nada é gravado. */
export class ErroPacote extends Error {}

export function pacoteVazio(): PacoteInterno {
  return {
    pessoa: [],
    matricula: [],
    vinculo: [],
    dependente: [],
    historico_funcional: [],
    historico_financeiro: [],
    recusadas: [],
  };
}

/** Colunas que identificam o registro de cada tabela. */
const COLUNAS_CHAVE: Record<TabelaCarga, readonly string[]> = {
  pessoa: ['cpf'],
  matricula: ['matricula'],
  vinculo: ['matricula', 'numero_vinculo'],
  dependente: ['cpf_titular', 'seq'],
  historico_funcional: ['id'],
  historico_financeiro: ['id'],
};

/**
 * Guarda a chave de uma linha recusada na leitura, quando as colunas que identificam o registro são
 * válidas. Chave inválida não identifica nenhum registro existente e é ignorada.
 */
export function guardarChaveRecusada(tabela: TabelaCarga, bruto: unknown, destino: PacoteInterno): void {
  if (typeof bruto !== 'object' || bruto === null || Array.isArray(bruto)) return;
  const forma = linhaCargaSchemas[tabela].shape as Record<string, z.ZodType>;
  const chave: Record<string, unknown> = {};
  for (const coluna of COLUNAS_CHAVE[tabela]) {
    const resultado = forma[coluna].safeParse((bruto as Record<string, unknown>)[coluna]);
    if (!resultado.success) return;
    chave[coluna] = resultado.data;
  }
  (destino.recusadas ??= []).push({ tabela, chave } as ChaveRecusada);
}

/**
 * Valida um registro lógico de uma tabela; devolve o dado ou a ocorrência de rejeição. O motivo é em
 * português, com o rótulo legível da coluna e sem o valor recebido (evita dado pessoal no relatório).
 */
export function validarRegistro<T extends TabelaCarga>(
  tabela: T,
  posicao: number,
  bruto: unknown,
  limite = 500,
): { registro: Registro<T> } | { ocorrencia: OcorrenciaCarga } {
  const resultado = validarLinhaCarga(tabela, bruto, limite);
  if (!resultado.success) return { ocorrencia: { tabela, posicao, tipo: 'rejeitada', motivo: resultado.motivo } };
  return { registro: { posicao, dado: resultado.data as Registro<T>['dado'] } };
}

/**
 * Posição de cada coluna do cabeçalho (nomes sem espaços nas pontas e em minúsculas). Recusa colunas
 * fora do layout e, depois, colunas repetidas; colunas sem nome são ignoradas nas duas checagens.
 */
function indicesDoCabecalho(tabela: TabelaCarga, cabecalho: readonly string[]): Map<string, number> {
  const nomes = cabecalho.map((coluna) => coluna.trim().toLowerCase());
  const aceitas = COLUNAS_CARGA[tabela];
  const desconhecidas = nomes.filter((nome) => nome !== '' && !aceitas.includes(nome));
  if (desconhecidas.length) {
    throw new ErroPacote(
      `Coluna(s) desconhecida(s) em ${tabela}: ${desconhecidas.slice(0, 5).join(', ')}. Use os nomes do layout de carga.`,
    );
  }
  if (new Set(nomes.filter(Boolean)).size !== nomes.filter(Boolean).length)
    throw new ErroPacote(`Coluna repetida no cabeçalho de ${tabela}.`);
  return new Map(nomes.map((nome, indice) => [nome, indice] as const));
}

/** Registro bruto da linha, com todas as colunas do layout (a ausente no arquivo vale null). */
function registroBruto(
  aceitas: readonly string[],
  indices: Map<string, number>,
  linha: readonly string[],
): Record<string, unknown> {
  return Object.fromEntries(
    aceitas.map((coluna) => {
      const posicaoColuna = indices.get(coluna);
      return [coluna, posicaoColuna === undefined ? null : converterCelula(coluna, linha[posicaoColuna])];
    }),
  );
}

/**
 * Converte as linhas de uma planilha (com cabeçalho) nos registros de uma tabela. A posição de cada
 * registro é a linha real da planilha (o cabeçalho e as linhas em branco também contam).
 */
export function lerTabela<T extends TabelaCarga>(
  tabela: T,
  planilha: Planilha,
  destino: PacoteInterno,
  ocorrencias: OcorrenciaCarga[],
): void {
  const [cabecalho, ...linhas] = planilha.linhas;
  if (!cabecalho) throw new ErroPacote(`O arquivo da tabela ${tabela} está vazio.`);
  const indices = indicesDoCabecalho(tabela, cabecalho);
  const aceitas = COLUNAS_CARGA[tabela];
  linhas.forEach((linha, indice) => {
    const posicao = planilha.numeros[indice + 1];
    const bruto = registroBruto(aceitas, indices, linha);
    const validado = validarRegistro(tabela, posicao, bruto);
    if ('ocorrencia' in validado) {
      ocorrencias.push(validado.ocorrencia);
      guardarChaveRecusada(tabela, bruto, destino);
    } else (destino[tabela] as Registro<T>[]).push(validado.registro);
  });
}

function tabelaDoNome(nome: string): TabelaCarga | null {
  const base = nome.toLowerCase().replace(/\.(csv|xlsx)$/, '');
  return (TABELAS_CARGA as readonly string[]).includes(base) ? (base as TabelaCarga) : null;
}

type RegistrarTabela = (tabela: TabelaCarga, planilha: Planilha) => void;

function tabelaExigida(nome: string, descricao: 'A aba' | 'O arquivo'): TabelaCarga {
  const tabela = tabelaDoNome(nome);
  if (!tabela)
    throw new ErroPacote(`${descricao} "${nome.slice(0, 60)}" não corresponde a nenhuma tabela do layout de carga.`);
  return tabela;
}

function lerAbasDoXlsx(conteudo: Buffer, registrar: RegistrarTabela): void {
  for (const [nomeAba, planilha] of lerTodasAbasXlsx(conteudo)) registrar(tabelaExigida(nomeAba, 'A aba'), planilha);
}

function lerArquivosDoZip(conteudo: Buffer, registrar: RegistrarTabela): void {
  for (const [nome, bytes] of lerArquivosZip(conteudo)) registrar(tabelaExigida(nome, 'O arquivo'), lerPlanilha(bytes));
}

function lerConteudoDoPacote(
  conteudo: Buffer,
  tabelaUnica: TabelaCarga | undefined,
  aba: string | undefined,
  registrar: RegistrarTabela,
): void {
  if (tabelaUnica) {
    registrar(tabelaUnica, lerPlanilha(conteudo, aba));
    return;
  }
  if (ehZip(conteudo) && zipEhXlsx(conteudo)) {
    lerAbasDoXlsx(conteudo, registrar);
    return;
  }
  if (ehZip(conteudo)) {
    lerArquivosDoZip(conteudo, registrar);
    return;
  }
  throw new ErroPacote(
    'Informe a tabela do arquivo, ou envie um XLSX com uma aba por tabela ou um ZIP com um arquivo por tabela.',
  );
}

/**
 * Lê o pacote enviado: um XLSX com uma aba por tabela, um ZIP com um arquivo por tabela
 * (`pessoa.csv`, `vinculo.xlsx`...) ou um único CSV/XLSX de uma tabela informada.
 */
export function lerPacote(conteudo: Buffer, tabelaUnica?: TabelaCarga, aba?: string): PacoteLido {
  const pacote = pacoteVazio();
  const ocorrencias: OcorrenciaCarga[] = [];
  const tabelas: TabelaCarga[] = [];
  const registrar: RegistrarTabela = (tabela, planilha) => {
    if (tabelas.includes(tabela)) throw new ErroPacote(`A tabela ${tabela} aparece mais de uma vez no pacote.`);
    tabelas.push(tabela);
    lerTabela(tabela, planilha, pacote, ocorrencias);
  };
  try {
    lerConteudoDoPacote(conteudo, tabelaUnica, aba, registrar);
  } catch (erro) {
    if (erro instanceof ErroPlanilha) throw new ErroPacote(erro.message, { cause: erro });
    throw erro;
  }
  if (!tabelas.length) throw new ErroPacote('O pacote não contém nenhuma tabela.');
  return { pacote, tabelas: TABELAS_CARGA.filter((tabela) => tabelas.includes(tabela)), ocorrencias };
}
