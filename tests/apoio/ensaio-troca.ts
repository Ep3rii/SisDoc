// Ensaio da troca do banco da Produção (spec 000-baseline, US2, T060): constantes, ferramentas do PostgreSQL 16 e
// a preparação descartável (cluster, instalação antiga com o esquema de 7b55c93c e serviços simulados).
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { Client, Pool } from 'pg';
import { afterAll, beforeAll } from 'vitest';
import { criarAplicacao } from '../../apps/api/dist/aplicacao.js';
import { carregarConfiguracao } from '../../apps/api/dist/configuracao.js';
import { gerarHashSenha } from '../../apps/api/dist/seguranca/senhas.js';
import { aguardarSaude, esvaziarBanco, type OpcoesRecriacao } from '../../apps/api/dist/setup/recriar-banco.js';
import { contaServicoTeste, origemTeste, pastaInstalacaoTeste } from './ambiente-servico';
import { criarClusterPostgres, criarPapeisEBanco, portaLivre } from './banco-descartavel';

export const windows = process.platform === 'win32';
export const binariosPg =
  process.env.SISDOC_PG_BIN ?? (windows ? 'C:\\Program Files\\PostgreSQL\\16\\bin' : '/usr/lib/postgresql/16/bin');

export function ferramentasPg16(): boolean {
  for (const programa of ['pg_dump', 'pg_restore', 'initdb', 'pg_ctl']) {
    const executavel = path.join(binariosPg, windows ? `${programa}.exe` : programa);
    if (!existsSync(executavel)) return false;
    const versao = spawnSync(executavel, ['--version'], { encoding: 'utf8', windowsHide: true });
    if (versao.status !== 0 || !/\s16\.\d+/.test(versao.stdout)) return false;
  }
  return true;
}

export const senhaMigrador = 'MigradorTrocaFicticio!12345';
export const senhaAplicativo = 'AplicativoTrocaFicticio!12345';
export const nomeBanco = 'sisdoc_troca';
export const volumeMb = Number(process.env.SISDOC_ENSAIO_VOLUME_MB ?? 0);
export const USUARIOS = [
  {
    matricula: 'TROCA-ADMIN',
    nome: 'Administrador Fictício da Troca',
    papel: 'admin',
    senha: 'SenhaAdminTrocaFicticia!1',
  },
  {
    matricula: 'TROCA-COORD',
    nome: 'Coordenador Fictício da Troca',
    papel: 'coordenador',
    senha: 'SenhaCoordTrocaFicticia!2',
  },
  {
    matricula: 'TROCA-ANALI',
    nome: 'Analista Fictício da Troca',
    papel: 'analista',
    senha: 'SenhaAnaliTrocaFicticia!3',
  },
] as const;

export function login(porta: number, matricula: string, senha: string): Promise<number | undefined> {
  const corpo = JSON.stringify({ matricula, senha });
  return new Promise((resolve, reject) => {
    const pedido = http.request(
      {
        host: '127.0.0.1',
        port: porta,
        path: '/api/v1/auth/login',
        method: 'POST',
        agent: false,
        timeout: 30000,
        headers: { Origin: origemTeste, 'Content-Type': 'application/json' },
      },
      (resposta) => {
        resposta.resume();
        resposta.on('end', () => resolve(resposta.statusCode));
      },
    );
    pedido.once('error', reject);
    pedido.end(corpo);
  });
}

/** Registra (dentro do describe do ensaio) o beforeAll e o afterAll do cluster e da raiz descartáveis. */
export function prepararEnsaioTroca() {
  let temporario: string;
  let raiz: string;
  let caddyfile: string;
  let listaSenhas: string;
  let portaBanco: number;
  let portaApi: number;
  let pararPostgres: () => Promise<void>;
  let administrador: Client;
  let aplicacao: { app: Awaited<ReturnType<typeof criarAplicacao>>; pool: Pool } | null = null;
  const workerAnterior = process.env.SISDOC_WORKER_PDF;
  const agendadaAnterior = process.env.SISDOC_SINCRONIZACAO_AGENDADA;

  const provisionamento = () => ({
    host: '127.0.0.1',
    porta: portaBanco,
    nome: nomeBanco,
    proprietario: { usuario: 'troca_migrador', senha: senhaMigrador },
    aplicativo: { usuario: 'troca_aplicativo', senha: senhaAplicativo },
  });

  async function comoMigrador<T>(acao: (cliente: Client) => Promise<T>): Promise<T> {
    const cliente = new Client({
      host: '127.0.0.1',
      port: portaBanco,
      database: nomeBanco,
      user: 'troca_migrador',
      password: senhaMigrador,
    });
    await cliente.connect();
    try {
      return await acao(cliente);
    } finally {
      await cliente.end();
    }
  }

  /** Banco e raiz como estão na Produção antes da troca: esquema antigo, 3 usuários, configuração do instalador antigo. */
  async function prepararInstalacaoAntiga(): Promise<void> {
    await comoMigrador(async (cliente) => {
      await esvaziarBanco(cliente);
      await cliente.query(`REVOKE ALL ON DATABASE ${nomeBanco} FROM PUBLIC`);
      await cliente.query(`GRANT CONNECT ON DATABASE ${nomeBanco} TO troca_aplicativo`);
      const esquema = (await readFile(path.join(import.meta.dirname, 'esquema-antigo-7b55c93c.sql'), 'utf8')).replace(
        /\r\n/g,
        '\n',
      );
      await cliente.query('BEGIN');
      await cliente.query(esquema.replaceAll('{{PAPEL_APLICATIVO}}', '"troca_aplicativo"'));
      for (const usuario of USUARIOS) {
        await cliente.query(
          `
          INSERT INTO seguranca.usuario (id, matricula, nome, senha_hash, papel, troca_senha_obrigatoria)
          VALUES ($1, $2, $3, $4, $5, false)`,
          [randomUUID(), usuario.matricula, usuario.nome, await gerarHashSenha(usuario.senha), usuario.papel],
        );
      }
      await cliente.query('COMMIT');
    });
    if (volumeMb > 0) await preencherVolume(volumeMb);
    for (const nome of ['config', 'pdf', 'logs', 'backup']) await mkdir(path.join(raiz, nome), { recursive: true });
    await writeFile(
      path.join(raiz, 'config', 'aplicacao.json'),
      `${JSON.stringify(
        {
          porta: portaApi,
          banco: {
            host: '127.0.0.1',
            porta: portaBanco,
            nome: nomeBanco,
            usuario: 'troca_aplicativo',
            senha: senhaAplicativo,
          },
          chaves: { cifra: Buffer.alloc(32, 1).toString('base64'), hmac: Buffer.alloc(32, 2).toString('base64') },
          seguranca: { listaSenhas },
          processos: { mascaras: ['####/####'] },
          proxy: { origemPublica: origemTeste },
        },
        null,
        2,
      )}\n`,
    );
    await writeFile(caddyfile, 'sisdoc.local {\n\treverse_proxy 127.0.0.1:3443\n}\n');
  }

  /**
   * Volume sintético (SISDOC_ENSAIO_VOLUME_MB) para medir o tempo da troca com um banco do tamanho do real:
   * linhas de 1 KiB de bytes aleatórios (incompressíveis) na tabela da planilha legada do esquema antigo.
   */
  async function preencherVolume(megabytes: number): Promise<void> {
    await comoMigrador(async (cliente) => {
      const lote = randomUUID();
      const usuario = (
        await cliente.query<{ id: string }>("SELECT id FROM seguranca.usuario WHERE papel = 'admin' LIMIT 1")
      ).rows[0].id;
      await cliente.query(
        `
        INSERT INTO legado.planilha_lote (id, origem, hash_arquivo, cabecalhos, linhas, usuario_id)
        VALUES ($1, 'ensaio-sintetico', decode(repeat('ab', 32), 'hex'), '[]'::jsonb, $2, $3)`,
        [lote, megabytes * 1024, usuario],
      );
      for (let inicio = 0; inicio < megabytes * 1024; inicio += 10240) {
        await cliente.query(
          `
          INSERT INTO legado.planilha_linha (id, lote_id, numero, conteudo_cifrado)
          SELECT gen_random_uuid(), $1, n,
                 decode((SELECT string_agg(md5(random()::text || n || i), '') FROM generate_series(1, 64) AS i), 'hex')
            FROM generate_series($2::int + 1, LEAST($2::int + 10240, $3::int)) AS n`,
          [lote, inicio, megabytes * 1024],
        );
      }
    });
  }

  /** Serviços simulados: "SisDoc" é a API real, com a configuração que estiver na raiz. */
  const servicos: OpcoesRecriacao['servicos'] = {
    verificarPresentes: async () => undefined,
    parar: async () => {
      if (!aplicacao) return;
      await aplicacao.app.close();
      if (!aplicacao.pool.ended) await aplicacao.pool.end();
      aplicacao = null;
    },
    iniciar: async () => {
      const config = await carregarConfiguracao(path.join(raiz, 'config', 'aplicacao.json'));
      const pool = new Pool({
        host: config.banco.host,
        port: config.banco.porta,
        database: config.banco.nome,
        user: config.banco.usuario,
        password: config.banco.senha,
        max: 5,
      });
      pool.on('error', () => {});
      const app = await criarAplicacao(config, pool);
      await app.listen(config.porta, '127.0.0.1');
      aplicacao = { app, pool };
    },
  };

  function opcoes(
    extra: Partial<OpcoesRecriacao> = {},
  ): OpcoesRecriacao & { mensagens: string[]; perguntas: string[] } {
    const mensagens: string[] = [];
    const perguntas: string[] = [];
    return {
      raiz,
      caddyfile,
      provisionamento: provisionamento(),
      binariosPg,
      contaServico: contaServicoTeste,
      servicos,
      interacao: {
        confirmar: async (texto, esperado) => {
          perguntas.push(texto);
          return esperado.length > 0;
        },
        informar: (texto) => mensagens.push(`${new Date().toISOString().slice(11, 19)} ${texto}`),
      },
      verificarSaude: async (porta) => aguardarSaude(`http://127.0.0.1:${porta}/api/v1/health`),
      commitAnterior: '7b55c93c',
      mensagens,
      perguntas,
      ...extra,
    };
  }

  async function limparRaizes(): Promise<void> {
    await servicos.parar();
    const pai = path.dirname(raiz);
    for (const nome of await readdir(pai)) {
      if (nome.startsWith(path.basename(raiz))) await rm(path.join(pai, nome), { recursive: true, force: true });
    }
  }

  beforeAll(async () => {
    const temporarios = process.env.SISDOC_TEST_TEMP ?? os.tmpdir();
    process.env.SISDOC_WORKER_PDF = 'desligado';
    process.env.SISDOC_SINCRONIZACAO_AGENDADA = 'desligado';
    temporario = await mkdtemp(path.join(temporarios, 'sisdoc-troca-'));
    raiz = path.join(await pastaInstalacaoTeste(temporario), `SisDocTroca-${randomUUID()}`);
    caddyfile = path.join(temporario, 'Caddyfile');
    listaSenhas = path.join(temporario, 'senhas.txt');
    await writeFile(listaSenhas, 'SenhaComumFicticia!12345\n');
    portaBanco = await portaLivre();
    portaApi = await portaLivre();
    ({ administrador, parar: pararPostgres } = await criarClusterPostgres({
      diretorio: path.join(temporario, 'postgres'),
      porta: portaBanco,
      senhaSuperusuario: 'SuperusuarioTrocaFicticio!12345',
    }));
    // Mesmos privilégios da Produção: o proprietário não cria bancos nem papéis.
    await criarPapeisEBanco(administrador, {
      migrador: 'troca_migrador',
      aplicativo: 'troca_aplicativo',
      banco: nomeBanco,
      senhaMigrador,
      senhaAplicativo,
    });
  }, 120000);

  afterAll(async () => {
    if (workerAnterior === undefined) delete process.env.SISDOC_WORKER_PDF;
    else process.env.SISDOC_WORKER_PDF = workerAnterior;
    if (agendadaAnterior === undefined) delete process.env.SISDOC_SINCRONIZACAO_AGENDADA;
    else process.env.SISDOC_SINCRONIZACAO_AGENDADA = agendadaAnterior;
    if (raiz) await limparRaizes().catch(() => undefined);
    if (administrador) await administrador.end();
    if (pararPostgres) await pararPostgres();
    if (temporario) await rm(temporario, { recursive: true, force: true });
  });
  return {
    comoMigrador,
    prepararInstalacaoAntiga,
    servicos,
    opcoes,
    limparRaizes,
    get raiz() {
      return raiz;
    },
    get caddyfile() {
      return caddyfile;
    },
    get portaApi() {
      return portaApi;
    },
    get aplicacao() {
      return aplicacao;
    },
  };
}
