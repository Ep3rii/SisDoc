// Base de 18 tabelas fictícia (spec 003, T030): gera as planilhas de PLANILHAS_BASE para N servidores
// fictícios, com semente fixa e chaves coerentes entre as planilhas, sempre em fluxo (gerador), para
// permitir volumes grandes sem montar tudo na memória. Nunca lê a base fictícia real.
import { createHash } from 'node:crypto';
import { PLANILHAS_BASE, type NomePlanilha, type PlanilhaBase } from '@sisdoc/contratos';
import { chavesDaPlanilha, lancamentoDoIndice } from './base18-chaves';
import { camposCoerentes } from './base18-coerentes';
import { mulberry32, servidorSintetico, valorPorTipo, type Sorteio } from './base18-valores';

export {
  escreverZipSintetico,
  pastaTemporariaZip,
  type OpcoesZipSintetico,
  type PastaTemporaria,
} from './base18-zip-sintetico';

export const SEMENTE_BASE18 = 20261214;

export type OpcoesBase18 = {
  servidores?: number;
  anos?: readonly number[];
  semente?: number;
  /** Lançamentos por ano; o padrão é 2 eventos por mês para cada servidor. */
  lancamentosPorAno?: number;
};

/** Planilha em fluxo: colunas na ordem do dicionário e linhas geradas sob demanda. */
export type PlanilhaSintetica = {
  arquivo: string;
  colunas: readonly string[];
  linhas: () => Iterable<readonly string[]>;
};

/** Arquivo do pacote: o conteúdo é uma fábrica, para poder ser lido mais de uma vez (manifesto e ZIP). */
export type ArquivoSintetico = {
  nome: string;
  /** Pasta dentro do ZIP; quando ausente vale a pasta das opções do escritor. */
  pasta?: string;
  conteudo: () => Iterable<Buffer> | AsyncIterable<Buffer>;
};

export type FormatoCsv = { bom?: boolean; fimDeLinha?: '\n' | '\r\n'; tamanhoPedaco?: number };

function sementeDaPlanilha(semente: number, arquivo: string): number {
  return createHash('sha256').update(`${semente}:${arquivo}`).digest().readUInt32LE(0);
}

/** Chaves, depois os campos coerentes; o condicional sem valor coerente fica vazio, o resto é sorteado. */
function montarLinha(planilha: PlanilhaBase, valores: Readonly<Record<string, string>>, sorteio: Sorteio): string[] {
  return planilha.campos.map(
    (campo) => valores[campo.nome] ?? (campo.obrigatorio === 'condicional' ? '' : valorPorTipo(sorteio, campo)),
  );
}

function* linhasPorServidor(planilha: PlanilhaBase, servidores: number, sorteio: Sorteio): Generator<string[]> {
  for (let indice = 1; indice <= servidores; indice += 1) {
    const servidor = servidorSintetico(indice);
    const lista = chavesDaPlanilha(planilha.nome, servidor, servidores);
    for (const [posicao, chaves] of lista.entries()) {
      const coerentes = camposCoerentes(planilha.nome, servidor, posicao + 1, sorteio);
      yield montarLinha(planilha, { ...coerentes, ...chaves }, sorteio);
    }
  }
}

function* linhasLancamentos(planilha: PlanilhaBase, ano: number, opcoes: Required<OpcoesBase18>): Generator<string[]> {
  const sorteio = mulberry32(sementeDaPlanilha(opcoes.semente, `lancamento_financeiro_${ano}`));
  for (let indice = 0; indice < opcoes.lancamentosPorAno; indice += 1) {
    yield montarLinha(planilha, { ...lancamentoDoIndice(indice, ano, opcoes.servidores) }, sorteio);
  }
}

function completar(opcoes: OpcoesBase18): Required<OpcoesBase18> {
  const servidores = opcoes.servidores ?? 200;
  return {
    servidores,
    anos: opcoes.anos ?? [2023, 2024],
    semente: opcoes.semente ?? SEMENTE_BASE18,
    lancamentosPorAno: opcoes.lancamentosPorAno ?? servidores * 12 * 2,
  };
}

function planilhaDoContrato(nome: NomePlanilha): PlanilhaBase {
  const planilha = PLANILHAS_BASE.find((item) => item.nome === nome);
  if (!planilha) throw new Error(`Planilha ${nome} fora do contrato.`);
  return planilha;
}

/** Uma planilha do financeiro (`lancamento_financeiro_<ano>.csv`), em fluxo. */
export function planilhaLancamentos(ano: number, opcoes: OpcoesBase18 = {}): PlanilhaSintetica {
  const completas = completar(opcoes);
  const planilha = planilhaDoContrato('lancamento_financeiro');
  return {
    arquivo: `lancamento_financeiro_${ano}.csv`,
    colunas: planilha.campos.map((campo) => campo.nome),
    linhas: () => linhasLancamentos(planilha, ano, completas),
  };
}

/** As 17 planilhas não financeiras e um financeiro por ano, na ordem do contrato. */
export function planilhasBase18(opcoes: OpcoesBase18 = {}): PlanilhaSintetica[] {
  const completas = completar(opcoes);
  return PLANILHAS_BASE.flatMap((planilha) => {
    if (planilha.porAno) return completas.anos.map((ano) => planilhaLancamentos(ano, completas));
    return [
      {
        arquivo: planilha.arquivo,
        colunas: planilha.campos.map((campo) => campo.nome),
        linhas: () =>
          linhasPorServidor(
            planilha,
            completas.servidores,
            mulberry32(sementeDaPlanilha(completas.semente, planilha.arquivo)),
          ),
      },
    ];
  });
}

/** Campo no formato RFC 4180: entre aspas só quando tem separador, aspas ou quebra de linha. */
export function campoCsv(valor: string): string {
  return /[;"\r\n]/.test(valor) ? `"${valor.replaceAll('"', '""')}"` : valor;
}

/** CSV em pedaços de bytes, gerado sob demanda: cabeçalho e linhas com `;`. */
export function* csvEmFluxo(
  colunas: readonly string[],
  linhas: Iterable<readonly string[]>,
  formato: FormatoCsv = {},
): Generator<Buffer> {
  const fim = formato.fimDeLinha ?? '\n';
  const tamanhoPedaco = formato.tamanhoPedaco ?? 64 * 1024;
  let pendente = `${formato.bom ? '﻿' : ''}${colunas.map(campoCsv).join(';')}${fim}`;
  for (const linha of linhas) {
    pendente += `${linha.map(campoCsv).join(';')}${fim}`;
    if (pendente.length < tamanhoPedaco) continue;
    yield Buffer.from(pendente, 'utf8');
    pendente = '';
  }
  if (pendente !== '') yield Buffer.from(pendente, 'utf8');
}

export function arquivoDaPlanilha(planilha: PlanilhaSintetica, formato: FormatoCsv = {}): ArquivoSintetico {
  return { nome: planilha.arquivo, conteudo: () => csvEmFluxo(planilha.colunas, planilha.linhas(), formato) };
}

export function arquivosBase18(opcoes: OpcoesBase18 = {}, formato: FormatoCsv = {}): ArquivoSintetico[] {
  return planilhasBase18(opcoes).map((planilha) => arquivoDaPlanilha(planilha, formato));
}

/** Lê todo o conteúdo em memória: só para arquivos pequenos dos testes. */
export async function bytesDoArquivo(arquivo: ArquivoSintetico): Promise<Buffer> {
  const pedacos: Buffer[] = [];
  for await (const pedaco of arquivo.conteudo()) pedacos.push(pedaco);
  return Buffer.concat(pedacos);
}

async function linhasESha(arquivo: ArquivoSintetico): Promise<{ linhas: number; sha256: string }> {
  const hash = createHash('sha256');
  let quebras = 0;
  for await (const pedaco of arquivo.conteudo()) {
    hash.update(pedaco);
    for (const byte of pedaco) quebras += byte === 0x0a ? 1 : 0;
  }
  return { linhas: Math.max(quebras - 1, 0), sha256: hash.digest('hex') };
}

/** `manifesto.csv` (versao_layout;data_corte;arquivo;linhas;sha256) dos arquivos gerados em fluxo. */
export async function manifestoSintetico(
  arquivos: readonly ArquivoSintetico[],
  dataCorte: string,
): Promise<ArquivoSintetico> {
  const linhas: string[][] = [];
  for (const arquivo of arquivos) {
    const { linhas: total, sha256 } = await linhasESha(arquivo);
    linhas.push(['1', dataCorte, arquivo.nome, String(total), sha256]);
  }
  const colunas = ['versao_layout', 'data_corte', 'arquivo', 'linhas', 'sha256'];
  return { nome: 'manifesto.csv', conteudo: () => csvEmFluxo(colunas, linhas) };
}
