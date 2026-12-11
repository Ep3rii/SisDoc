import { randomUUID } from 'node:crypto';
import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import EmbeddedPostgres from 'embedded-postgres';
import { Client } from 'pg';
import { afterAll, beforeAll, expect } from 'vitest';
import type { OpcoesInstalacao } from '../../../apps/api/dist/setup/instalador.js';
import { contaServicoTeste, iniciarPostgres, origemTeste, pastaInstalacaoTeste } from '../ambiente-servico';
import { administradorTeste, senhaAdmin, senhaAplicativo, senhaComum, senhaMigrador } from './constantes';
import { portaLivre } from './processos';

/** Recursos descartáveis de um arquivo de teste da fundação; os campos só valem depois do beforeAll. */
export type AmbienteFundacao = {
  temporario: string;
  raiz: string;
  raizAlternativa: string;
  portaBanco: number;
  portaHttps: number;
  opcoes: OpcoesInstalacao;
  administradorBanco: Client | undefined;
  arquivoConfig: string;
};

type RecursosLocais = { pararPostgres?: () => Promise<void> };

/**
 * Registra o beforeAll/afterAll que sobem o PostgreSQL embutido com os papéis e bancos da fundação, sem instalar
 * a base: a instalação é o próprio teste do `npm run setup`.
 * Devolve uma referência: leia os campos dentro dos testes, nunca no corpo do describe.
 */
export function registrarAmbienteFundacao(): AmbienteFundacao {
  const ambiente: AmbienteFundacao = {
    temporario: '',
    raiz: '',
    raizAlternativa: '',
    portaBanco: 0,
    portaHttps: 0,
    opcoes: {} as OpcoesInstalacao,
    administradorBanco: undefined,
    arquivoConfig: '',
  };
  const recursos: RecursosLocais = {};

  beforeAll(async () => {
    await prepararAmbiente(ambiente, recursos);
  });

  afterAll(async () => {
    if (ambiente.administradorBanco) await ambiente.administradorBanco.end();
    if (recursos.pararPostgres) await recursos.pararPostgres();
    for (const destino of [ambiente.raiz, ambiente.raizAlternativa]) {
      if (destino && path.basename(destino).startsWith('SisDocVerificacao-')) {
        await rm(destino, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
      }
    }
    if (ambiente.temporario && path.basename(ambiente.temporario).startsWith('sisdoc-verificacao-')) {
      await rm(ambiente.temporario, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    }
  });

  return ambiente;
}

/** Preenche o ambiente; a parada do PostgreSQL é registrada assim que ele sobe, para o afterAll. */
async function prepararAmbiente(ambiente: AmbienteFundacao, recursos: RecursosLocais): Promise<void> {
  const temporarios = process.env.SISDOC_TEST_TEMP ?? os.tmpdir();
  // eslint-disable-next-line no-control-regex -- o PostgreSQL embutido exige caminho ASCII; a faixa \x00-\x7f é intencional
  if (!path.isAbsolute(temporarios) || /[^\x00-\x7f]/.test(temporarios)) {
    throw new Error(
      'Defina SISDOC_TEST_TEMP com um diretório local absoluto ASCII ou com caminho curto 8.3 existente.',
    );
  }
  const temporario = await mkdtemp(path.join(temporarios, 'sisdoc-verificacao-'));
  ambiente.temporario = temporario;
  const pastaPublica = await pastaInstalacaoTeste(temporario);
  ambiente.raiz = path.join(pastaPublica, `SisDocVerificacao-${randomUUID()}`);
  ambiente.raizAlternativa = path.join(pastaPublica, `SisDocVerificacao-${randomUUID()}`);
  const portaBanco = await portaLivre();
  ambiente.portaBanco = portaBanco;
  ambiente.portaHttps = await portaLivre();
  const listaSenhas = path.join(temporario, 'senhas.txt');
  await Promise.all([writeFile(listaSenhas, `${senhaComum}\n`)]);

  const administradorBanco = await subirPostgres(ambiente, recursos, temporario, portaBanco);
  await criarPapeisEBancos(administradorBanco, portaBanco);
  ambiente.opcoes = {
    raiz: ambiente.raiz,
    porta: ambiente.portaHttps,
    banco: {
      porta: portaBanco,
      nome: 'sisdoc_verificacao',
      migrador: 'sisdoc_migrador',
      senhaMigrador,
      usuario: 'sisdoc_aplicativo',
      senha: senhaAplicativo,
    },
    origemPublica: origemTeste,
    contaServico: contaServicoTeste,
    listaSenhas,
    processos: { mascaras: ['####/####'] },
    administrador: { ...administradorTeste, senha: senhaAdmin },
  };
}

/** Sobe o PostgreSQL embutido, conecta o administrador e confere a pasta de dados e a codificação. */
async function subirPostgres(
  ambiente: AmbienteFundacao,
  recursos: RecursosLocais,
  temporario: string,
  portaBanco: number,
): Promise<Client> {
  const diretorioBanco = path.join(temporario, 'postgres');
  const postgres = new EmbeddedPostgres({
    databaseDir: diretorioBanco,
    user: 'postgres',
    password: 'SuperusuarioFicticio!12345',
    port: portaBanco,
    persistent: true,
    authMethod: 'scram-sha-256',
    initdbFlags: ['--encoding=UTF8'],
    postgresFlags: ['-c', 'listen_addresses=127.0.0.1'],
    onLog: () => {},
  });
  await postgres.initialise();
  recursos.pararPostgres = await iniciarPostgres(postgres, diretorioBanco, portaBanco);
  const administradorBanco = postgres.getPgClient();
  ambiente.administradorBanco = administradorBanco;
  await administradorBanco.connect();
  const diretorio = await administradorBanco.query<{ data_directory: string }>('SHOW data_directory');
  expect((await realpath(diretorio.rows[0].data_directory)).toLowerCase()).toBe(
    (await realpath(diretorioBanco)).toLowerCase(),
  );
  const codificacao = await administradorBanco.query<{ server_encoding: string }>('SHOW server_encoding');
  expect(codificacao.rows[0].server_encoding).toBe('UTF8');
  return administradorBanco;
}

/** Cria os papéis da instalação, o banco de verificação e o banco ocupado por uma tabela preexistente. */
async function criarPapeisEBancos(administradorBanco: Client, portaBanco: number): Promise<void> {
  await administradorBanco.query(`CREATE ROLE sisdoc_migrador LOGIN PASSWORD '${senhaMigrador}'`);
  await administradorBanco.query(`CREATE ROLE sisdoc_aplicativo LOGIN PASSWORD '${senhaAplicativo}'`);
  await administradorBanco.query('CREATE DATABASE sisdoc_verificacao OWNER sisdoc_migrador');
  await administradorBanco.query('CREATE DATABASE sisdoc_ocupado OWNER sisdoc_migrador');
  const ocupado = new Client({
    host: '127.0.0.1',
    port: portaBanco,
    database: 'sisdoc_ocupado',
    user: 'sisdoc_migrador',
    password: senhaMigrador,
  });
  await ocupado.connect();
  await ocupado.query('CREATE TABLE public.preexistente (id integer PRIMARY KEY)');
  await ocupado.query('INSERT INTO public.preexistente VALUES (1)');
  await ocupado.end();
}
