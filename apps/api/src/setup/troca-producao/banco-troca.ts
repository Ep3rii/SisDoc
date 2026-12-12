import { readFile } from 'node:fs/promises';
import type { Client } from 'pg';
import { ARQUIVO_ESQUEMA } from '../../esquema/esquema';
import { identificadorSql } from '../identificador-sql';
import { ErroRecriacao } from './erro-recriacao';

/** Remove todos os esquemas do proprietário (e seus objetos); o banco, o dono e os privilégios dele ficam. */
export async function esvaziarBanco(cliente: Client): Promise<void> {
  await cliente.query('BEGIN');
  try {
    await cliente.query("SET LOCAL lock_timeout = '30s'");
    const esquemas = await cliente.query<{ nome: string }>(`
      SELECT nspname AS nome FROM pg_namespace
       WHERE nspowner = (SELECT oid FROM pg_roles WHERE rolname = current_user)
         AND nspname NOT LIKE 'pg\\_%' ESCAPE '\\' AND nspname NOT IN ('information_schema', 'public')`);
    for (const { nome } of esquemas.rows) await cliente.query(`DROP SCHEMA ${identificadorSql(nome)} CASCADE`);
    await cliente.query('COMMIT');
  } catch (erro) {
    await cliente.query('ROLLBACK').catch(() => undefined);
    throw erro;
  }
  const vazio = await cliente.query<{ vazio: boolean }>(`
    SELECT NOT EXISTS (
      SELECT 1 FROM pg_namespace n WHERE n.nspname NOT LIKE 'pg\\_%' ESCAPE '\\' AND n.nspname NOT IN ('information_schema', 'public')
    ) AND NOT EXISTS (
      SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public'
    ) AND NOT EXISTS (
      SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public'
    ) AS vazio`);
  if (!vazio.rows[0].vazio)
    throw new ErroRecriacao('O banco ainda tem esquemas ou objetos de outro dono; nada mais foi alterado.');
}

/** Tabelas declaradas no esquema consolidado; a verificação final exige exatamente estas. */
async function tabelasDoEsquema(): Promise<Set<string>> {
  const texto = await readFile(ARQUIVO_ESQUEMA, 'utf8');
  return new Set(
    [...texto.matchAll(/^CREATE (?:UNLOGGED )?TABLE (\w+)\.(\w+) \(/gm)].map((item) => `${item[1]}.${item[2]}`),
  );
}

/** Passo 9: o banco novo começa sem servidores, com todos os usuários exportados e a estrutura do esquema. */
export async function conferirBancoNovo(cliente: Client, totalUsuarios: number): Promise<void> {
  const pessoas = Number((await cliente.query<{ n: string }>('SELECT count(*) AS n FROM nucleo.pessoa')).rows[0].n);
  const usuarios = Number(
    (await cliente.query<{ n: string }>('SELECT count(*) AS n FROM seguranca.usuario')).rows[0].n,
  );
  const esperadas = await tabelasDoEsquema();
  const existentes = new Set(
    (
      await cliente.query<{ nome: string }>(
        `
          SELECT n.nspname || '.' || c.relname AS nome FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
           WHERE c.relkind IN ('r', 'p') AND n.nspname = ANY($1::text[])
             AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = c.oid AND d.deptype = 'e')`,
        [[...new Set([...esperadas].map((nome) => nome.split('.')[0]))]],
      )
    ).rows.map((linha) => linha.nome),
  );
  const diferenca = [...esperadas]
    .filter((nome) => !existentes.has(nome))
    .concat([...existentes].filter((nome) => !esperadas.has(nome)));
  if (pessoas !== 0) throw new ErroRecriacao('O banco novo deveria começar sem servidores.');
  if (usuarios !== totalUsuarios) throw new ErroRecriacao('O banco novo não tem todos os usuários exportados.');
  if (diferenca.length)
    throw new ErroRecriacao(`A estrutura não confere com o esquema: ${diferenca.slice(0, 5).join(', ')}.`);
}
