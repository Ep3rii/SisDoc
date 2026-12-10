// Leitura de uma tabela da carga pelo build da API, sem banco, e os apoios comuns aos testes de leitura.
import { createRequire } from 'node:module';
import type { TabelaCarga } from '@sisdoc/contratos';
import { gerarPacoteSintetico } from './modelo-sintetico';
import { csvDaTabela } from './pacote-arquivos';

// O build da API é CommonJS; um único loader mantém a identidade das classes de erro.
const carregar = createRequire(import.meta.url);
export const { lerPacote, validarRegistro } = carregar(
  '../../apps/api/dist/importacao/pacote.js',
) as typeof import('../../apps/api/dist/importacao/pacote.js');

/** Restos das mensagens padrão do Zod (inglês ou técnicas) que não podem chegar ao relatório. */
export const TECNICO =
  /invalid|expected|received|too (big|small)|unrecognized|pattern|\bnull\b|\bundefined\b|\bNaN\b|>=|<=/i;

export const pacoteBase = () => gerarPacoteSintetico({ pessoas: 3, historicosPorVinculo: 1 });

export function linhasCsv(tabela: TabelaCarga, registros: readonly Record<string, unknown>[]): string[] {
  return csvDaTabela(tabela, registros).toString('utf8').replace(/\n$/, '').split('\n');
}

export function motivoDe(tabela: TabelaCarga, bruto: Record<string, unknown>): string {
  const validado = validarRegistro(tabela, 1, bruto);
  if (!('ocorrencia' in validado)) throw new Error('A linha deveria ter sido recusada.');
  return validado.ocorrencia.motivo;
}
