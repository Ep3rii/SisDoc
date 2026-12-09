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

const COLUNAS_DATA = new Set([
  'data_nascimento',
  'rg_data_expedicao',
  'data_nomeacao',
  'data_posse',
  'data_exercicio',
  'data_admissao',
  'data_desligamento',
  'data_inicio',
  'data_fim',
  'aquisitivo_inicio',
  'aquisitivo_fim',
  'vigencia_tabela',
]);
const COLUNAS_HORA = new Set(['horario_inicio', 'horario_fim']);
const COLUNAS_INTEIRO = new Set(['numero_vinculo', 'jornada_semanal', 'seq', 'id', 'dias', 'evento_jornada_semanal']);
const COLUNAS_VALOR = new Set(['valor']);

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

/** Data do arquivo: AAAA-MM-DD, ou número de série do Excel (célula de data em XLSX). */
function converterData(valor: string): string {
  if (/^\d{1,6}(\.0+)?$/.test(valor)) {
    const serie = Number.parseInt(valor, 10);
    // Excel conta dias desde 30/12/1899 (já incluído o falso 29/02/1900).
    const data = new Date(Date.UTC(1899, 11, 30) + serie * 86_400_000);
    return data.toISOString().slice(0, 10);
  }
  return valor;
}

/** Hora do arquivo: HH:MM, ou fração de dia do Excel (célula de hora em XLSX). */
function converterHora(valor: string): string {
  if (/^0?\.\d+$/.test(valor) || valor === '0') {
    const minutos = Math.round(Number(valor) * 24 * 60);
    return `${String(Math.floor(minutos / 60) % 24).padStart(2, '0')}:${String(minutos % 60).padStart(2, '0')}`;
  }
  return valor.length === 8 && /^\d{2}:\d{2}:00$/.test(valor) ? valor.slice(0, 5) : valor;
}

/** Valor monetário do arquivo: aceita célula numérica do XLSX (ex.: 1234.5) com no máximo 2 casas. */
function converterValor(valor: string): string {
  const numero = /^(\d+)(?:\.(\d{1,2}))?$/.exec(valor);
  if (!numero) return valor;
  return `${BigInt(numero[1]).toString()}.${(numero[2] ?? '').padEnd(2, '0')}`;
}

function converterCelula(coluna: string, bruto: string | undefined): unknown {
  const valor = (bruto ?? '').trim();
  if (valor === '') return null;
  if (COLUNAS_DATA.has(coluna)) return converterData(valor);
  if (COLUNAS_HORA.has(coluna)) return converterHora(valor);
  if (COLUNAS_VALOR.has(coluna)) return converterValor(valor);
  if (COLUNAS_INTEIRO.has(coluna)) return /^-?\d+$/.test(valor) ? Number(valor) : valor;
  return valor;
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
  const indices = new Map(nomes.map((nome, indice) => [nome, indice] as const));
  linhas.forEach((linha, indice) => {
    const posicao = planilha.numeros[indice + 1];
    const bruto = Object.fromEntries(
      aceitas.map((coluna) => {
        const posicaoColuna = indices.get(coluna);
        return [coluna, posicaoColuna === undefined ? null : converterCelula(coluna, linha[posicaoColuna])];
      }),
    );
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

/**
 * Lê o pacote enviado: um XLSX com uma aba por tabela, um ZIP com um arquivo por tabela
 * (`pessoa.csv`, `vinculo.xlsx`...) ou um único CSV/XLSX de uma tabela informada.
 */
export function lerPacote(conteudo: Buffer, tabelaUnica?: TabelaCarga, aba?: string): PacoteLido {
  const pacote = pacoteVazio();
  const ocorrencias: OcorrenciaCarga[] = [];
  const tabelas: TabelaCarga[] = [];
  const registrar = (tabela: TabelaCarga, planilha: Planilha) => {
    if (tabelas.includes(tabela)) throw new ErroPacote(`A tabela ${tabela} aparece mais de uma vez no pacote.`);
    tabelas.push(tabela);
    lerTabela(tabela, planilha, pacote, ocorrencias);
  };
  try {
    if (tabelaUnica) {
      registrar(tabelaUnica, lerPlanilha(conteudo, aba));
    } else if (ehZip(conteudo) && zipEhXlsx(conteudo)) {
      for (const [nomeAba, planilha] of lerTodasAbasXlsx(conteudo)) {
        const tabela = tabelaDoNome(nomeAba);
        if (!tabela)
          throw new ErroPacote(`A aba "${nomeAba.slice(0, 60)}" não corresponde a nenhuma tabela do layout de carga.`);
        registrar(tabela, planilha);
      }
    } else if (ehZip(conteudo)) {
      for (const [nome, bytes] of lerArquivosZip(conteudo)) {
        const tabela = tabelaDoNome(nome);
        if (!tabela)
          throw new ErroPacote(`O arquivo "${nome.slice(0, 60)}" não corresponde a nenhuma tabela do layout de carga.`);
        registrar(tabela, lerPlanilha(bytes));
      }
    } else {
      throw new ErroPacote(
        'Informe a tabela do arquivo, ou envie um XLSX com uma aba por tabela ou um ZIP com um arquivo por tabela.',
      );
    }
  } catch (erro) {
    if (erro instanceof ErroPlanilha) throw new ErroPacote(erro.message);
    throw erro;
  }
  if (!tabelas.length) throw new ErroPacote('O pacote não contém nenhuma tabela.');
  return { pacote, tabelas: TABELAS_CARGA.filter((tabela) => tabelas.includes(tabela)), ocorrencias };
}
