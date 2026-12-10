// Dados e apoios fixos das suítes do pull da API externa (simulada): token, item inválido de propósito e a
// conferência de que nenhum dado pessoal ou o token aparece em mensagens. Tudo fictício.
import path from 'node:path';
import { TABELAS_CARGA } from '@sisdoc/contratos';
import { ModulesContainer } from '@nestjs/core';
import type { Pool } from 'pg';
import { expect } from 'vitest';
import type { criarAplicacao } from '../../apps/api/dist/aplicacao.js';
import { processarCarga } from '../../apps/api/dist/importacao/carga-nucleo.js';
import type { PacoteInterno } from '../../apps/api/dist/importacao/pacote.js';
import type { ProtetorDados } from '../../apps/api/dist/seguranca/protecao-dados.js';
import type { SincronizacaoService } from '../../apps/api/dist/sincronizacao/sincronizacao.js';
import { cpfFicticioSimulado, pessoaFicticia } from './api-simulada.js';

export type Aplicacao = Awaited<ReturnType<typeof criarAplicacao>>;

export const tokenFicticio = 'TokenFicticioDeTeste-0123456789';
export const raizRepositorio = path.resolve(__dirname, '..', '..');

// O teste importa o dist por outro carregador de módulos; a classe é localizada pelo nome no contêiner do Nest.
export function servicoSincronizacao(app: Aplicacao): SincronizacaoService {
  const instancia = [...app.get(ModulesContainer).values()]
    .flatMap((modulo) => [...modulo.providers.values()])
    .map((provedor): unknown => provedor.instance)
    .find((candidata) => candidata instanceof Object && candidata.constructor.name === 'SincronizacaoService');
  if (!instancia) throw new Error('Serviço de sincronização ausente na aplicação.');
  return instancia as SincronizacaoService;
}

/** Item inválido de propósito: CPF com dígito verificador errado; nunca pode aparecer em mensagens. */
export const CPF_INVALIDO = (() => {
  const valido = cpfFicticioSimulado(700009001);
  return `${valido.slice(0, 10)}${(Number(valido[10]) + 1) % 10}`;
})();
export function itemInvalido(): Record<string, unknown> {
  const item = pessoaFicticia(9001) as { pessoa: Record<string, unknown> };
  item.pessoa.cpf = CPF_INVALIDO;
  item.pessoa.nome = 'Pessoa Invalida Sigilosa Ficticia';
  return item;
}

export function semDadosPessoais(texto: string): void {
  expect(texto).not.toContain(CPF_INVALIDO);
  expect(texto).not.toContain('Sigilosa');
  for (let indice = 1; indice <= 6; indice += 1) {
    expect(texto).not.toContain(cpfFicticioSimulado(700000000 + indice));
    expect(texto).not.toContain(`Servidor Ficticio API ${String(indice).padStart(4, '0')}`);
  }
  expect(texto).not.toContain(tokenFicticio);
}

/** Grava o pacote como carga do canal arquivo, numa transação própria, e devolve o id da carga gravada. */
export async function gravarCargaArquivo(
  pool: Pool,
  protetor: ProtetorDados,
  pacote: PacoteInterno,
  usuarioId: string,
): Promise<string | null> {
  const conexao = await pool.connect();
  try {
    await conexao.query('BEGIN');
    const { cargaId } = await processarCarga(conexao, protetor, pacote, {
      canal: 'arquivo',
      modo: 'incremental',
      usuarioId,
      gravar: true,
      hashPacote: 'a'.repeat(64),
      tabelas: TABELAS_CARGA,
      ocorrenciasLeitura: [],
    });
    await conexao.query('COMMIT');
    return cargaId;
  } finally {
    conexao.release();
  }
}
