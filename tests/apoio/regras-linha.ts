// Apoio dos testes da etapa (a) da importação da base (spec 003, T056 e T057): carrega `avaliarLinha`, avalia a
// linha válida da planilha com as alterações do caso e confere a ocorrência (regra, campo e efeito) e o
// `rejeitada` da linha. Função pura, sem banco; dados fictícios de base18-linhas-validas.ts.
import { createRequire } from 'node:module';
import { PLANILHAS_BASE, type NomePlanilha, type PlanilhaBase } from '@sisdoc/contratos';
import { expect } from 'vitest';
import { linhaValida, type LinhaTexto } from './base18-linhas-validas';

const carregar = createRequire(import.meta.url);
const { avaliarLinha } = carregar(
  '../../apps/api/dist/importacao/base/linha/etapa-linha.js',
) as typeof import('../../apps/api/dist/importacao/base/linha/etapa-linha.js');

export { avaliarLinha };
export type LinhaAvaliada = ReturnType<typeof avaliarLinha>;
export type OcorrenciaAvaliada = LinhaAvaliada['ocorrencias'][number];
export type ContextoAvaliacao = Parameters<typeof avaliarLinha>[2];
export type EfeitoLinha = OcorrenciaAvaliada['tipo'];

export const DATA_CORTE_TESTE = '2025-12-31';
/** Ano do arquivo do financeiro da linha válida (`lancamento_financeiro_2024.csv`). */
export const ANO_ARQUIVO_TESTE = 2024;

export function planilhaDoContrato(nome: NomePlanilha): PlanilhaBase {
  const planilha = PLANILHAS_BASE.find((item) => item.nome === nome);
  if (!planilha) throw new Error(`Planilha ${nome} fora do contrato.`);
  return planilha;
}

export function contextoDe(nome: NomePlanilha): ContextoAvaliacao {
  return { dataCorte: DATA_CORTE_TESTE, ano: nome === 'lancamento_financeiro' ? ANO_ARQUIVO_TESTE : null };
}

/** Avalia a linha válida da planilha com as alterações do caso. */
export function avaliar(nome: NomePlanilha, alteracoes: Readonly<LinhaTexto> = {}): LinhaAvaliada {
  return avaliarLinha(planilhaDoContrato(nome), linhaValida(nome, alteracoes), contextoDe(nome));
}

export function ocorrenciaDa(avaliada: LinhaAvaliada, regra: string): OcorrenciaAvaliada | undefined {
  return avaliada.ocorrencias.find((ocorrencia) => ocorrencia.regra === regra);
}

/** A regra dispara no campo, com o efeito do catálogo; só a rejeição deixa a linha rejeitada. */
export function dispara(
  nome: NomePlanilha,
  alteracoes: Readonly<LinhaTexto>,
  regra: string,
  campo: string,
  tipo: EfeitoLinha,
): OcorrenciaAvaliada {
  const avaliada = avaliar(nome, alteracoes);
  const ocorrencia = ocorrenciaDa(avaliada, regra);
  expect(ocorrencia, `${regra} em ${nome}: ${JSON.stringify(avaliada.ocorrencias)}`).toMatchObject({
    regra,
    campo,
    tipo,
  });
  expect(avaliada.rejeitada, `${regra} em ${nome}: rejeitada`).toBe(tipo === 'rejeitada');
  return ocorrencia as OcorrenciaAvaliada;
}

/** O caso vizinho passa limpo: nenhuma ocorrência (nem desta regra, nem de outra) e a linha não é rejeitada. */
export function naoDispara(nome: NomePlanilha, alteracoes: Readonly<LinhaTexto>, regra: string): LinhaAvaliada {
  const avaliada = avaliar(nome, alteracoes);
  expect(ocorrenciaDa(avaliada, regra), `${regra} em ${nome}`).toBeUndefined();
  expect(avaliada.ocorrencias, `${regra} em ${nome}: ocorrências`).toEqual([]);
  expect(avaliada.rejeitada, `${regra} em ${nome}: rejeitada`).toBe(false);
  return avaliada;
}

/** A linha passa sem esta regra, mesmo com outra ocorrência que não rejeita (normalização, aviso). */
export function semRegra(nome: NomePlanilha, alteracoes: Readonly<LinhaTexto>, regra: string): LinhaAvaliada {
  const avaliada = avaliar(nome, alteracoes);
  expect(ocorrenciaDa(avaliada, regra), `${regra} em ${nome}: ${JSON.stringify(avaliada.ocorrencias)}`).toBeUndefined();
  return avaliada;
}

/**
 * Normalização: com `original` no campo, a única ocorrência da linha é a `normalizada` da regra, com o original
 * e o novo, a linha não é rejeitada e `valores` traz o novo.
 */
export function normaliza(
  nome: NomePlanilha,
  regra: string,
  campo: string,
  original: string,
  novo: string,
): LinhaAvaliada {
  const avaliada = avaliar(nome, { [campo]: original });
  const esperada = { regra, campo, tipo: 'normalizada', valorOriginal: original, valorNovo: novo };
  expect(avaliada.ocorrencias, `${regra} em ${nome}.${campo}`).toEqual([esperada]);
  expect(avaliada.rejeitada, `${regra} em ${nome}.${campo}: rejeitada`).toBe(false);
  expect(avaliada.valores[campo], `${regra} em ${nome}.${campo}: valor`).toBe(novo);
  return avaliada;
}
