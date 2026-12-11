// Ciclo do ambiente descartável da importação única (spec 000-baseline, US4): cluster PostgreSQL, SisDoc instalado
// do zero, a conexão do migrador e a aplicação em loopback; o encerramento desfaz tudo na ordem inversa.
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { Configuracao } from '@sisdoc/contratos';
import { Client, Pool } from 'pg';
import { criarAplicacao } from '../../apps/api/dist/aplicacao.js';
import { carregarConfiguracao } from '../../apps/api/dist/configuracao.js';
import { ProtetorDados } from '../../apps/api/dist/seguranca/protecao-dados.js';
import { instalar } from '../../apps/api/dist/setup/instalador.js';
import { contaServicoTeste, origemTeste, pastaInstalacaoTeste } from './ambiente-servico';
import { criarClusterPostgres, criarPapeisEBanco, portaLivre } from './banco-descartavel';
import { limiteTempo } from './tempo.js';

const senhaMigrador = 'MigracaoImportFicticia!12345';
const senhaAplicativo = 'AplicativoImportFicticio!12345';
const senhaSuperusuario = 'SuperusuarioImportFicticio!12345';

export type Sessao = { cookie: string; csrf: string };

/** Estado do ambiente, preenchido aos poucos no beforeAll: o afterAll desfaz só o que chegou a ser criado. */
export type EstadoImportacao = {
  temporario: string;
  raiz: string;
  pararPostgres?: () => Promise<void>;
  administradorBanco?: Client;
  migrador?: Client;
  poolAplicativo?: Pool;
  app?: Awaited<ReturnType<typeof criarAplicacao>>;
  config: Configuracao;
  protetor: ProtetorDados;
  portaHttps: number;
  usuarios: Map<string, { id: string; sessao: Sessao }>;
};

export function novoEstadoImportacao(): EstadoImportacao {
  return { temporario: '', raiz: '', portaHttps: 0, usuarios: new Map() } as EstadoImportacao;
}

/** Pastas, portas, lista de senhas e o cluster com os papéis e o banco; devolve a porta do banco e a lista. */
async function prepararCluster(estado: EstadoImportacao): Promise<{ portaBanco: number; listaSenhas: string }> {
  const temporarios = process.env.SISDOC_TEST_TEMP ?? os.tmpdir();
  estado.temporario = await mkdtemp(path.join(temporarios, 'sisdoc-importacao-'));
  estado.raiz = path.join(await pastaInstalacaoTeste(estado.temporario), `SisDocVerificacao-${randomUUID()}`);
  const portaBanco = await portaLivre();
  estado.portaHttps = await portaLivre();
  const listaSenhas = path.join(estado.temporario, 'senhas.txt');
  await writeFile(listaSenhas, 'SenhaComumFicticia!12345\n');
  const cluster = await criarClusterPostgres({
    diretorio: path.join(estado.temporario, 'postgres'),
    porta: portaBanco,
    senhaSuperusuario,
  });
  estado.administradorBanco = cluster.administrador;
  estado.pararPostgres = cluster.parar;
  await criarPapeisEBanco(cluster.administrador, {
    migrador: 'sisdoc_migrador',
    aplicativo: 'sisdoc_aplicativo',
    banco: 'sisdoc_importacao',
    senhaMigrador,
    senhaAplicativo,
  });
  return { portaBanco, listaSenhas };
}

async function instalarSisdoc(estado: EstadoImportacao, portaBanco: number, listaSenhas: string): Promise<void> {
  await instalar({
    raiz: estado.raiz,
    porta: estado.portaHttps,
    banco: {
      porta: portaBanco,
      nome: 'sisdoc_importacao',
      migrador: 'sisdoc_migrador',
      senhaMigrador,
      usuario: 'sisdoc_aplicativo',
      senha: senhaAplicativo,
    },
    origemPublica: origemTeste,
    contaServico: contaServicoTeste,
    listaSenhas,
    processos: { mascaras: ['####/####'] },
    administrador: {
      matricula: 'ADMIN-IMPORT-FICTICIO',
      nome: 'Operador Fictício',
      senha: 'AdministradorImportFicticio!12345',
    },
  });
}

/** Configuração instalada, conexão do migrador, pool da aplicação e a API ouvindo em loopback. */
async function conectarEIniciar(estado: EstadoImportacao, portaBanco: number): Promise<void> {
  estado.config = await carregarConfiguracao(path.join(estado.raiz, 'config', 'aplicacao.json'));
  const { config } = estado;
  estado.protetor = new ProtetorDados(config.chaves);
  estado.migrador = new Client({
    host: '127.0.0.1',
    port: portaBanco,
    database: 'sisdoc_importacao',
    user: 'sisdoc_migrador',
    password: senhaMigrador,
  });
  await estado.migrador.connect();
  const poolAplicativo = new Pool({
    host: config.banco.host,
    port: config.banco.porta,
    database: config.banco.nome,
    user: config.banco.usuario,
    password: config.banco.senha,
    max: 10,
    connectionTimeoutMillis: limiteTempo(5000),
  });
  estado.poolAplicativo = poolAplicativo;
  // Como no serviço (main.ts): conexão ociosa encerrada pelo PostgreSQL ao parar o cluster não derruba o processo.
  poolAplicativo.on('error', () => {});
  estado.app = await criarAplicacao(config, poolAplicativo);
  await estado.app.listen(estado.portaHttps, '127.0.0.1');
}

/** Sobe o ambiente inteiro (sem os usuários, que quem chama cria pela API). */
export async function subirAmbienteImportacao(estado: EstadoImportacao): Promise<void> {
  const { portaBanco, listaSenhas } = await prepararCluster(estado);
  await instalarSisdoc(estado, portaBanco, listaSenhas);
  await conectarEIniciar(estado, portaBanco);
}

export async function encerrarAmbienteImportacao(estado: EstadoImportacao): Promise<void> {
  const { app, poolAplicativo, migrador, administradorBanco, pararPostgres, raiz, temporario } = estado;
  if (app) await app.close();
  if (poolAplicativo && !poolAplicativo.ended) await poolAplicativo.end();
  if (migrador) await migrador.end();
  if (administradorBanco) await administradorBanco.end();
  if (pararPostgres) await pararPostgres();
  if (raiz && path.basename(raiz).startsWith('SisDocVerificacao-'))
    await rm(raiz, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  if (temporario && path.basename(temporario).startsWith('sisdoc-importacao-'))
    await rm(temporario, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
