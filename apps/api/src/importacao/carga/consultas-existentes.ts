// Leitura dos registros já existentes no núcleo para comparar com o pacote.
import type { TabelaCarga } from '@sisdoc/contratos';
import type { ClientBase } from 'pg';
import { listaSelecao } from '../tabelas-nucleo';
import type { Linha } from './linhas-nucleo';

/** Itens por consulta, para não estourar o tamanho do parâmetro em pacotes grandes. */
const LOTE_CONSULTA = 5000;

export async function selecionarPor(
  cliente: ClientBase,
  tabela: TabelaCarga,
  filtro: string,
  parametros: unknown[],
): Promise<Linha[]> {
  return (
    await cliente.query<Linha>(`SELECT ${listaSelecao(tabela)} FROM nucleo.${tabela} WHERE ${filtro}`, parametros)
  ).rows;
}

/** Uma consulta por lote, na ordem dos itens; lista vazia não consulta. */
export async function selecionarPorLotes<T>(
  cliente: ClientBase,
  tabela: TabelaCarga,
  filtro: string,
  itens: T[],
  montarParametros: (lote: T[]) => unknown[],
): Promise<Linha[]> {
  const linhas: Linha[] = [];
  for (let inicio = 0; inicio < itens.length; inicio += LOTE_CONSULTA) {
    const lote = itens.slice(inicio, inicio + LOTE_CONSULTA);
    for (const linha of await selecionarPor(cliente, tabela, filtro, montarParametros(lote))) linhas.push(linha);
  }
  return linhas;
}
