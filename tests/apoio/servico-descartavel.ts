// Instalação descartável do SisDoc (PostgreSQL temporário + API em loopback) para suítes de API pequenas.
// Mesmo roteiro das suítes de emissão e de DTC (tests/apoio/suite-emissao.ts e suite-dtc.ts), reunido aqui.
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import type { IncomingHttpHeaders } from 'node:http';
import http from 'node:http';
import path from 'node:path';
import type { Configuracao } from '@sisdoc/contratos';
import { Client, Pool } from 'pg';
import { criarAplicacao } from '../../apps/api/dist/aplicacao.js';
import { carregarConfiguracao } from '../../apps/api/dist/configuracao.js';
import { ProtetorDados } from '../../apps/api/dist/seguranca/protecao-dados.js';
import { instalar } from '../../apps/api/dist/setup/instalador.js';
import { contaServicoTeste, origemTeste, pastaInstalacaoTeste } from './ambiente-servico';
import { criarClusterPostgres, criarPapeisEBanco, portaLivre } from './banco-descartavel';
import { diretorioTemporarioAscii, gravarUsuarioSintetico, sessaoDoLogin } from './instalacao-descartavel';

export type SessaoTeste = { cookie: string; csrf: string };
export type RespostaTeste = { status: number | undefined; corpo: string; bruto: Buffer; headers: IncomingHttpHeaders };
export type PedidoTeste = {
  metodo: 'GET' | 'POST' | 'PATCH';
  rota: string;
  corpo?: unknown;
  sessao?: SessaoTeste;
  /** Cookie sem CSRF, para conferir a recusa de escrita só com o cookie. */
  cookie?: string;
  provaFonte?: string;
  chave?: string;
  /** Rota da web (prefixo "/") em vez da API ("/api/v1/"). */
  web?: boolean;
};

export type ServicoDescartavel = {
  banco: Client;
  protetor: ProtetorDados;
  /** Pool com a conta da aplicação, a mesma que a API usa. */
  pool: Pool;
  config: Configuracao;
  raiz: string;
  /** Nova conexão, já aberta, com a conta do migrador ou da aplicação; quem pede encerra. */
  conectar: (conta: 'migrador' | 'aplicativo') => Promise<Client>;
  requisitar: (pedido: PedidoTeste) => Promise<RespostaTeste>;
  criarUsuario: (
    chave: string,
    papel: 'analista' | 'coordenador' | 'admin',
  ) => Promise<{ id: string; sessao: SessaoTeste }>;
  encerrar: () => Promise<void>;
};

export type OpcoesServicoDescartavel = {
  /** Tempo-limite de cada requisição HTTP, em ms; os PDFs nos máximos pedem mais folga. */
  tempoLimite?: number;
};

const senhaMigrador = 'MigradorDescartavelFicticio!12345';
const senhaAplicativo = 'AplicativoDescartavelFicticio!12345';
const senhaUsuarios = 'UsuarioDescartavelFicticio!12345';

/** Pastas, portas e nome do banco de uma instalação descartável. */
type BaseDescartavel = {
  prefixo: string;
  temporario: string;
  raiz: string;
  portaBanco: number;
  portaHttp: number;
  nomeBanco: string;
  listaSenhas: string;
};

async function prepararBase(prefixo: string): Promise<BaseDescartavel> {
  const temporarios = diretorioTemporarioAscii();
  const temporario = await mkdtemp(path.join(temporarios, `sisdoc-${prefixo}-`));
  const raiz = path.join(await pastaInstalacaoTeste(temporario), `SisDocVerificacao-${randomUUID()}`);
  const portaBanco = await portaLivre();
  const portaHttp = await portaLivre();
  const nomeBanco = `sisdoc_${prefixo.replace(/[^a-z0-9]/g, '_')}`;
  const listaSenhas = path.join(temporario, 'senhas.txt');
  await writeFile(listaSenhas, 'SenhaComumFicticia!12345\n');
  return { prefixo, temporario, raiz, portaBanco, portaHttp, nomeBanco, listaSenhas };
}

/** PostgreSQL embutido com os papéis do migrador e da aplicação e o banco vazio do migrador. */
async function subirPostgres(
  base: BaseDescartavel,
): Promise<{ administradorBanco: Client; pararPostgres: () => Promise<void> }> {
  const cluster = await criarClusterPostgres({
    diretorio: path.join(base.temporario, 'postgres'),
    porta: base.portaBanco,
    senhaSuperusuario: 'SuperusuarioDescartavelFicticio!12345',
  });
  await criarPapeisEBanco(cluster.administrador, {
    migrador: 'sisdoc_migrador',
    aplicativo: 'sisdoc_aplicativo',
    banco: base.nomeBanco,
    senhaMigrador,
    senhaAplicativo,
  });
  return { administradorBanco: cluster.administrador, pararPostgres: cluster.parar };
}

async function instalarSisdoc(base: BaseDescartavel): Promise<void> {
  await instalar({
    raiz: base.raiz,
    porta: base.portaHttp,
    banco: {
      porta: base.portaBanco,
      nome: base.nomeBanco,
      migrador: 'sisdoc_migrador',
      senhaMigrador,
      usuario: 'sisdoc_aplicativo',
      senha: senhaAplicativo,
    },
    origemPublica: origemTeste,
    contaServico: contaServicoTeste,
    listaSenhas: base.listaSenhas,
    processos: { mascaras: ['####/####'] },
    administrador: {
      matricula: `ADMIN-${base.prefixo.toUpperCase()}-FICTICIO`,
      nome: 'Operador Fictício',
      senha: 'AdministradorDescartavel!12345',
    },
  });
}

/** Nova conexão, já aberta, com a conta do migrador ou da aplicação. */
async function conectarComo(
  base: BaseDescartavel,
  config: Configuracao,
  conta: 'migrador' | 'aplicativo',
): Promise<Client> {
  const conexao = new Client({
    host: '127.0.0.1',
    port: base.portaBanco,
    database: base.nomeBanco,
    user: conta === 'migrador' ? 'sisdoc_migrador' : config.banco.usuario,
    password: conta === 'migrador' ? senhaMigrador : config.banco.senha,
  });
  await conexao.connect();
  return conexao;
}

function cabecalhosDoPedido(pedido: PedidoTeste, conteudo: string | undefined): Record<string, string> {
  const cookie = pedido.sessao?.cookie ?? pedido.cookie;
  return {
    Origin: origemTeste,
    ...(conteudo === undefined ? {} : { 'Content-Type': 'application/json' }),
    ...(cookie ? { Cookie: cookie } : {}),
    ...(pedido.sessao ? { 'X-CSRF-Token': pedido.sessao.csrf } : {}),
    ...(pedido.provaFonte === undefined ? {} : { 'X-Sisdoc-Fonte-Dof': pedido.provaFonte }),
    ...(pedido.chave === undefined ? {} : { 'Idempotency-Key': pedido.chave }),
  };
}

function requisitarServicoDescartavel(
  portaHttp: number,
  tempoLimite: number,
  pedido: PedidoTeste,
): Promise<RespostaTeste> {
  const conteudo = pedido.corpo === undefined ? undefined : JSON.stringify(pedido.corpo);
  return new Promise((resolve, reject) => {
    const requisicao = http.request(
      {
        host: '127.0.0.1',
        port: portaHttp,
        path: `${pedido.web ? '/' : '/api/v1/'}${pedido.rota}`,
        method: pedido.metodo,
        agent: false,
        timeout: tempoLimite,
        headers: cabecalhosDoPedido(pedido, conteudo),
      },
      (resposta) => {
        const partes: Buffer[] = [];
        resposta.on('data', (parte: Buffer) => partes.push(parte));
        resposta.on('end', () => {
          const bruto = Buffer.concat(partes);
          resolve({ status: resposta.statusCode, corpo: bruto.toString('utf8'), bruto, headers: resposta.headers });
        });
        resposta.on('error', reject);
      },
    );
    requisicao.once('timeout', () =>
      requisicao.destroy(new Error(`Tempo esgotado em ${pedido.metodo} ${pedido.rota}.`)),
    );
    requisicao.once('error', reject);
    requisicao.end(conteudo);
  });
}

/** Grava o usuário sintético com a senha comum dos testes e entra com ele pela API. */
async function criarUsuarioSintetico(
  banco: Client,
  requisitar: ServicoDescartavel['requisitar'],
  prefixo: string,
  chave: string,
  papel: 'analista' | 'coordenador' | 'admin',
): Promise<{ id: string; sessao: SessaoTeste }> {
  const id = randomUUID();
  const matricula = `${prefixo.toUpperCase()}-${chave.toUpperCase()}`;
  await gravarUsuarioSintetico(banco, { id, matricula, chave, papel, senha: senhaUsuarios });
  const login = await requisitar({ metodo: 'POST', rota: 'auth/login', corpo: { matricula, senha: senhaUsuarios } });
  return { id, sessao: sessaoDoLogin(login.status, login.corpo, login.headers['set-cookie']?.[0].split(';')[0]) };
}

/** API, conexões, PostgreSQL e pastas que o encerramento desfaz, na ordem. */
type RecursosDescartaveis = {
  base: BaseDescartavel;
  app: Awaited<ReturnType<typeof criarAplicacao>>;
  pool: Pool;
  banco: Client;
  administradorBanco: Client;
  pararPostgres: () => Promise<void>;
  workerAnterior: string | undefined;
};

async function encerrarServico(recursos: RecursosDescartaveis): Promise<void> {
  const { base, workerAnterior } = recursos;
  if (workerAnterior === undefined) delete process.env.SISDOC_WORKER_PDF;
  else process.env.SISDOC_WORKER_PDF = workerAnterior;
  await recursos.app.close();
  if (!recursos.pool.ended) await recursos.pool.end();
  await recursos.banco.end();
  await recursos.administradorBanco.end();
  await recursos.pararPostgres();
  if (path.basename(base.raiz).startsWith('SisDocVerificacao-'))
    await rm(base.raiz, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  if (path.basename(base.temporario).startsWith(`sisdoc-${base.prefixo}-`)) {
    await rm(base.temporario, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}

/** Instala o SisDoc em pasta e banco temporários; o worker de PDF fica desligado. */
export async function iniciarServicoDescartavel(
  prefixo: string,
  opcoes: OpcoesServicoDescartavel = {},
): Promise<ServicoDescartavel> {
  const base = await prepararBase(prefixo);
  const { administradorBanco, pararPostgres } = await subirPostgres(base);
  await instalarSisdoc(base);
  const config: Configuracao = await carregarConfiguracao(path.join(base.raiz, 'config', 'aplicacao.json'));
  const protetor = new ProtetorDados(config.chaves);
  const banco = new Client({
    host: '127.0.0.1',
    port: base.portaBanco,
    database: base.nomeBanco,
    user: 'sisdoc_migrador',
    password: senhaMigrador,
  });
  await banco.connect();
  const pool = new Pool({
    host: config.banco.host,
    port: config.banco.porta,
    database: config.banco.nome,
    user: config.banco.usuario,
    password: config.banco.senha,
    max: 10,
  });
  const workerAnterior = process.env.SISDOC_WORKER_PDF;
  process.env.SISDOC_WORKER_PDF = 'desligado';
  const app = await criarAplicacao(config, pool);
  await app.listen(base.portaHttp, '127.0.0.1');
  const requisitar = (pedido: PedidoTeste) =>
    requisitarServicoDescartavel(base.portaHttp, opcoes.tempoLimite ?? 20000, pedido);
  const recursos: RecursosDescartaveis = { base, app, pool, banco, administradorBanco, pararPostgres, workerAnterior };
  return {
    banco,
    protetor,
    pool,
    config,
    raiz: base.raiz,
    conectar: (conta) => conectarComo(base, config, conta),
    requisitar,
    criarUsuario: (chave, papel) => criarUsuarioSintetico(banco, requisitar, prefixo, chave, papel),
    encerrar: () => encerrarServico(recursos),
  };
}
