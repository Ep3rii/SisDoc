// Banco descartável criado só pelo esquema consolidado (apps/api/src/esquema/esquema.sql), para os testes de
// estrutura da spec 003. Nenhum dado real: só linhas sintéticas inseridas pelo próprio teste.
import { randomBytes } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Client } from 'pg';
import { afterAll, beforeAll } from 'vitest';
import { aplicarEsquema } from '../../apps/api/dist/esquema/esquema.js';
import { criarClusterPostgres, portaLivre } from './banco-descartavel';

export const PAPEL_APLICATIVO = 'sisdoc_aplicativo';

export type EsquemaDescartavel = { cliente: () => Client };

/** Sobe o cluster no beforeAll, aplica o esquema como superusuário e encerra tudo no afterAll. */
export function prepararEsquemaDescartavel(prefixo: string): EsquemaDescartavel {
  let temporario = '';
  let parar: (() => Promise<void>) | undefined;
  let cliente: Client | undefined;

  beforeAll(async () => {
    temporario = await mkdtemp(path.join(process.env.SISDOC_TEST_TEMP ?? os.tmpdir(), `sisdoc-${prefixo}-`));
    const porta = await portaLivre();
    const senha = randomBytes(18).toString('base64url');
    const cluster = await criarClusterPostgres({
      diretorio: path.join(temporario, 'postgres'),
      porta,
      senhaSuperusuario: senha,
    });
    parar = cluster.parar;
    await cluster.administrador.query(`CREATE ROLE ${PAPEL_APLICATIVO} LOGIN`);
    await cluster.administrador.query('CREATE DATABASE sisdoc_esquema');
    await cluster.administrador.end();
    cliente = new Client({
      host: '127.0.0.1',
      port: porta,
      database: 'sisdoc_esquema',
      user: 'postgres',
      password: senha,
    });
    await cliente.connect();
    await cliente.query('BEGIN');
    await aplicarEsquema(cliente, PAPEL_APLICATIVO);
    await cliente.query('COMMIT');
  }, 120_000);

  afterAll(async () => {
    await cliente?.end();
    await parar?.();
    if (temporario) await rm(temporario, { recursive: true, force: true });
  });

  return {
    cliente: () => {
      if (!cliente) throw new Error('O banco descartável ainda não foi criado (beforeAll).');
      return cliente;
    },
  };
}

/** Executa `acao` numa transação desfeita no fim: cada caso começa do banco vazio. */
export async function emTransacaoDesfeita<T>(cliente: Client, acao: () => Promise<T>): Promise<T> {
  await cliente.query('BEGIN');
  try {
    return await acao();
  } finally {
    await cliente.query('ROLLBACK');
  }
}

/** Espera que o comando falhe e desfaz só ele (ponto de salvamento), para o caso seguir na mesma transação. */
export async function falha(cliente: Client, sql: string, valores: unknown[] = []): Promise<string> {
  await cliente.query('SAVEPOINT tentativa');
  try {
    await cliente.query(sql, valores);
  } catch (erro) {
    await cliente.query('ROLLBACK TO SAVEPOINT tentativa');
    return erro instanceof Error ? erro.message : String(erro);
  }
  await cliente.query('RELEASE SAVEPOINT tentativa');
  throw new Error(`O comando deveria ter falhado: ${sql.trim().split('\n')[0]}`);
}

/** Pessoa, matrícula e vínculo sintéticos mínimos; devolve a matrícula. */
export async function inserirVinculoSintetico(
  cliente: Client,
  matricula: string,
  numeroVinculo = 1,
  extras: Record<string, unknown> = {},
): Promise<string> {
  const pessoa = await cliente.query<{ id: string }>(
    `INSERT INTO nucleo.pessoa (cpf_cifrado, cpf_hash, nome, nome_busca, data_nascimento)
     VALUES ('\\x01', $1, 'PESSOA FICTICIA', 'pessoa ficticia', '1980-01-01') RETURNING id`,
    [randomBytes(32)],
  );
  await cliente.query('INSERT INTO nucleo.matricula (matricula, pessoa_id) VALUES ($1, $2)', [
    matricula,
    pessoa.rows[0].id,
  ]);
  const colunas = Object.keys(extras);
  const parametros = colunas.map((_, indice) => `$${indice + 4}`);
  await cliente.query(
    `INSERT INTO nucleo.vinculo (matricula, numero_vinculo, pessoa_id, situacao, regime_juridico, data_admissao,
       cargo_codigo, cargo_descricao${colunas.map((coluna) => `, ${coluna}`).join('')})
     VALUES ($1, $2, $3, 'ATIVO', 'ESTATUTARIO', '2000-01-01', 'C1', 'CARGO FICTICIO'${parametros
       .map((item) => `, ${item}`)
       .join('')})`,
    [matricula, numeroVinculo, pessoa.rows[0].id, ...Object.values(extras)],
  );
  return matricula;
}
