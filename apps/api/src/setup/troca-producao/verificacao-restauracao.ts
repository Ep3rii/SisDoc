import { execFile as execFileCallback } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { copyFile, mkdir, rm, writeFile } from 'node:fs/promises';
import net from 'node:net';
import path from 'node:path';
import { promisify } from 'node:util';
import { Client } from 'pg';
import { identificadorSql } from '../identificador-sql';
import { compararContagens, contarLinhas } from './contagem-linhas';
import { ErroRecriacao } from './erro-recriacao';
import type { FerramentasPg } from './ferramentas-pg';

const execFile = promisify(execFileCallback);
const windows = process.platform === 'win32';

/** Cluster PostgreSQL temporário, só em loopback, dentro da pasta da operação. */
interface ClusterTemporario {
  raizCluster: string;
  dados: string;
  senha: string;
  arquivoSenha: string;
  prefixo: string[];
  porta: number;
}

async function portaLivre(): Promise<number> {
  return new Promise((resolve, reject) => {
    const servidor = net.createServer();
    servidor.once('error', reject);
    servidor.listen(0, '127.0.0.1', () => {
      const endereco = servidor.address();
      servidor.close(() =>
        endereco && typeof endereco === 'object' ? resolve(endereco.port) : reject(new Error('porta')),
      );
    });
  });
}

async function prepararCluster(pasta: string): Promise<ClusterTemporario> {
  const raizCluster = path.join(pasta, 'verificacao-restauracao');
  const dados = path.join(raizCluster, 'dados');
  await mkdir(raizCluster, { mode: 0o700 });
  const senha = randomBytes(24).toString('hex');
  const arquivoSenha = path.join(raizCluster, 'senha.txt');
  await writeFile(arquivoSenha, senha, { mode: 0o600 });
  // Como root no Linux, initdb e pg_ctl precisam de outra conta: usa a conta postgres do pacote.
  const prefixo = !windows && process.getuid?.() === 0 ? ['runuser', '-u', 'postgres', '--'] : [];
  if (prefixo.length) await execFile('chown', ['-R', 'postgres:postgres', raizCluster]);
  const porta = await portaLivre();
  return { raizCluster, dados, senha, arquivoSenha, prefixo, porta };
}

async function inicializarCluster(pg: FerramentasPg, cluster: ClusterTemporario): Promise<void> {
  await pg.executar(
    'initdb',
    [
      '-D',
      cluster.dados,
      '-U',
      'postgres',
      `--pwfile=${cluster.arquivoSenha}`,
      '-A',
      'scram-sha-256',
      '-E',
      'UTF8',
      '--locale=C',
      '--no-instructions',
    ],
    undefined,
    cluster.prefixo,
  );
  await rm(cluster.arquivoSenha, { force: true });
}

async function subirCluster(pg: FerramentasPg, cluster: ClusterTemporario): Promise<void> {
  await pg.controlar(
    [
      '-D',
      cluster.dados,
      '-w',
      '-t',
      '60',
      '-l',
      path.join(cluster.raizCluster, 'postgres.log'),
      // Só TCP em loopback: sem socket Unix (o diretório padrão dos pacotes pode não ser gravável).
      '-o',
      `-p ${cluster.porta} -c listen_addresses=127.0.0.1${windows ? '' : " -c unix_socket_directories=''"}`,
      'start',
    ],
    cluster.prefixo,
  );
}

async function criarBancoDeRestauracao(cluster: ClusterTemporario, nomeBanco: string, papeis: string[]): Promise<void> {
  const administrador = new Client({
    host: '127.0.0.1',
    port: cluster.porta,
    database: 'postgres',
    user: 'postgres',
    password: cluster.senha,
  });
  await administrador.connect();
  try {
    for (const papel of new Set(papeis)) await administrador.query(`CREATE ROLE ${identificadorSql(papel)} NOLOGIN`);
    await administrador.query(`CREATE DATABASE ${identificadorSql(nomeBanco)} OWNER ${identificadorSql(papeis[0])}`);
  } finally {
    await administrador.end();
  }
}

async function restaurarNoCluster(
  pg: FerramentasPg,
  cluster: ClusterTemporario,
  nomeBanco: string,
  dump: string,
): Promise<void> {
  await pg.executar(
    'pg_restore',
    [
      '-h',
      '127.0.0.1',
      '-p',
      String(cluster.porta),
      '-U',
      'postgres',
      '-d',
      nomeBanco,
      '--single-transaction',
      '--exit-on-error',
      dump,
    ],
    cluster.senha,
  );
}

async function conferirRestauracao(
  cluster: ClusterTemporario,
  nomeBanco: string,
  esperado: Map<string, number>,
): Promise<void> {
  const restaurado = new Client({
    host: '127.0.0.1',
    port: cluster.porta,
    database: nomeBanco,
    user: 'postgres',
    password: cluster.senha,
  });
  await restaurado.connect();
  try {
    const divergente = compararContagens(esperado, await contarLinhas(restaurado));
    if (divergente) throw new ErroRecriacao(`A restauração de teste divergiu do banco na tabela ${divergente}.`);
  } finally {
    await restaurado.end();
  }
}

/**
 * Restaura o dump num cluster PostgreSQL temporário (porta livre, só loopback, dentro da pasta da operação)
 * e compara a contagem de linhas de cada tabela com a do banco de origem. O cluster é apagado em seguida.
 */
export async function verificarRestauracao(
  pg: FerramentasPg,
  dump: string,
  pasta: string,
  nomeBanco: string,
  papeis: string[],
  esperado: Map<string, number>,
): Promise<void> {
  const cluster = await prepararCluster(pasta);
  let iniciado = false;
  try {
    await inicializarCluster(pg, cluster);
    iniciado = true;
    await subirCluster(pg, cluster);
    await criarBancoDeRestauracao(cluster, nomeBanco, papeis);
    await restaurarNoCluster(pg, cluster, nomeBanco, dump);
    await conferirRestauracao(cluster, nomeBanco, esperado);
  } catch (erro) {
    // Mantém o log do servidor temporário para diagnóstico (pasta só do administrador).
    await copyFile(path.join(cluster.raizCluster, 'postgres.log'), path.join(pasta, 'verificacao-postgres.log')).catch(
      () => undefined,
    );
    throw erro;
  } finally {
    if (iniciado)
      await pg.controlar(['-D', cluster.dados, '-m', 'fast', '-w', 'stop'], cluster.prefixo).catch(() => undefined);
    await rm(cluster.raizCluster, { recursive: true, force: true });
  }
}
