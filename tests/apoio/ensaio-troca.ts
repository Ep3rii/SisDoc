// Ensaio da troca do banco da Produção (spec 000-baseline, US2, T060): constantes, ferramentas do PostgreSQL 16 e
// a preparação descartável (cluster, instalação antiga com o esquema de 7b55c93c e serviços simulados).
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { Pool, type Client } from 'pg';
import { afterAll, beforeAll } from 'vitest';
import { criarAplicacao } from '../../apps/api/dist/aplicacao.js';
import { carregarConfiguracao } from '../../apps/api/dist/configuracao.js';
import { aguardarSaude, type OpcoesRecriacao } from '../../apps/api/dist/setup/recriar-banco.js';
import { contaServicoTeste, origemTeste, pastaInstalacaoTeste } from './ambiente-servico';
import { criarClusterPostgres, criarPapeisEBanco, portaLivre } from './banco-descartavel';
import {
  comoMigrador,
  nomeBanco,
  prepararInstalacaoAntiga,
  senhaAplicativo,
  senhaMigrador,
  type EstadoEnsaio,
} from './instalacao-antiga-troca';

export { nomeBanco, senhaAplicativo, senhaMigrador, USUARIOS, volumeMb } from './instalacao-antiga-troca';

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

/** Serviços simulados: "SisDoc" é a API real, com a configuração que estiver na raiz. */
function criarServicos(estado: EstadoEnsaio): OpcoesRecriacao['servicos'] {
  return {
    verificarPresentes: async () => undefined,
    parar: async () => {
      if (!estado.aplicacao) return;
      await estado.aplicacao.app.close();
      if (!estado.aplicacao.pool.ended) await estado.aplicacao.pool.end();
      estado.aplicacao = null;
    },
    iniciar: async () => {
      const config = await carregarConfiguracao(path.join(estado.raiz, 'config', 'aplicacao.json'));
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
      estado.aplicacao = { app, pool };
    },
  };
}

function montarOpcoes(
  estado: EstadoEnsaio,
  servicos: OpcoesRecriacao['servicos'],
  extra: Partial<OpcoesRecriacao>,
): OpcoesRecriacao & { mensagens: string[]; perguntas: string[] } {
  const mensagens: string[] = [];
  const perguntas: string[] = [];
  return {
    raiz: estado.raiz,
    caddyfile: estado.caddyfile,
    provisionamento: {
      host: '127.0.0.1',
      porta: estado.portaBanco,
      nome: nomeBanco,
      proprietario: { usuario: 'troca_migrador', senha: senhaMigrador },
      aplicativo: { usuario: 'troca_aplicativo', senha: senhaAplicativo },
    },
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

async function limparRaizes(estado: EstadoEnsaio, servicos: OpcoesRecriacao['servicos']): Promise<void> {
  await servicos.parar();
  const pai = path.dirname(estado.raiz);
  for (const nome of await readdir(pai)) {
    if (nome.startsWith(path.basename(estado.raiz))) await rm(path.join(pai, nome), { recursive: true, force: true });
  }
}

/** Pastas temporárias, portas livres e o cluster com os papéis e o banco da Produção. */
async function prepararClusterERaiz(estado: EstadoEnsaio): Promise<void> {
  const temporarios = process.env.SISDOC_TEST_TEMP ?? os.tmpdir();
  process.env.SISDOC_WORKER_PDF = 'desligado';
  process.env.SISDOC_SINCRONIZACAO_AGENDADA = 'desligado';
  const temporario = await mkdtemp(path.join(temporarios, 'sisdoc-troca-'));
  estado.temporario = temporario;
  estado.raiz = path.join(await pastaInstalacaoTeste(temporario), `SisDocTroca-${randomUUID()}`);
  estado.caddyfile = path.join(temporario, 'Caddyfile');
  estado.listaSenhas = path.join(temporario, 'senhas.txt');
  await writeFile(estado.listaSenhas, 'SenhaComumFicticia!12345\n');
  estado.portaBanco = await portaLivre();
  estado.portaApi = await portaLivre();
  const cluster = await criarClusterPostgres({
    diretorio: path.join(temporario, 'postgres'),
    porta: estado.portaBanco,
    senhaSuperusuario: 'SuperusuarioTrocaFicticio!12345',
  });
  estado.administrador = cluster.administrador;
  estado.pararPostgres = cluster.parar;
  // Mesmos privilégios da Produção: o proprietário não cria bancos nem papéis.
  await criarPapeisEBanco(cluster.administrador, {
    migrador: 'troca_migrador',
    aplicativo: 'troca_aplicativo',
    banco: nomeBanco,
    senhaMigrador,
    senhaAplicativo,
  });
}

function restaurarVariavel(nome: string, anterior: string | undefined): void {
  if (anterior === undefined) delete process.env[nome];
  else process.env[nome] = anterior;
}

/** Registra (dentro do describe do ensaio) o beforeAll e o afterAll do cluster e da raiz descartáveis. */
export function prepararEnsaioTroca() {
  const estado = { aplicacao: null } as EstadoEnsaio;
  const workerAnterior = process.env.SISDOC_WORKER_PDF;
  const agendadaAnterior = process.env.SISDOC_SINCRONIZACAO_AGENDADA;
  const servicos = criarServicos(estado);

  beforeAll(() => prepararClusterERaiz(estado), 120000);

  afterAll(async () => {
    restaurarVariavel('SISDOC_WORKER_PDF', workerAnterior);
    restaurarVariavel('SISDOC_SINCRONIZACAO_AGENDADA', agendadaAnterior);
    if (estado.raiz) await limparRaizes(estado, servicos).catch(() => undefined);
    if (estado.administrador) await estado.administrador.end();
    if (estado.pararPostgres) await estado.pararPostgres();
    if (estado.temporario) await rm(estado.temporario, { recursive: true, force: true });
  });
  return {
    comoMigrador: <T>(acao: (cliente: Client) => Promise<T>) => comoMigrador(estado, acao),
    prepararInstalacaoAntiga: () => prepararInstalacaoAntiga(estado),
    servicos,
    opcoes: (extra: Partial<OpcoesRecriacao> = {}) => montarOpcoes(estado, servicos, extra),
    limparRaizes: () => limparRaizes(estado, servicos),
    get raiz() {
      return estado.raiz;
    },
    get caddyfile() {
      return estado.caddyfile;
    },
    get portaApi() {
      return estado.portaApi;
    },
    get aplicacao() {
      return estado.aplicacao;
    },
  };
}
