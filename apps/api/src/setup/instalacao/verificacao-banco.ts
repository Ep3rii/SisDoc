import { randomBytes } from 'node:crypto';
import { Client } from 'pg';
import { ErroInstalacao } from './erro-instalacao';
import type { OpcoesInstalacaoValidadas } from './opcoes-instalacao';

async function verificarVersaoEEscuta(cliente: Client): Promise<void> {
  const versao = await cliente.query<{ server_version_num: string }>('SHOW server_version_num');
  if (Math.floor(Number(versao.rows[0].server_version_num) / 10000) !== 16) {
    throw new ErroInstalacao('A instalação exige PostgreSQL 16.');
  }
  const endereco = await cliente.query<{ listen_addresses: string }>('SHOW listen_addresses');
  const enderecos = endereco.rows[0].listen_addresses.split(',').map((item) => item.trim().replaceAll("'", ''));
  if (enderecos.length === 0 || enderecos.some((item) => !['127.0.0.1', '::1', 'localhost'].includes(item))) {
    throw new ErroInstalacao('O PostgreSQL deve escutar somente em loopback.');
  }
}

async function verificarDonoDoBanco(cliente: Client, opcoes: OpcoesInstalacaoValidadas): Promise<void> {
  const dono = await cliente.query<{ dono: string; atual: string }>(
    'SELECT pg_get_userbyid(datdba) AS dono, current_user AS atual FROM pg_database WHERE datname = current_database()',
  );
  if (dono.rows[0].dono !== dono.rows[0].atual || dono.rows[0].atual !== opcoes.banco.migrador) {
    throw new ErroInstalacao('A credencial do papel proprietário deve ser dona do banco vazio.');
  }
}

async function verificarPapelAplicativo(cliente: Client, opcoes: OpcoesInstalacaoValidadas): Promise<void> {
  const papel = await cliente.query<{
    rolcanlogin: boolean;
    rolsuper: boolean;
    rolcreatedb: boolean;
    rolcreaterole: boolean;
    rolreplication: boolean;
    rolbypassrls: boolean;
    membro: boolean;
    dono: boolean;
  }>(
    `SELECT r.rolcanlogin, r.rolsuper, r.rolcreatedb, r.rolcreaterole, r.rolreplication, r.rolbypassrls,
            EXISTS (SELECT 1 FROM pg_auth_members m WHERE m.member = r.oid) AS membro,
            EXISTS (SELECT 1 FROM pg_database d WHERE d.datname = current_database() AND d.datdba = r.oid) AS dono
       FROM pg_roles r WHERE r.rolname = $1`,
    [opcoes.banco.usuario],
  );
  const app = papel.rows[0];
  if (
    !app ||
    !app.rolcanlogin ||
    app.rolsuper ||
    app.rolcreatedb ||
    app.rolcreaterole ||
    app.rolreplication ||
    app.rolbypassrls ||
    app.membro ||
    app.dono
  ) {
    throw new ErroInstalacao(
      'A conta do aplicativo deve existir, permitir login e não ter privilégios administrativos ou associações a outros papéis.',
    );
  }
}

async function verificarBancoVazio(cliente: Client): Promise<void> {
  const vazios = await cliente.query<{ vazio: boolean }>(
    `SELECT NOT EXISTS (
       SELECT 1 FROM pg_namespace n
       WHERE n.nspname NOT LIKE 'pg\\_%' ESCAPE '\\'
         AND n.nspname NOT IN ('information_schema', 'public')
     ) AND NOT EXISTS (
       SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public'
     ) AND NOT EXISTS (
       SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public'
     ) AND NOT EXISTS (
       SELECT 1 FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace WHERE n.nspname = 'public'
     ) AS vazio`,
  );
  if (!vazios.rows[0].vazio) {
    throw new ErroInstalacao('O banco escolhido não está vazio; nenhuma estrutura será alterada.');
  }
}

export async function verificarBanco(cliente: Client, opcoes: OpcoesInstalacaoValidadas): Promise<void> {
  await verificarVersaoEEscuta(cliente);
  await verificarDonoDoBanco(cliente, opcoes);
  await verificarPapelAplicativo(cliente, opcoes);
  await verificarBancoVazio(cliente);
}

export async function conectarAplicativo(opcoes: OpcoesInstalacaoValidadas): Promise<void> {
  const conexao = {
    host: '127.0.0.1',
    port: opcoes.banco.porta,
    database: opcoes.banco.nome,
    user: opcoes.banco.usuario,
    connectionTimeoutMillis: 5000,
  };
  const cliente = new Client({ ...conexao, password: opcoes.banco.senha });
  try {
    await cliente.connect();
    await cliente.query('SELECT 1');
  } catch {
    throw new ErroInstalacao('Não foi possível conectar com a credencial do aplicativo.');
  } finally {
    await cliente.end();
  }
  const senhaIncorreta = new Client({ ...conexao, password: randomBytes(32).toString('hex') });
  try {
    await senhaIncorreta.connect();
    throw new ErroInstalacao('O PostgreSQL aceitou uma senha incorreta; configure autenticação por senha em loopback.');
  } catch (erro) {
    if (erro instanceof ErroInstalacao) throw erro;
    if (!(erro instanceof Error) || !('code' in erro) || erro.code !== '28P01') {
      throw new ErroInstalacao('Não foi possível verificar a autenticação por senha do PostgreSQL.');
    }
  } finally {
    await senhaIncorreta.end();
  }
}
