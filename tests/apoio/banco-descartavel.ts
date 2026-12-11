// Cluster PostgreSQL descartável em loopback para todo teste que precisa de um banco próprio, sem depender de um
// PostgreSQL instalado na máquina. Nada aqui toca a Produção.
import net from 'node:net';
import EmbeddedPostgres from 'embedded-postgres';
import type { Client } from 'pg';
import { iniciarPostgres } from './ambiente-servico';

export type ClusterPostgres = { administrador: Client; parar: () => Promise<void> };

export async function portaLivre(): Promise<number> {
  const servidor = net.createServer();
  await new Promise<void>((resolve, reject) => servidor.once('error', reject).listen(0, '127.0.0.1', resolve));
  const endereco = servidor.address();
  if (!endereco || typeof endereco === 'string') throw new Error('Porta temporária indisponível.');
  await new Promise<void>((resolve, reject) => servidor.close((erro) => (erro ? reject(erro) : resolve())));
  return endereco.port;
}

/** Cria e inicia o cluster em `diretorio` e devolve o cliente do superusuário já conectado. */
export async function criarClusterPostgres(opcoes: {
  diretorio: string;
  porta: number;
  senhaSuperusuario: string;
}): Promise<ClusterPostgres> {
  const postgres = new EmbeddedPostgres({
    databaseDir: opcoes.diretorio,
    user: 'postgres',
    password: opcoes.senhaSuperusuario,
    port: opcoes.porta,
    persistent: true,
    authMethod: 'scram-sha-256',
    initdbFlags: ['--encoding=UTF8'],
    postgresFlags: ['-c', 'listen_addresses=127.0.0.1'],
    onLog: () => {},
  });
  await postgres.initialise();
  const parar = await iniciarPostgres(postgres, opcoes.diretorio, opcoes.porta);
  const administrador = postgres.getPgClient();
  try {
    await administrador.connect();
  } catch (erro) {
    // Sem o cliente, quem chamou não recebe `parar`: o cluster é parado aqui para não ficar órfão.
    await parar();
    throw erro;
  }
  return { administrador, parar };
}

/** Papéis de migração e de aplicativo e o banco da suíte, como na Produção (o proprietário não cria bancos). */
export async function criarPapeisEBanco(
  administrador: Client,
  nomes: { migrador: string; aplicativo: string; banco: string; senhaMigrador: string; senhaAplicativo: string },
): Promise<void> {
  await administrador.query(`CREATE ROLE ${nomes.migrador} LOGIN PASSWORD '${nomes.senhaMigrador}'`);
  await administrador.query(`CREATE ROLE ${nomes.aplicativo} LOGIN PASSWORD '${nomes.senhaAplicativo}'`);
  await administrador.query(`CREATE DATABASE ${nomes.banco} OWNER ${nomes.migrador}`);
}
