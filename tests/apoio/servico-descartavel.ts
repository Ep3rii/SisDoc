// Instalação descartável do SisDoc (PostgreSQL temporário + API em loopback) para suítes de API pequenas.
// Mesmo roteiro das suítes de emissão e de DTC (tests/apoio/suite-emissao.ts e suite-dtc.ts), reunido aqui.
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import type { IncomingHttpHeaders } from 'node:http';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { respostaSessaoSchema, type Configuracao } from '@sisdoc/contratos';
import EmbeddedPostgres from 'embedded-postgres';
import { Client, Pool } from 'pg';
import { criarAplicacao } from '../../apps/api/dist/aplicacao.js';
import { carregarConfiguracao } from '../../apps/api/dist/configuracao.js';
import { ProtetorDados } from '../../apps/api/dist/seguranca/protecao-dados.js';
import { gerarHashSenha } from '../../apps/api/dist/seguranca/senhas.js';
import { instalar } from '../../apps/api/dist/setup/instalador.js';
import { expect } from 'vitest';
import { contaServicoTeste, iniciarPostgres, origemTeste, pastaInstalacaoTeste } from './ambiente-servico';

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

async function portaLivre(): Promise<number> {
  const servidor = net.createServer();
  await new Promise<void>((resolve, reject) => servidor.once('error', reject).listen(0, '127.0.0.1', resolve));
  const endereco = servidor.address();
  if (!endereco || typeof endereco === 'string') throw new Error('Porta temporária indisponível.');
  await new Promise<void>((resolve, reject) => servidor.close((erro) => (erro ? reject(erro) : resolve())));
  return endereco.port;
}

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

/** Instala o SisDoc em pasta e banco temporários; o worker de PDF fica desligado. */
export async function iniciarServicoDescartavel(
  prefixo: string,
  opcoes: OpcoesServicoDescartavel = {},
): Promise<ServicoDescartavel> {
  const temporarios = process.env.SISDOC_TEST_TEMP ?? os.tmpdir();
  // eslint-disable-next-line no-control-regex -- o PostgreSQL embutido exige caminho ASCII; a faixa \x00-\x7f é intencional
  if (!path.isAbsolute(temporarios) || /[^\x00-\x7f]/.test(temporarios)) {
    throw new Error(
      'Defina SISDOC_TEST_TEMP com um diretório local absoluto ASCII ou com caminho curto 8.3 existente.',
    );
  }
  const temporario = await mkdtemp(path.join(temporarios, `sisdoc-${prefixo}-`));
  const raiz = path.join(await pastaInstalacaoTeste(temporario), `SisDocVerificacao-${randomUUID()}`);
  const portaBanco = await portaLivre();
  const portaHttp = await portaLivre();
  const senhaMigrador = 'MigradorDescartavelFicticio!12345';
  const senhaAplicativo = 'AplicativoDescartavelFicticio!12345';
  const senhaUsuarios = 'UsuarioDescartavelFicticio!12345';
  const nomeBanco = `sisdoc_${prefixo.replace(/[^a-z0-9]/g, '_')}`;
  const listaSenhas = path.join(temporario, 'senhas.txt');
  await writeFile(listaSenhas, 'SenhaComumFicticia!12345\n');
  const postgres = new EmbeddedPostgres({
    databaseDir: path.join(temporario, 'postgres'),
    user: 'postgres',
    password: 'SuperusuarioDescartavelFicticio!12345',
    port: portaBanco,
    persistent: true,
    authMethod: 'scram-sha-256',
    initdbFlags: ['--encoding=UTF8'],
    postgresFlags: ['-c', 'listen_addresses=127.0.0.1'],
    onLog: () => {},
  });
  await postgres.initialise();
  const pararPostgres = await iniciarPostgres(postgres, path.join(temporario, 'postgres'), portaBanco);
  const administradorBanco = postgres.getPgClient();
  await administradorBanco.connect();
  await administradorBanco.query(`CREATE ROLE sisdoc_migrador LOGIN PASSWORD '${senhaMigrador}'`);
  await administradorBanco.query(`CREATE ROLE sisdoc_aplicativo LOGIN PASSWORD '${senhaAplicativo}'`);
  await administradorBanco.query(`CREATE DATABASE ${nomeBanco} OWNER sisdoc_migrador`);
  await instalar({
    raiz,
    porta: portaHttp,
    banco: {
      porta: portaBanco,
      nome: nomeBanco,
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
      matricula: `ADMIN-${prefixo.toUpperCase()}-FICTICIO`,
      nome: 'Operador Fictício',
      senha: 'AdministradorDescartavel!12345',
    },
  });
  const config: Configuracao = await carregarConfiguracao(path.join(raiz, 'config', 'aplicacao.json'));
  const protetor = new ProtetorDados(config.chaves);
  const banco = new Client({
    host: '127.0.0.1',
    port: portaBanco,
    database: nomeBanco,
    user: 'sisdoc_migrador',
    password: senhaMigrador,
  });
  await banco.connect();
  const conectar = async (conta: 'migrador' | 'aplicativo') => {
    const conexao = new Client({
      host: '127.0.0.1',
      port: portaBanco,
      database: nomeBanco,
      user: conta === 'migrador' ? 'sisdoc_migrador' : config.banco.usuario,
      password: conta === 'migrador' ? senhaMigrador : config.banco.senha,
    });
    await conexao.connect();
    return conexao;
  };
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
  await app.listen(portaHttp, '127.0.0.1');

  const requisitar = (pedido: PedidoTeste): Promise<RespostaTeste> => {
    const conteudo = pedido.corpo === undefined ? undefined : JSON.stringify(pedido.corpo);
    const cookie = pedido.sessao?.cookie ?? pedido.cookie;
    return new Promise((resolve, reject) => {
      const requisicao = http.request(
        {
          host: '127.0.0.1',
          port: portaHttp,
          path: `${pedido.web ? '/' : '/api/v1/'}${pedido.rota}`,
          method: pedido.metodo,
          agent: false,
          timeout: opcoes.tempoLimite ?? 20000,
          headers: {
            Origin: origemTeste,
            ...(conteudo === undefined ? {} : { 'Content-Type': 'application/json' }),
            ...(cookie ? { Cookie: cookie } : {}),
            ...(pedido.sessao ? { 'X-CSRF-Token': pedido.sessao.csrf } : {}),
            ...(pedido.provaFonte === undefined ? {} : { 'X-Sisdoc-Fonte-Dof': pedido.provaFonte }),
            ...(pedido.chave === undefined ? {} : { 'Idempotency-Key': pedido.chave }),
          },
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
  };

  const criarUsuario = async (chave: string, papel: 'analista' | 'coordenador' | 'admin') => {
    const id = randomUUID();
    const matricula = `${prefixo.toUpperCase()}-${chave.toUpperCase()}`;
    await banco.query(
      `
      INSERT INTO seguranca.usuario (id, matricula, nome, senha_hash, papel, troca_senha_obrigatoria)
      VALUES ($1, $2, $3, $4, $5, false)
    `,
      [id, matricula, `Operador sintético ${chave}`, await gerarHashSenha(senhaUsuarios), papel],
    );
    const login = await requisitar({ metodo: 'POST', rota: 'auth/login', corpo: { matricula, senha: senhaUsuarios } });
    expect(login.status, login.corpo).toBe(200);
    const cookie = login.headers['set-cookie']?.[0].split(';')[0];
    if (!cookie) throw new Error('Cookie sintético ausente.');
    return { id, sessao: { cookie, csrf: respostaSessaoSchema.parse(JSON.parse(login.corpo)).csrf } };
  };

  const encerrar = async () => {
    if (workerAnterior === undefined) delete process.env.SISDOC_WORKER_PDF;
    else process.env.SISDOC_WORKER_PDF = workerAnterior;
    await app.close();
    if (!pool.ended) await pool.end();
    await banco.end();
    await administradorBanco.end();
    await pararPostgres();
    if (path.basename(raiz).startsWith('SisDocVerificacao-'))
      await rm(raiz, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    if (path.basename(temporario).startsWith(`sisdoc-${prefixo}-`)) {
      await rm(temporario, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    }
  };
  return { banco, protetor, pool, config, raiz, conectar, requisitar, criarUsuario, encerrar };
}
