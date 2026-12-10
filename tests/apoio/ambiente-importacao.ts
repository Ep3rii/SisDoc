// Ambiente descartável das suítes da importação única pelo canal arquivo (spec 000-baseline, US4): cluster
// PostgreSQL, SisDoc instalado do zero, a aplicação em loopback e os usuários admin e analista. Tudo fictício.
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { relatorioCargaSchema, respostaSessaoSchema, type Configuracao, type RelatorioCarga } from '@sisdoc/contratos';
import { Client, Pool } from 'pg';
import { afterAll, beforeAll, expect } from 'vitest';
import { z } from 'zod';
import { criarAplicacao } from '../../apps/api/dist/aplicacao.js';
import { carregarConfiguracao } from '../../apps/api/dist/configuracao.js';
import { ProtetorDados } from '../../apps/api/dist/seguranca/protecao-dados.js';
import { gerarHashSenha } from '../../apps/api/dist/seguranca/senhas.js';
import { instalar } from '../../apps/api/dist/setup/instalador.js';
import { contaServicoTeste, origemTeste, pastaInstalacaoTeste } from './ambiente-servico';
import { criarClusterPostgres, criarPapeisEBanco, portaLivre } from './banco-descartavel';
import { requisitarHttp } from './http-teste';
import { limiteTempo } from './tempo.js';

// O build da API é CommonJS; um único loader mantém a identidade dos módulos internos.
const carregar = createRequire(import.meta.url);
export const { processarCarga } = carregar(
  '../../apps/api/dist/importacao/carga-nucleo.js',
) as typeof import('../../apps/api/dist/importacao/carga-nucleo.js');
export const { lerPacote } = carregar(
  '../../apps/api/dist/importacao/pacote.js',
) as typeof import('../../apps/api/dist/importacao/pacote.js');

const senhaMigrador = 'MigracaoImportFicticia!12345';
const senhaAplicativo = 'AplicativoImportFicticio!12345';
const senhaSuperusuario = 'SuperusuarioImportFicticio!12345';
export const senhaUsuarios = 'UsuarioImportFicticio!12345';

export type Sessao = { cookie: string; csrf: string };
export const respostaCargaSchema = relatorioCargaSchema.extend({ cargaId: z.uuid().nullable() });
export type RespostaCarga = RelatorioCarga & { cargaId: string | null };
type PedidoImportacao = {
  metodo: 'GET' | 'POST';
  rota: string;
  corpo?: Buffer;
  tipoConteudo?: string;
  sessao?: Sessao;
};

/** Registra, dentro do describe que a chama, o beforeAll e o afterAll do ambiente e devolve os acessos a ele. */
export function prepararAmbienteImportacao() {
  let temporario = '';
  let raiz = '';
  let pararPostgres: (() => Promise<void>) | undefined;
  let administradorBanco: Client | undefined;
  let migrador: Client | undefined;
  let poolAplicativo: Pool | undefined;
  let app: Awaited<ReturnType<typeof criarAplicacao>> | undefined;
  let config: Configuracao;
  let protetor: ProtetorDados;
  let portaHttps = 0;
  const usuarios = new Map<string, { id: string; sessao: Sessao }>();

  function banco(): Client {
    if (!migrador) throw new Error('Conexão de migração indisponível.');
    return migrador;
  }

  function sessao(chave = 'admin'): Sessao {
    const usuario = usuarios.get(chave);
    if (!usuario) throw new Error(`Usuário sintético ${chave} ausente.`);
    return usuario.sessao;
  }

  async function requisitar(
    opcoes: PedidoImportacao,
  ): Promise<{ status: number | undefined; corpo: string; cookie?: string }> {
    const resposta = await requisitarHttp(portaHttps, {
      metodo: opcoes.metodo,
      rota: opcoes.rota,
      corpo: opcoes.corpo,
      timeoutMs: 240000,
      descricao: opcoes.rota,
      cabecalhos: {
        Origin: origemTeste,
        ...(opcoes.corpo
          ? {
              'Content-Type': opcoes.tipoConteudo ?? 'application/octet-stream',
              'Content-Length': opcoes.corpo.length,
            }
          : {}),
        ...(opcoes.sessao ? { Cookie: opcoes.sessao.cookie, 'X-CSRF-Token': opcoes.sessao.csrf } : {}),
      },
    });
    return {
      status: resposta.status,
      corpo: resposta.corpo,
      cookie: resposta.headers['set-cookie']?.[0]?.split(';')[0],
    };
  }

  async function criarUsuario(chave: string, papel: string): Promise<void> {
    const id = randomUUID();
    const matricula = `IMP-${chave.toUpperCase()}`;
    await banco().query(
      `INSERT INTO seguranca.usuario (id, matricula, nome, senha_hash, papel, troca_senha_obrigatoria)
      VALUES ($1, $2, $3, $4, $5, false)`,
      [id, matricula, `Operador sintético ${chave}`, await gerarHashSenha(senhaUsuarios), papel],
    );
    const login = await requisitar({
      metodo: 'POST',
      rota: 'auth/login',
      tipoConteudo: 'application/json',
      corpo: Buffer.from(JSON.stringify({ matricula, senha: senhaUsuarios })),
    });
    expect(login.status, login.corpo).toBe(200);
    if (!login.cookie) throw new Error('Cookie sintético ausente.');
    usuarios.set(chave, {
      id,
      sessao: { cookie: login.cookie, csrf: respostaSessaoSchema.parse(JSON.parse(login.corpo)).csrf },
    });
  }

  /** Valida e, se pedido, grava o pacote pela API (fluxo da tela). */
  async function enviar(
    conteudo: Buffer,
    opcoes: { gravar?: boolean; completa?: boolean; tabela?: string; usuario?: string } = {},
  ) {
    const parametros = new URLSearchParams({
      modo: 'validar',
      modoCarga: opcoes.completa ? 'completa' : 'incremental',
    });
    if (opcoes.tabela) parametros.set('tabela', opcoes.tabela);
    const validacao = await requisitar({
      metodo: 'POST',
      rota: `admin/cargas?${parametros}`,
      corpo: conteudo,
      sessao: sessao(opcoes.usuario),
    });
    if (validacao.status !== 200 || !opcoes.gravar)
      return {
        status: validacao.status,
        corpo: validacao.corpo,
        relatorio: validacao.status === 200 ? respostaCargaSchema.parse(JSON.parse(validacao.corpo)) : null,
      };
    const relatorio = respostaCargaSchema.parse(JSON.parse(validacao.corpo));
    parametros.set('modo', 'gravar');
    parametros.set('validacao', relatorio.hashPacote);
    const gravacao = await requisitar({
      metodo: 'POST',
      rota: `admin/cargas?${parametros}`,
      corpo: conteudo,
      sessao: sessao(opcoes.usuario),
    });
    return {
      status: gravacao.status,
      corpo: gravacao.corpo,
      relatorio: gravacao.status === 200 ? respostaCargaSchema.parse(JSON.parse(gravacao.corpo)) : null,
    };
  }

  async function gravar(
    conteudo: Buffer,
    opcoes: { completa?: boolean; tabela?: string } = {},
  ): Promise<RespostaCarga> {
    const resposta = await enviar(conteudo, { ...opcoes, gravar: true });
    expect(resposta.status, resposta.corpo).toBe(200);
    return resposta.relatorio as RespostaCarga;
  }

  async function contar(tabela: string): Promise<number> {
    return (await banco().query(`SELECT count(*)::int AS total FROM nucleo.${tabela}`)).rows[0].total;
  }

  /** Processa um pacote lido direto no motor, sem gravar (transação desfeita), com todas as ocorrências. */
  async function processarSemGravar(
    lido: ReturnType<typeof lerPacote>,
    opcoes: { completa?: boolean; ocorrenciasLeitura?: RelatorioCarga['ocorrencias'] } = {},
  ) {
    if (!poolAplicativo) throw new Error('Pool indisponível.');
    const cliente = await poolAplicativo.connect();
    try {
      await cliente.query('BEGIN');
      const { relatorio } = await processarCarga(cliente, protetor, lido.pacote, {
        canal: 'arquivo',
        modo: opcoes.completa ? 'completa' : 'incremental',
        usuarioId: null,
        gravar: false,
        hashPacote: 'e'.repeat(64),
        tabelas: lido.tabelas,
        ocorrenciasLeitura: opcoes.ocorrenciasLeitura ?? lido.ocorrencias,
        limiteOcorrencias: 1_000_000,
      });
      return relatorio;
    } finally {
      await cliente.query('ROLLBACK');
      cliente.release();
    }
  }

  beforeAll(async () => {
    const temporarios = process.env.SISDOC_TEST_TEMP ?? os.tmpdir();
    temporario = await mkdtemp(path.join(temporarios, 'sisdoc-importacao-'));
    raiz = path.join(await pastaInstalacaoTeste(temporario), `SisDocVerificacao-${randomUUID()}`);
    const portaBanco = await portaLivre();
    portaHttps = await portaLivre();
    const listaSenhas = path.join(temporario, 'senhas.txt');
    await (await import('node:fs/promises')).writeFile(listaSenhas, 'SenhaComumFicticia!12345\n');
    ({ administrador: administradorBanco, parar: pararPostgres } = await criarClusterPostgres({
      diretorio: path.join(temporario, 'postgres'),
      porta: portaBanco,
      senhaSuperusuario,
    }));
    await criarPapeisEBanco(administradorBanco, {
      migrador: 'sisdoc_migrador',
      aplicativo: 'sisdoc_aplicativo',
      banco: 'sisdoc_importacao',
      senhaMigrador,
      senhaAplicativo,
    });
    await instalar({
      raiz,
      porta: portaHttps,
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
    config = await carregarConfiguracao(path.join(raiz, 'config', 'aplicacao.json'));
    protetor = new ProtetorDados(config.chaves);
    migrador = new Client({
      host: '127.0.0.1',
      port: portaBanco,
      database: 'sisdoc_importacao',
      user: 'sisdoc_migrador',
      password: senhaMigrador,
    });
    await migrador.connect();
    poolAplicativo = new Pool({
      host: config.banco.host,
      port: config.banco.porta,
      database: config.banco.nome,
      user: config.banco.usuario,
      password: config.banco.senha,
      max: 10,
      connectionTimeoutMillis: limiteTempo(5000),
    });
    // Como no serviço (main.ts): conexão ociosa encerrada pelo PostgreSQL ao parar o cluster não derruba o processo.
    poolAplicativo.on('error', () => {});
    app = await criarAplicacao(config, poolAplicativo);
    await app.listen(portaHttps, '127.0.0.1');
    await criarUsuario('admin', 'admin');
    await criarUsuario('analista', 'analista');
  }, 240_000);

  afterAll(async () => {
    if (app) await app.close();
    if (poolAplicativo && !poolAplicativo.ended) await poolAplicativo.end();
    if (migrador) await migrador.end();
    if (administradorBanco) await administradorBanco.end();
    if (pararPostgres) await pararPostgres();
    if (raiz && path.basename(raiz).startsWith('SisDocVerificacao-'))
      await rm(raiz, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    if (temporario && path.basename(temporario).startsWith('sisdoc-importacao-'))
      await rm(temporario, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  });

  return {
    banco,
    sessao,
    requisitar,
    enviar,
    gravar,
    contar,
    processarSemGravar,
    usuarios,
    get protetor() {
      return protetor;
    },
    get poolAplicativo() {
      return poolAplicativo;
    },
  };
}
