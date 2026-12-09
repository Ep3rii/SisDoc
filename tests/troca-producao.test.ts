// Ensaio da troca do banco da Produção (spec 000-baseline, US2, T060): banco com o esquema antigo
// e 3 usuários sintéticos, roteiro completo do `recriar-banco` e reversão forçada.
// Exige pg_dump/pg_restore/initdb/pg_ctl do PostgreSQL 16 (SISDOC_PG_BIN ou local padrão); sem eles a suíte é pulada.
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import EmbeddedPostgres from 'embedded-postgres';
import { Client, Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { criarAplicacao } from '../apps/api/dist/aplicacao.js';
import { carregarConfiguracao } from '../apps/api/dist/configuracao.js';
import { gerarHashSenha } from '../apps/api/dist/seguranca/senhas.js';
import {
  aguardarSaude,
  contarLinhas,
  ErroRecriacao,
  esvaziarBanco,
  recriarBanco,
  type OpcoesRecriacao,
} from '../apps/api/dist/setup/recriar-banco.js';
import { contaServicoTeste, iniciarPostgres, origemTeste, pastaInstalacaoTeste } from './apoio/ambiente-servico';

const windows = process.platform === 'win32';
const binariosPg =
  process.env.SISDOC_PG_BIN ?? (windows ? 'C:\\Program Files\\PostgreSQL\\16\\bin' : '/usr/lib/postgresql/16/bin');

function ferramentasPg16(): boolean {
  for (const programa of ['pg_dump', 'pg_restore', 'initdb', 'pg_ctl']) {
    const executavel = path.join(binariosPg, windows ? `${programa}.exe` : programa);
    if (!existsSync(executavel)) return false;
    const versao = spawnSync(executavel, ['--version'], { encoding: 'utf8', windowsHide: true });
    if (versao.status !== 0 || !/\s16\.\d+/.test(versao.stdout)) return false;
  }
  return true;
}

const disponivel = ferramentasPg16();
if (!disponivel)
  console.warn(
    `Ensaio da troca pulado: PostgreSQL 16 (pg_dump, pg_restore, initdb, pg_ctl) não encontrado em ${binariosPg}.`,
  );

const senhaMigrador = 'MigradorTrocaFicticio!12345';
const senhaAplicativo = 'AplicativoTrocaFicticio!12345';
const nomeBanco = 'sisdoc_troca';
const volumeMb = Number(process.env.SISDOC_ENSAIO_VOLUME_MB ?? 0);
const USUARIOS = [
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

async function portaLivre(): Promise<number> {
  const servidor = net.createServer();
  await new Promise<void>((resolve, reject) => servidor.once('error', reject).listen(0, '127.0.0.1', resolve));
  const endereco = servidor.address();
  if (!endereco || typeof endereco === 'string') throw new Error('Porta temporária indisponível.');
  await new Promise<void>((resolve, reject) => servidor.close((erro) => (erro ? reject(erro) : resolve())));
  return endereco.port;
}

function login(porta: number, matricula: string, senha: string): Promise<number | undefined> {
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

describe.skipIf(!disponivel)('troca do banco da Produção (ensaio)', () => {
  let temporario: string;
  let raiz: string;
  let caddyfile: string;
  let listaSenhas: string;
  let portaBanco: number;
  let portaApi: number;
  let postgres: EmbeddedPostgres;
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
      const esquema = (
        await readFile(path.join(import.meta.dirname, 'apoio', 'esquema-antigo-7b55c93c.sql'), 'utf8')
      ).replace(/\r\n/g, '\n');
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
    postgres = new EmbeddedPostgres({
      databaseDir: path.join(temporario, 'postgres'),
      user: 'postgres',
      password: 'SuperusuarioTrocaFicticio!12345',
      port: portaBanco,
      persistent: true,
      authMethod: 'scram-sha-256',
      initdbFlags: ['--encoding=UTF8'],
      postgresFlags: ['-c', 'listen_addresses=127.0.0.1'],
      onLog: () => {},
    });
    await postgres.initialise();
    pararPostgres = await iniciarPostgres(postgres, path.join(temporario, 'postgres'), portaBanco);
    administrador = postgres.getPgClient();
    await administrador.connect();
    // Mesmos privilégios da Produção: o proprietário não cria bancos nem papéis.
    await administrador.query(`CREATE ROLE troca_migrador LOGIN PASSWORD '${senhaMigrador}'`);
    await administrador.query(`CREATE ROLE troca_aplicativo LOGIN PASSWORD '${senhaAplicativo}'`);
    await administrador.query(`CREATE DATABASE ${nomeBanco} OWNER troca_migrador`);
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

  it('roteiro completo: backup verificado, banco novo vazio e os 3 usuários entram com as senhas de antes', async () => {
    await prepararInstalacaoAntiga();
    await servicos.iniciar();
    const inicio = Date.now();
    const execucao = opcoes();
    const resultado = await recriarBanco(execucao);
    const duracaoMs = Date.now() - inicio;
    expect(resultado.situacao, resultado.falha).toBe('concluida');
    expect(duracaoMs).toBeLessThan(30 * 60 * 1000);
    process.stdout.write(
      `Ensaio da troca (volume sintético ${volumeMb} MB): roteiro ${(duracaoMs / 1000).toFixed(1)} s, ` +
        `indisponibilidade ${((resultado.indisponibilidadeMs ?? 0) / 1000).toFixed(1)} s, dump SHA-256 ${resultado.hashDump}.\n`,
    );
    for (const linha of execucao.mensagens) process.stdout.write(`  ${linha}\n`);
    expect(resultado.usuarios).toBe(3);
    // Confirmações digitadas nos passos destrutivos e no login de teste.
    expect(execucao.perguntas.map((texto) => texto.split(':')[0])).toEqual([
      'Passo 4',
      'Passo 5',
      'Passo 6',
      expect.stringContaining('Entre no SisDoc'),
    ]);

    // Backup: dump verificado por restauração completa, guardado na instalação arquivada (e cifrado no Windows).
    const arquivadas = (await readdir(path.dirname(raiz))).filter((nome) =>
      nome.startsWith(`${path.basename(raiz)}-anterior-`),
    );
    expect(arquivadas).toHaveLength(1);
    const pastaOperacao = path.join(
      path.dirname(raiz),
      arquivadas[0],
      'backup',
      path.basename(resultado.pastaOperacao),
    );
    const arquivos = await readdir(pastaOperacao);
    expect(arquivos).toContain('sisdoc.dump');
    if (windows) expect(arquivos).toContain('sisdoc.dump.dpapi');
    expect(arquivos.some((nome) => nome.startsWith('verificacao-restauracao'))).toBe(false);
    const log = await readFile(path.join(pastaOperacao, 'recriar-banco.log'), 'utf8');
    expect(log).toMatch(/Passo 1 concluído: .*SHA-256 [0-9a-f]{64}.*conferidas por restauração temporária/);
    expect(log).toContain('Passo 9 concluído');
    for (const usuario of USUARIOS) {
      expect(log).not.toContain(usuario.matricula);
      expect(log).not.toContain(usuario.nome);
    }
    expect(log).not.toContain(senhaMigrador);
    expect(log).not.toContain(senhaAplicativo);
    expect(
      existsSync(
        path.join(
          raiz,
          'logs',
          `recriar-banco-${path.basename(resultado.pastaOperacao).replace('recriar-banco-', '')}.log`,
        ),
      ),
    ).toBe(true);

    // Banco novo: esquema novo, sem servidores, com os 3 usuários e as senhas de antes.
    await comoMigrador(async (cliente) => {
      expect((await cliente.query('SELECT count(*)::int AS n FROM nucleo.pessoa')).rows[0].n).toBe(0);
      expect((await cliente.query('SELECT count(*)::int AS n FROM seguranca.usuario')).rows[0].n).toBe(3);
      expect((await cliente.query("SELECT to_regclass('importacao.carga') IS NOT NULL AS existe")).rows[0].existe).toBe(
        true,
      );
      expect((await cliente.query("SELECT to_regnamespace('legado') IS NULL AS ausente")).rows[0].ausente).toBe(true);
      // Fatia 3 da 002 (T057): o recriar-banco entrega o esquema novo (B1/B2, contracts/bloqueio-banco.md).
      const gatilho = await cliente.query<{ eventos: string[] }>(`
        SELECT array_agg(event_manipulation::text ORDER BY event_manipulation) AS eventos FROM information_schema.triggers
        WHERE event_object_schema = 'documentos' AND event_object_table = 'documento_cargo_comissionado'
          AND trigger_name = 'cargo_encaminhado'`);
      expect(gatilho.rows[0].eventos).toEqual(['DELETE', 'INSERT', 'UPDATE']);
      const emissao = (
        await cliente.query<{ corpo: string }>(
          "SELECT pg_get_functiondef('documentos.validar_emissao_aprovacao()'::regprocedure) AS corpo",
        )
      ).rows[0].corpo;
      expect(emissao).toContain("u.papel = 'analista' AND u.id = dados.autor");
      expect(emissao).not.toContain("'admin'");
      const encaminhamento = (
        await cliente.query<{ corpo: string }>(
          "SELECT pg_get_functiondef('documentos.validar_encaminhamento_dof()'::regprocedure) AS corpo",
        )
      ).rows[0].corpo;
      expect(encaminhamento).toContain('tipo_documento IS NULL');
      expect(encaminhamento).not.toContain("'admin'");
    });
    for (const usuario of USUARIOS) {
      expect(await login(portaApi, usuario.matricula, usuario.senha), usuario.papel).toBe(200);
    }
    expect(await login(portaApi, USUARIOS[0].matricula, 'SenhaErradaFicticia!99')).toBe(401);
  }, 600000);

  for (const passoFalho of [5, 7]) {
    it(`reverte banco, instalação e Caddyfile quando o roteiro falha depois do passo ${passoFalho}`, async () => {
      await limparRaizes();
      await prepararInstalacaoAntiga();
      const configAntes = await readFile(path.join(raiz, 'config', 'aplicacao.json'), 'utf8');
      const contagensAntes = await comoMigrador((cliente) => contarLinhas(cliente));
      await servicos.iniciar();
      const execucao = opcoes({
        aoConcluirPasso: async (passo) => {
          // Simula um Caddyfile alterado depois do backup, para exercitar a restauração dele.
          if (passo === 3 && passoFalho === 7) await writeFile(caddyfile, 'alterado\n');
          if (passo === passoFalho) throw new ErroRecriacao('Falha forçada pelo ensaio.');
        },
      });
      const inicio = Date.now();
      const resultado = await recriarBanco(execucao);
      process.stdout.write(
        `Ensaio da reversão após o passo ${passoFalho} (volume sintético ${volumeMb} MB): ` +
          `roteiro + reversão ${((Date.now() - inicio) / 1000).toFixed(1)} s, ` +
          `indisponibilidade ${((resultado.indisponibilidadeMs ?? 0) / 1000).toFixed(1)} s.\n`,
      );
      expect(resultado.situacao, resultado.falha).toBe('revertida');
      expect(resultado.falha).toBe('Falha forçada pelo ensaio.');
      expect(execucao.perguntas.at(-1)).toContain('REVERTER');

      // Banco de volta: mesmas tabelas e mesmas contagens do esquema antigo.
      const contagensDepois = await comoMigrador((cliente) => contarLinhas(cliente));
      expect([...contagensDepois.entries()]).toEqual([...contagensAntes.entries()]);
      expect([...contagensDepois.keys()].some((nome) => nome.startsWith('legado.'))).toBe(true);
      // Instalação anterior no lugar; a nova (se chegou a existir) fica separada como "-falha-".
      expect(await readFile(path.join(raiz, 'config', 'aplicacao.json'), 'utf8')).toBe(configAntes);
      const irmas = (await readdir(path.dirname(raiz))).filter((nome) => nome.startsWith(path.basename(raiz)));
      expect(irmas.some((nome) => nome.includes('-anterior-'))).toBe(false);
      expect(irmas.some((nome) => nome.includes('-falha-'))).toBe(passoFalho === 7);
      expect(await readFile(caddyfile, 'utf8')).toContain('reverse_proxy');
      const log = await readFile(
        path.join(raiz, 'backup', path.basename(resultado.pastaOperacao), 'recriar-banco.log'),
        'utf8',
      );
      expect(log).toContain('Reversão concluída');
      expect(log).toContain('7b55c93c');
      // Serviços continuam parados até o código voltar ao commit anterior.
      expect(aplicacao).toBeNull();
    }, 600000);
  }
});
