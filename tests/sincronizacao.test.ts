// Pull da API externa (spec 000-baseline, US6): entra na importação única como carga `canal=api`.
// Banco, serviço e API externa são descartáveis e fictícios (127.0.0.1); nada toca a Produção.
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import type { IncomingHttpHeaders } from 'node:http';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import {
  cargaResumoSchema,
  configuracaoSincronizacaoSchema,
  documentoDtcSchema,
  paginaApiPullSchema,
  paginaBuscaServidoresSchema,
  respostaSessaoSchema,
  situacaoSincronizacaoSchema,
  TABELAS_CARGA,
  type Configuracao,
  type ConfiguracaoSincronizacao,
  type OcorrenciaCarga,
} from '@sisdoc/contratos';
import { ModulesContainer } from '@nestjs/core';
import EmbeddedPostgres from 'embedded-postgres';
import { Client, Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { criarAplicacao } from '../apps/api/dist/aplicacao.js';
import { carregarConfiguracao } from '../apps/api/dist/configuracao.js';
import { processarCarga } from '../apps/api/dist/importacao/carga-nucleo.js';
import { CHAVE_BLOQUEIO_IMPORTACAO } from '../apps/api/dist/importacao/estado-importacao.js';
import { pacoteVazio } from '../apps/api/dist/importacao/pacote.js';
import { ProtetorDados } from '../apps/api/dist/seguranca/protecao-dados.js';
import { gerarHashSenha } from '../apps/api/dist/seguranca/senhas.js';
import { instalar, type OpcoesInstalacao } from '../apps/api/dist/setup/instalador.js';
import { ClienteApiSincronizacao, ErroApiExterna } from '../apps/api/dist/sincronizacao/cliente-api.js';
import { adicionarItemAoPacote } from '../apps/api/dist/sincronizacao/mapeamento-sincronizacao.js';
import {
  periodoMinutos,
  proximoPull,
  type SincronizacaoService,
} from '../apps/api/dist/sincronizacao/sincronizacao.js';
import { contaServicoTeste, iniciarPostgres, origemTeste, pastaInstalacaoTeste } from './apoio/ambiente-servico';
import { cpfFicticioSimulado, iniciarApiSimulada, pessoaFicticia, type ApiSimulada } from './apoio/api-simulada.js';

const senhaMigrador = 'MigracaoSincFicticia!12345';
const senhaAplicativo = 'AplicativoSincFicticio!12345';
const senhaAdmin = 'AdministradorSincFicticio!12345';
const senhaUsuarios = 'UsuarioSincFicticio!12345';
const tokenFicticio = 'TokenFicticioDeTeste-0123456789';
const raizRepositorio = path.resolve(__dirname, '..');

type Sessao = { cookie: string; csrf: string };
type Resposta = { status: number | undefined; corpo: string; headers: IncomingHttpHeaders };
type Aplicacao = Awaited<ReturnType<typeof criarAplicacao>>;

async function portaLivre(): Promise<number> {
  const servidor = net.createServer();
  await new Promise<void>((resolve, reject) => servidor.once('error', reject).listen(0, '127.0.0.1', resolve));
  const endereco = servidor.address();
  if (!endereco || typeof endereco === 'string') throw new Error('Porta temporária indisponível.');
  await new Promise<void>((resolve, reject) => servidor.close((erro) => (erro ? reject(erro) : resolve())));
  return endereco.port;
}

// O teste importa o dist por outro carregador de módulos; a classe é localizada pelo nome no contêiner do Nest.
function servicoSincronizacao(app: Aplicacao): SincronizacaoService {
  for (const modulo of app.get(ModulesContainer).values()) {
    for (const provedor of modulo.providers.values()) {
      const instancia: unknown = provedor.instance;
      if (instancia instanceof Object && instancia.constructor.name === 'SincronizacaoService')
        return instancia as SincronizacaoService;
    }
  }
  throw new Error('Serviço de sincronização ausente na aplicação.');
}

/** Item inválido de propósito: CPF com dígito verificador errado; nunca pode aparecer em mensagens. */
const CPF_INVALIDO = (() => {
  const valido = cpfFicticioSimulado(700009001);
  return `${valido.slice(0, 10)}${(Number(valido[10]) + 1) % 10}`;
})();
function itemInvalido(): Record<string, unknown> {
  const item = pessoaFicticia(9001) as { pessoa: Record<string, unknown> };
  item.pessoa.cpf = CPF_INVALIDO;
  item.pessoa.nome = 'Pessoa Invalida Sigilosa Ficticia';
  return item;
}

describe('Pull da API externa (simulada) na importação única', () => {
  let temporario = '';
  let raiz = '';
  let postgres: EmbeddedPostgres | undefined;
  let pararPostgres: (() => Promise<void>) | undefined;
  let administradorBanco: Client | undefined;
  let migrador: Client | undefined;
  const pools: Pool[] = [];
  const aplicacoes: Aplicacao[] = [];
  let config: Configuracao;
  let protetor: ProtetorDados;
  let portaBanco = 0;
  let portaPadrao = 0;
  let portaSinc = 0;
  let opcoes: OpcoesInstalacao;
  let arquivoToken = '';
  let api: ApiSimulada;
  let servico: SincronizacaoService;
  const usuarios = new Map<string, { id: string; sessao: Sessao }>();
  const agendadaAnterior = process.env.SISDOC_SINCRONIZACAO_AGENDADA;
  const workerAnterior = process.env.SISDOC_WORKER_PDF;

  function banco(): Client {
    if (!migrador) throw new Error('Conexão de migração indisponível.');
    return migrador;
  }

  function sessao(chave: string): Sessao {
    const usuario = usuarios.get(chave);
    if (!usuario) throw new Error(`Usuário sintético ${chave} ausente.`);
    return usuario.sessao;
  }

  async function requisitar(opcoesPedido: {
    metodo: 'GET' | 'POST';
    rota: string;
    corpo?: unknown;
    sessao?: Sessao;
    chave?: string;
    porta?: number;
  }): Promise<Resposta> {
    const porta = opcoesPedido.porta ?? portaSinc;
    const conteudo = opcoesPedido.corpo === undefined ? undefined : JSON.stringify(opcoesPedido.corpo);
    return new Promise((resolve, reject) => {
      const pedido = http.request(
        {
          host: '127.0.0.1',
          port: porta,
          path: `/api/v1/${opcoesPedido.rota}`,
          method: opcoesPedido.metodo,
          agent: false,
          timeout: 30000,
          headers: {
            Origin: origemTeste,
            ...(conteudo === undefined ? {} : { 'Content-Type': 'application/json' }),
            ...(opcoesPedido.sessao
              ? { Cookie: opcoesPedido.sessao.cookie, 'X-CSRF-Token': opcoesPedido.sessao.csrf }
              : {}),
            ...(opcoesPedido.chave === undefined ? {} : { 'Idempotency-Key': opcoesPedido.chave }),
          },
        },
        (resposta) => {
          const partes: Buffer[] = [];
          resposta.on('data', (parte: Buffer) => partes.push(parte));
          resposta.on('end', () =>
            resolve({
              status: resposta.statusCode,
              corpo: Buffer.concat(partes).toString('utf8'),
              headers: resposta.headers,
            }),
          );
          resposta.on('error', reject);
        },
      );
      pedido.once('timeout', () =>
        pedido.destroy(new Error(`Tempo esgotado em ${opcoesPedido.metodo} ${opcoesPedido.rota}.`)),
      );
      pedido.once('error', reject);
      pedido.end(conteudo);
    });
  }

  async function criarUsuario(chave: string, papel: string): Promise<void> {
    const id = randomUUID();
    const matricula = `SINC-${chave.toUpperCase()}`;
    await banco().query(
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
    usuarios.set(chave, { id, sessao: { cookie, csrf: respostaSessaoSchema.parse(JSON.parse(login.corpo)).csrf } });
  }

  async function subirAplicacao(
    porta: number,
    sincronizacao: ConfiguracaoSincronizacao | undefined,
  ): Promise<Aplicacao> {
    const pool = new Pool({
      host: config.banco.host,
      port: config.banco.porta,
      database: config.banco.nome,
      user: config.banco.usuario,
      password: config.banco.senha,
      max: 10,
    });
    pool.on('error', () => {});
    pools.push(pool);
    const app = await criarAplicacao({ ...config, porta, ...(sincronizacao ? { sincronizacao } : {}) }, pool);
    await app.listen(porta, '127.0.0.1');
    aplicacoes.push(app);
    return app;
  }

  function configuracaoSinc(url: string, extra: Record<string, unknown> = {}): ConfiguracaoSincronizacao {
    return configuracaoSincronizacaoSchema.parse({
      url,
      credencialArquivo: arquivoToken,
      timeoutMs: 500,
      limitePagina: 2,
      esperaRepeticaoMs: 10,
      ...extra,
    });
  }

  async function pull(tipo: 'completa' | 'incremental', porta = portaSinc, alvo = servico) {
    const resposta = await requisitar({
      metodo: 'POST',
      rota: 'admin/sincronizacoes',
      sessao: sessao('admin'),
      corpo: { tipo },
      porta,
    });
    expect(resposta.status, resposta.corpo).toBe(202);
    expect(situacaoSincronizacaoSchema.parse(JSON.parse(resposta.corpo)).emAndamento).toBe(true);
    await alvo.aguardarExecucao();
    return situacao('admin', porta);
  }

  async function situacao(quem = 'analista', porta = portaSinc) {
    const resposta = await requisitar({ metodo: 'GET', rota: 'sincronizacao/situacao', sessao: sessao(quem), porta });
    expect(resposta.status, resposta.corpo).toBe(200);
    return situacaoSincronizacaoSchema.parse(JSON.parse(resposta.corpo));
  }

  async function cargasApi() {
    const resposta = await requisitar({ metodo: 'GET', rota: 'admin/cargas?limite=50', sessao: sessao('admin') });
    expect(resposta.status, resposta.corpo).toBe(200);
    return (JSON.parse(resposta.corpo) as { itens: unknown[] }).itens
      .map((item) => cargaResumoSchema.parse(item))
      .filter((carga) => carga.canal === 'api');
  }

  async function ocorrencias(cargaId: string) {
    return (
      await banco().query<{ tabela: string; tipo: string; motivo: string; posicao: number | null }>(
        'SELECT tabela, tipo, motivo, posicao FROM importacao.carga_ocorrencia WHERE carga_id = $1 ORDER BY id',
        [cargaId],
      )
    ).rows;
  }

  async function cargoDoVinculo(matricula: string): Promise<string> {
    return (
      await banco().query<{ cargo: string }>(
        'SELECT cargo_descricao AS cargo FROM nucleo.vinculo WHERE matricula = $1 AND numero_vinculo = 1',
        [matricula],
      )
    ).rows[0].cargo;
  }

  function semDadosPessoais(texto: string): void {
    expect(texto).not.toContain(CPF_INVALIDO);
    expect(texto).not.toContain('Sigilosa');
    for (let indice = 1; indice <= 6; indice += 1) {
      expect(texto).not.toContain(cpfFicticioSimulado(700000000 + indice));
      expect(texto).not.toContain(`Servidor Ficticio API ${String(indice).padStart(4, '0')}`);
    }
    expect(texto).not.toContain(tokenFicticio);
  }

  beforeAll(async () => {
    const temporarios = process.env.SISDOC_TEST_TEMP ?? os.tmpdir();
    if (!path.isAbsolute(temporarios) || /[^\x00-\x7f]/.test(temporarios)) {
      throw new Error(
        'Defina SISDOC_TEST_TEMP com um diretório local absoluto ASCII ou com caminho curto 8.3 existente.',
      );
    }
    process.env.SISDOC_SINCRONIZACAO_AGENDADA = 'desligado';
    process.env.SISDOC_WORKER_PDF = 'desligado';
    temporario = await mkdtemp(path.join(temporarios, 'sisdoc-sinc-'));
    raiz = path.join(await pastaInstalacaoTeste(temporario), `SisDocVerificacao-${randomUUID()}`);
    portaBanco = await portaLivre();
    portaPadrao = await portaLivre();
    portaSinc = await portaLivre();
    const listaSenhas = path.join(temporario, 'senhas.txt');
    arquivoToken = path.join(temporario, 'token-api.txt');
    await Promise.all([
      writeFile(listaSenhas, 'SenhaComumFicticia!12345\n'),
      writeFile(arquivoToken, `${tokenFicticio}\n`),
    ]);
    postgres = new EmbeddedPostgres({
      databaseDir: path.join(temporario, 'postgres'),
      user: 'postgres',
      password: 'SuperusuarioSincFicticio!12345',
      port: portaBanco,
      persistent: true,
      authMethod: 'scram-sha-256',
      initdbFlags: ['--encoding=UTF8'],
      postgresFlags: ['-c', 'listen_addresses=127.0.0.1'],
      onLog: () => {},
    });
    await postgres.initialise();
    pararPostgres = await iniciarPostgres(postgres, path.join(temporario, 'postgres'), portaBanco);
    administradorBanco = postgres.getPgClient();
    await administradorBanco.connect();
    await administradorBanco.query(`CREATE ROLE sisdoc_migrador LOGIN PASSWORD '${senhaMigrador}'`);
    await administradorBanco.query(`CREATE ROLE sisdoc_aplicativo LOGIN PASSWORD '${senhaAplicativo}'`);
    await administradorBanco.query('CREATE DATABASE sisdoc_sinc OWNER sisdoc_migrador');
    opcoes = {
      raiz,
      porta: portaPadrao,
      banco: {
        porta: portaBanco,
        nome: 'sisdoc_sinc',
        migrador: 'sisdoc_migrador',
        senhaMigrador,
        usuario: 'sisdoc_aplicativo',
        senha: senhaAplicativo,
      },
      origemPublica: origemTeste,
      contaServico: contaServicoTeste,
      listaSenhas,
      processos: { mascaras: ['####/####'] },
      administrador: { matricula: 'ADMIN-SINC-FICTICIO', nome: 'Operador Fictício', senha: senhaAdmin },
    };
    await instalar(opcoes);
    config = await carregarConfiguracao(path.join(raiz, 'config', 'aplicacao.json'));
    protetor = new ProtetorDados(config.chaves);
    migrador = new Client({
      host: '127.0.0.1',
      port: portaBanco,
      database: 'sisdoc_sinc',
      user: 'sisdoc_migrador',
      password: senhaMigrador,
    });
    migrador.on('error', () => {});
    await migrador.connect();

    api = await iniciarApiSimulada({
      token: tokenFicticio,
      itens: [1, 2, 3, 4, 5].map((i) => pessoaFicticia(i)).concat([itemInvalido()]),
    });
    servico = servicoSincronizacao(await subirAplicacao(portaSinc, configuracaoSinc(api.url)));
    servico.opcoesCliente = { esperar: async () => undefined };
    await subirAplicacao(portaPadrao, undefined);
    for (const [chave, papel] of [
      ['analista', 'analista'],
      ['coordenador', 'coordenador'],
      ['admin', 'admin'],
    ] as const) {
      await criarUsuario(chave, papel);
    }
  });

  afterAll(async () => {
    if (agendadaAnterior === undefined) delete process.env.SISDOC_SINCRONIZACAO_AGENDADA;
    else process.env.SISDOC_SINCRONIZACAO_AGENDADA = agendadaAnterior;
    if (workerAnterior === undefined) delete process.env.SISDOC_WORKER_PDF;
    else process.env.SISDOC_WORKER_PDF = workerAnterior;
    for (const app of aplicacoes) await app.close();
    for (const pool of pools) if (!pool.ended) await pool.end();
    if (api) await api.encerrar();
    if (migrador) await migrador.end();
    if (administradorBanco) await administradorBanco.end();
    if (pararPostgres) await pararPostgres();
    if (raiz && path.basename(raiz).startsWith('SisDocVerificacao-'))
      await rm(raiz, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    if (temporario && path.basename(temporario).startsWith('sisdoc-sinc-'))
      await rm(temporario, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  });

  it('valida o exemplo fictício do contrato, a configuração e a agenda (intervalo ou horários fixos)', async () => {
    const exemplo = paginaApiPullSchema.parse(
      JSON.parse(
        await readFile(path.join(raizRepositorio, 'referencias', 'api-simulada', 'pagina-exemplo.json'), 'utf8'),
      ),
    );
    const pacote = pacoteVazio();
    const lidas: OcorrenciaCarga[] = [];
    exemplo.itens.forEach((item, indice) => adicionarItemAoPacote(item, indice + 1, pacote, lidas));
    expect(pacote.pessoa).toHaveLength(2);
    expect(pacote.dependente).toHaveLength(2);
    expect(lidas.map((o) => [o.posicao, o.tipo])).toEqual([
      [3, 'rejeitada'],
      [4, 'removida'],
    ]);

    expect(configuracaoSincronizacaoSchema.safeParse({ url: 'ftp://127.0.0.1/a' }).success).toBe(false);
    expect(configuracaoSincronizacaoSchema.safeParse({ url: 'https://u:s@127.0.0.1/a' }).success).toBe(false);
    expect(configuracaoSincronizacaoSchema.safeParse({ url: 'https://127.0.0.1/a', origem: 'x' }).success).toBe(false);
    expect(
      configuracaoSincronizacaoSchema.safeParse({ url: 'https://127.0.0.1', intervaloMinutos: 10081 }).success,
    ).toBe(false);
    expect(configuracaoSincronizacaoSchema.safeParse({ url: 'https://127.0.0.1', horarios: ['6:00'] }).success).toBe(
      false,
    );
    expect(
      configuracaoSincronizacaoSchema.safeParse({ url: 'https://127.0.0.1', horarios: ['06:00', '06:00'] }).success,
    ).toBe(false);
    const padrao = configuracaoSincronizacaoSchema.parse({ url: 'https://127.0.0.1' });
    expect(padrao).toMatchObject({
      intervaloMinutos: 720,
      timeoutMs: 10000,
      limitePagina: 50,
      pausaDisjuntorMinutos: 15,
    });
    const agora = new Date(2026, 10, 25, 10, 30);
    expect(proximoPull(padrao, agora).getTime() - agora.getTime()).toBe(720 * 60000);
    expect(periodoMinutos(padrao)).toBe(720);
    const fixos = configuracaoSincronizacaoSchema.parse({ url: 'https://127.0.0.1', horarios: ['18:00', '06:00'] });
    expect(proximoPull(fixos, agora)).toEqual(new Date(2026, 10, 25, 18, 0));
    expect(proximoPull(fixos, new Date(2026, 10, 25, 18, 0))).toEqual(new Date(2026, 10, 26, 6, 0));
    expect(periodoMinutos(fixos)).toBe(720);
    expect(
      periodoMinutos(configuracaoSincronizacaoSchema.parse({ url: 'https://127.0.0.1', horarios: ['07:00', '12:00'] })),
    ).toBe(1140);

    const base = JSON.parse(await readFile(path.join(raiz, 'config', 'aplicacao.json'), 'utf8')) as Record<
      string,
      unknown
    >;
    const arquivo = path.join(temporario, 'config-sincronizacao.json');
    const carregar = async (credencialArquivo: string) => {
      await writeFile(
        arquivo,
        JSON.stringify({ ...base, sincronizacao: { url: 'https://api.exemplo.invalid', credencialArquivo } }),
      );
      return carregarConfiguracao(arquivo);
    };
    await expect(carregar('token-api.txt')).rejects.toThrow('caminho absoluto');
    await expect(carregar(path.join(raizRepositorio, 'package.json'))).rejects.toThrow('fora do repositório');
    await expect(carregar(path.join(temporario, 'inexistente.txt'))).rejects.toThrow('credencial');
    expect((await carregar(arquivoToken)).sincronizacao).toMatchObject({ intervaloMinutos: 720, limitePagina: 50 });
  });

  it('cliente HTTP usa /v1/pessoas, pagina pelo cursor, respeita 429, repete falhas temporárias e sanitiza erros', async () => {
    const simulada = await iniciarApiSimulada({ token: tokenFicticio, itens: [pessoaFicticia(1)] });
    const registro: number[] = [];
    const cliente = (extra: Record<string, unknown> = {}, credencial = tokenFicticio) =>
      new ClienteApiSincronizacao(
        configuracaoSincronizacaoSchema.parse({
          url: simulada.url,
          credencialArquivo: arquivoToken,
          timeoutMs: 200,
          esperaRepeticaoMs: 10,
          ...extra,
        }),
        {
          esperar: async (ms) => {
            registro.push(ms);
          },
          lerCredencial: async () => credencial,
        },
      );
    try {
      const pagina = await cliente().buscarPagina();
      expect(pagina).toMatchObject({ proximo_cursor: null, cursor_final: 's1' });
      expect(simulada.requisicoes.at(-1)).toMatchObject({ limite: 50, autorizado: true, alteradoDesde: null });

      simulada.filaFalhas.push({ tipo: 'status', status: 429, retryAfter: '2' });
      registro.length = 0;
      await cliente().buscarPagina();
      expect(registro).toEqual([2000]);
      simulada.filaFalhas.push({ tipo: 'status', status: 429, retryAfter: '120' });
      await expect(cliente().buscarPagina()).rejects.toThrow('pausa maior');

      const antes = simulada.requisicoes.length;
      registro.length = 0;
      simulada.filaFalhas.push(...Array.from({ length: 4 }, () => ({ tipo: 'status' as const, status: 500 })));
      const falha500 = await cliente()
        .buscarPagina()
        .catch((erro: unknown) => erro);
      expect(falha500).toBeInstanceOf(ErroApiExterna);
      expect((falha500 as Error).message).not.toContain('falha simulada');
      expect(simulada.requisicoes.length - antes).toBe(4);
      expect(registro).toEqual([10, 20, 40]);

      simulada.filaFalhas.push({ tipo: 'reset' }, { tipo: 'status', status: 503 });
      expect((await cliente().buscarPagina()).itens).toHaveLength(1);
      simulada.filaFalhas.push(...Array.from({ length: 4 }, () => ({ tipo: 'travar' as const })));
      await expect(cliente().buscarPagina()).rejects.toThrow('tempo limite');
      simulada.filaFalhas.push({ tipo: 'json_invalido' });
      await expect(cliente().buscarPagina()).rejects.toThrow('JSON válido');
      const recusada = await cliente({}, 'TokenErradoFicticio-999')
        .buscarPagina()
        .catch((erro: unknown) => erro);
      expect((recusada as Error).message).toContain('credencial');
      expect((recusada as Error).message).not.toContain('TokenErrado');
      await expect(cliente({}, 'curto').buscarPagina()).rejects.toThrow('token válido');

      simulada.definir(pessoaFicticia(2));
      simulada.definir(pessoaFicticia(3));
      const primeira = await cliente({ limitePagina: 2 }).buscarPagina();
      expect(primeira.itens).toHaveLength(2);
      expect(primeira.proximo_cursor).not.toBeNull();
      const segunda = await cliente({ limitePagina: 2 }).buscarPagina({ alteradoDesde: primeira.proximo_cursor });
      expect(segunda.itens).toHaveLength(1);
      expect(segunda).toMatchObject({ proximo_cursor: null, cursor_final: 's3' });
      expect(simulada.requisicoes.at(-1)?.alteradoDesde).toBe(primeira.proximo_cursor);
    } finally {
      await simulada.encerrar();
    }
  });

  it('sem configuração: situação informa, pull é recusado com mensagem clara; permissões por papel', async () => {
    for (const quem of ['analista', 'coordenador', 'admin']) {
      expect(await situacao(quem, portaPadrao)).toMatchObject({
        configurada: false,
        avisoAtraso: false,
        proximoPrevistoEm: null,
      });
    }
    const recusado = await requisitar({
      metodo: 'POST',
      rota: 'admin/sincronizacoes',
      sessao: sessao('admin'),
      corpo: { tipo: 'incremental' },
      porta: portaPadrao,
    });
    expect(recusado.status).toBe(409);
    expect(recusado.corpo).toContain('não está configurado');
    const analista = await requisitar({
      metodo: 'POST',
      rota: 'admin/sincronizacoes',
      sessao: sessao('analista'),
      corpo: { tipo: 'completa' },
    });
    expect(analista.status).toBe(403);
    const invalido = await requisitar({
      metodo: 'POST',
      rota: 'admin/sincronizacoes',
      sessao: sessao('admin'),
      corpo: { tipo: 'servidor' },
    });
    expect(invalido.status).toBe(400);
    expect((await requisitar({ metodo: 'GET', rota: 'admin/sincronizacoes', sessao: sessao('admin') })).status).toBe(
      404,
    );
  });

  it('primeiro pull vira completo e grava uma carga canal=api; item inválido vira ocorrência sem dado pessoal', async () => {
    expect((await situacao()).avisoAtraso).toBe(true);
    const depois = await pull('incremental');
    expect(depois).toMatchObject({
      configurada: true,
      falhasConsecutivas: 0,
      suspensoAte: null,
      avisoAtraso: false,
      emAndamento: false,
    });
    expect(depois.ultimoResultado).toMatch(/^Pull completa: 6 itens lidos, 25 inclusões, 0 alterações, 1 ocorrências/);
    expect(api.requisicoes.slice(-3).map((pedido) => pedido.alteradoDesde)).toEqual([null, 'c2', 'c4']);
    const cargas = await cargasApi();
    expect(cargas).toHaveLength(1);
    expect(cargas[0]).toMatchObject({
      id: depois.ultimaCargaId,
      canal: 'api',
      modo: 'completa',
      situacao: 'gravada',
      usuario: 'Operador sintético admin',
      podeDesfazer: true,
    });
    expect(cargas[0].contagens.pessoa).toMatchObject({ incluir: 5, rejeitadas: 1 });
    const lista = await ocorrencias(cargas[0].id);
    expect(lista).toEqual([expect.objectContaining({ tabela: 'pessoa', tipo: 'rejeitada', posicao: 6 })]);
    semDadosPessoais(JSON.stringify(lista) + JSON.stringify(depois));
    const estado = await banco().query<{ cursor: string }>('SELECT cursor FROM importacao.pull_estado');
    expect(estado.rows[0].cursor).toBe('s6');
    const busca = await requisitar({
      metodo: 'GET',
      rota: `servidores?q=${encodeURIComponent('A0004')}&tipo=matricula`,
      sessao: sessao('analista'),
    });
    expect(paginaBuscaServidoresSchema.parse(JSON.parse(busca.corpo)).itens).toEqual([
      expect.objectContaining({ matricula: 'A0004', numeroVinculo: 1 }),
    ]);
    // Nenhuma coluna de origem foi criada para rastrear o pull: a carga é o rastro.
    expect(
      (await banco().query('SELECT count(*)::int AS total FROM nucleo.vinculo WHERE carga_id = $1', [cargas[0].id]))
        .rows[0].total,
    ).toBe(5);
  });

  it('pull sem mudanças não grava carga; incremental grava só o que mudou e pode ser desfeito', async () => {
    const semMudanca = await pull('incremental');
    expect(semMudanca.ultimoResultado).toBe('Pull incremental: 0 itens lidos; sem mudanças.');
    expect(await cargasApi()).toHaveLength(1);
    expect(api.requisicoes.at(-1)?.alteradoDesde).toBe('s6');

    api.definir(pessoaFicticia(2, { cargo: 'Cargo alterado ficticio' }));
    const alterado = await pull('incremental');
    expect(alterado.ultimoResultado).toBe(
      'Pull incremental: 1 item lido, 0 inclusões, 1 alterações, 0 ocorrências para conferência.',
    );
    const cargas = await cargasApi();
    expect(cargas).toHaveLength(2);
    expect(await cargoDoVinculo('A0002')).toBe('Cargo alterado ficticio');
    const desfeita = await requisitar({
      metodo: 'POST',
      rota: `admin/cargas/${alterado.ultimaCargaId}/desfazer`,
      sessao: sessao('admin'),
    });
    expect(desfeita.status, desfeita.corpo).toBe(200);
    expect(await cargoDoVinculo('A0002')).toBe('Cargo ficticio');
  });

  it('removido na origem vira ocorrência; completo sob demanda acusa ausentes; nada é apagado', async () => {
    api.remover(cpfFicticioSimulado(700000003));
    const removido = await pull('incremental');
    const lista = await ocorrencias(removido.ultimaCargaId ?? '');
    expect(lista).toEqual([expect.objectContaining({ tabela: 'pessoa', tipo: 'removida' })]);
    expect(
      (await banco().query("SELECT count(*)::int AS total FROM nucleo.matricula WHERE matricula = 'A0003'")).rows[0]
        .total,
    ).toBe(1);

    const completo = await pull('completa');
    expect(api.requisicoes.find((pedido, indice) => indice === api.requisicoes.length - 3)?.alteradoDesde).toBeNull();
    const ausentes = await ocorrencias(completo.ultimaCargaId ?? '');
    expect(
      ausentes
        .filter((o) => o.tipo === 'removida')
        .map((o) => o.tabela)
        .sort(),
    ).toEqual(['historico_financeiro', 'historico_funcional', 'matricula', 'pessoa', 'vinculo']);
    semDadosPessoais(JSON.stringify(ausentes));
    expect(
      (await banco().query("SELECT count(*)::int AS total FROM nucleo.vinculo WHERE matricula = 'A0003'")).rows[0]
        .total,
    ).toBe(1);
  });

  it('registro alterado por carga de arquivo depois do último pull não é sobrescrito e vira divergente', async () => {
    const admin = usuarios.get('admin');
    if (!admin) throw new Error('Administrador sintético ausente.');
    const pacote = pacoteVazio();
    adicionarItemAoPacote(pessoaFicticia(4, { cargo: 'Cargo vindo do arquivo' }), 1, pacote, []);
    const conexao = await pools[0].connect();
    try {
      await conexao.query('BEGIN');
      const { cargaId } = await processarCarga(conexao, protetor, pacote, {
        canal: 'arquivo',
        modo: 'incremental',
        usuarioId: admin.id,
        gravar: true,
        hashPacote: 'a'.repeat(64),
        tabelas: TABELAS_CARGA,
        ocorrenciasLeitura: [],
      });
      await conexao.query('COMMIT');
      expect(cargaId).not.toBeNull();
    } finally {
      conexao.release();
    }
    api.definir(pessoaFicticia(4, { cargo: 'Cargo vindo da API' }));
    const resultado = await pull('incremental');
    expect(await cargoDoVinculo('A0004')).toBe('Cargo vindo do arquivo');
    const lista = await ocorrencias(resultado.ultimaCargaId ?? '');
    expect(lista).toEqual([expect.objectContaining({ tabela: 'vinculo', tipo: 'divergente' })]);
    expect(lista[0].motivo).toContain('carga de arquivo depois do último pull');
  });

  it('pull espera outra carga em andamento e não roda em paralelo consigo mesmo', async () => {
    api.definir(pessoaFicticia(5, { cargo: 'Cargo depois da espera' }));
    const bloqueador = await pools[0].connect();
    try {
      await bloqueador.query('BEGIN');
      await bloqueador.query('SELECT pg_advisory_xact_lock($1, $2)', [...CHAVE_BLOQUEIO_IMPORTACAO]);
      const inicio = await requisitar({
        metodo: 'POST',
        rota: 'admin/sincronizacoes',
        sessao: sessao('admin'),
        corpo: { tipo: 'incremental' },
      });
      expect(inicio.status, inicio.corpo).toBe(202);
      const segundo = await requisitar({
        metodo: 'POST',
        rota: 'admin/sincronizacoes',
        sessao: sessao('admin'),
        corpo: { tipo: 'completa' },
      });
      expect(segundo.status).toBe(409);
      expect(segundo.corpo).toContain('em andamento');
      await new Promise((resolve) => setTimeout(resolve, 300));
      expect((await situacao()).emAndamento).toBe(true);
      expect(await cargoDoVinculo('A0005')).toBe('Cargo ficticio');
      await bloqueador.query('COMMIT');
    } finally {
      bloqueador.release();
    }
    await servico.aguardarExecucao();
    expect(await cargoDoVinculo('A0005')).toBe('Cargo depois da espera');
  });

  it('5 falhas seguidas suspendem o pull com aviso; atraso após 2× o intervalo; sucesso zera', async () => {
    api.regraFalha = () => ({ tipo: 'status', status: 401 });
    try {
      for (let tentativa = 1; tentativa <= 5; tentativa += 1) {
        const resultado = await pull('incremental');
        expect(resultado.falhasConsecutivas).toBe(tentativa);
        expect(resultado.ultimoResultado).toContain('recusou a credencial');
      }
      const suspenso = await situacao();
      expect(suspenso.suspensoAte).not.toBeNull();
      const recusado = await requisitar({
        metodo: 'POST',
        rota: 'admin/sincronizacoes',
        sessao: sessao('admin'),
        corpo: { tipo: 'incremental' },
      });
      expect(recusado.status).toBe(409);
      expect(recusado.corpo).toContain('suspenso após 5 falhas');
      const pedidos = api.requisicoes.length;
      await banco().query("UPDATE importacao.pull_estado SET proximo_previsto_em = now() - interval '1 minute'");
      await servico.verificarAgenda();
      expect(api.requisicoes.length).toBe(pedidos);
    } finally {
      api.regraFalha = null;
    }
    await banco().query(
      "UPDATE importacao.pull_estado SET suspenso_ate = now() - interval '1 minute', ultimo_sucesso_em = now() - interval '1441 minutes'",
    );
    expect(await situacao()).toMatchObject({ suspensoAte: null, avisoAtraso: true });
    await banco().query("UPDATE importacao.pull_estado SET ultimo_sucesso_em = now() - interval '1439 minutes'");
    expect((await situacao()).avisoAtraso).toBe(false);
    const recuperado = await pull('incremental');
    expect(recuperado).toMatchObject({ falhasConsecutivas: 0, suspensoAte: null, avisoAtraso: false });
  });

  it('agenda: pull só quando a hora prevista chega; ao subir, um único pull de recuperação', async () => {
    const pedidos = () => api.requisicoes.length;
    await banco().query("UPDATE importacao.pull_estado SET proximo_previsto_em = now() + interval '1 hour'");
    let antes = pedidos();
    await servico.verificarAgenda();
    await servico.recuperarAoSubir();
    expect(pedidos()).toBe(antes);

    await banco().query("UPDATE importacao.pull_estado SET proximo_previsto_em = now() - interval '3 hours'");
    antes = pedidos();
    await servico.recuperarAoSubir();
    expect(pedidos()).toBe(antes + 1);
    const depois = await situacao();
    expect(new Date(depois.proximoPrevistoEm ?? 0).getTime()).toBeGreaterThan(Date.now() + 700 * 60000);
    await servico.recuperarAoSubir();
    expect(pedidos()).toBe(antes + 1);

    await banco().query('UPDATE importacao.pull_estado SET proximo_previsto_em = NULL');
    await servico.recuperarAoSubir();
    expect(pedidos()).toBe(antes + 1);
    expect((await situacao()).proximoPrevistoEm).not.toBeNull();
  });

  it('API fora do ar não impede o trabalho: busca, cálculo e DTC seguem funcionando', async () => {
    const portaApp = await portaLivre();
    const portaFechada = await portaLivre();
    const appBloqueado = await subirAplicacao(portaApp, configuracaoSinc(`http://127.0.0.1:${portaFechada}`));
    const servicoBloqueado = servicoSincronizacao(appBloqueado);
    servicoBloqueado.opcoesCliente = { esperar: async () => undefined };
    await banco().query('UPDATE importacao.pull_estado SET falhas_consecutivas = 0, suspenso_ate = NULL');
    const falhou = await pull('incremental', portaApp, servicoBloqueado);
    expect(falhou.ultimoResultado).toContain('Não foi possível conectar');

    const busca = await requisitar({
      metodo: 'GET',
      rota: 'servidores?q=A0001&tipo=matricula',
      sessao: sessao('analista'),
      porta: portaApp,
    });
    expect(busca.status, busca.corpo).toBe(200);
    const encontrado = paginaBuscaServidoresSchema.parse(JSON.parse(busca.corpo)).itens[0];
    const fonte = { pessoaId: encontrado.pessoaId, vinculoId: encontrado.vinculoId };
    const anos = Array.from({ length: 5 }, (_, i) => ({
      ano: 1990 + i,
      abrangencia: 'intervalo_declarado',
      faltas: 0,
      ts: 0,
      pf: 0,
      ip: 0,
      outros: 0,
      pb: 0,
      pv: 0,
      licencaPremio: 0,
    }));
    const calculo = await requisitar({
      metodo: 'POST',
      rota: 'calculos',
      sessao: sessao('admin'),
      porta: portaApp,
      corpo: { ...fonte, inicio: '1990-01-01', fim: '1994-12-31', confirmacaoDados: true, anos },
    });
    expect(calculo.status, calculo.corpo).toBe(200);
    const criado = await requisitar({
      metodo: 'POST',
      rota: 'dtc',
      sessao: sessao('analista'),
      porta: portaApp,
      corpo: {
        tipo: 'DTC_IPAM',
        ...fonte,
        confirmacaoDados: true,
        periodos: [{ inicio: '1990-01-01', fim: '1994-12-31', anos, categoria: null, cargo: null }],
        cargos: [],
        inss: null,
        processo: '1234/5678',
        confirmarInicioAjustado: false,
      },
    });
    expect(criado.status, criado.corpo).toBe(201);
    expect(documentoDtcSchema.parse(JSON.parse(criado.corpo))).toMatchObject({ matricula: 'A0001', numeroVinculo: 1 });
  });

  it('matrícula 2 repetida no pull ou já usada por outra matrícula vira divergência sem perder o pull', async () => {
    await banco().query('UPDATE importacao.pull_estado SET falhas_consecutivas = 0, suspenso_ate = NULL');
    const comMatricula2 = (indice: number, matricula2: string) => {
      const item = pessoaFicticia(indice) as { matriculas: Record<string, unknown>[] };
      item.matriculas[0].matricula_2 = matricula2;
      return item;
    };
    api.definir(comMatricula2(1, 'M2-A0001'));
    expect(await pull('incremental')).toMatchObject({ falhasConsecutivas: 0 });

    api.definir(comMatricula2(21, 'M2-A0001'));
    api.definir(comMatricula2(22, 'M2-REPETIDA'));
    api.definir(comMatricula2(23, 'M2-REPETIDA'));
    api.definir(comMatricula2(24, 'M2-A0024'));
    const depois = await pull('incremental');
    expect(depois).toMatchObject({ falhasConsecutivas: 0, suspensoAte: null });
    expect(depois.ultimoResultado).toMatch(/^Pull incremental: 4 itens lidos, /);
    const lista = await ocorrencias(depois.ultimaCargaId ?? '');
    expect(lista.filter((o) => o.tabela === 'matricula' && o.tipo === 'divergente').map((o) => o.posicao)).toEqual([
      1, 2, 3,
    ]);
    expect(lista.filter((o) => o.tabela === 'vinculo' && o.tipo === 'rejeitada').map((o) => o.posicao)).toEqual([
      1, 2, 3,
    ]);
    expect(lista.filter((o) => o.tabela === 'historico_funcional' && o.tipo === 'rejeitada')).toHaveLength(3);
    const texto = JSON.stringify(lista) + JSON.stringify(depois);
    semDadosPessoais(texto);
    for (const indice of [21, 22, 23, 24]) expect(texto).not.toContain(cpfFicticioSimulado(700000000 + indice));
    const matriculas = (
      await banco().query<{ matricula: string; matricula_2: string | null }>(
        "SELECT matricula, matricula_2 FROM nucleo.matricula WHERE matricula IN ('A0001', 'A0021', 'A0022', 'A0023', 'A0024') ORDER BY matricula",
      )
    ).rows;
    expect(matriculas).toEqual([
      { matricula: 'A0001', matricula_2: 'M2-A0001' },
      { matricula: 'A0024', matricula_2: 'M2-A0024' },
    ]);
  });

  it('pull completo não acusa como ausente o registro que veio no envio em linha recusada', async () => {
    // Pessoa existente com a própria linha inválida (nada do item é lido) e outra com só o vínculo inválido.
    const pessoaInvalida = pessoaFicticia(24) as { pessoa: Record<string, unknown> };
    pessoaInvalida.pessoa.data_nascimento = '1960-02-30';
    api.definir(pessoaInvalida);
    const vinculoInvalido = pessoaFicticia(5) as { matriculas: { vinculos: Record<string, unknown>[] }[] };
    vinculoInvalido.matriculas[0].vinculos[0].data_desligamento = '1900-01-01';
    api.definir(vinculoInvalido);
    const completo = await pull('completa');
    expect(completo).toMatchObject({ falhasConsecutivas: 0 });
    const lista = await ocorrencias(completo.ultimaCargaId ?? '');
    expect(lista.filter((o) => o.tipo === 'rejeitada').map((o) => o.tabela)).toEqual(
      expect.arrayContaining(['pessoa', 'vinculo']),
    );
    const removidas = lista.filter((o) => o.tipo === 'removida');
    // A0003 foi removida na origem e não vem no completo: continua acusada.
    expect(removidas.some((o) => o.tabela === 'matricula' && o.motivo.includes('A0003'))).toBe(true);
    const pessoa24 = (
      await banco().query<{ id: string }>('SELECT id::text FROM nucleo.pessoa WHERE cpf_hash = $1', [
        protetor.hashCpf(cpfFicticioSimulado(700000024)),
      ])
    ).rows[0].id;
    const acusadas = removidas.map((o) => o.motivo);
    expect(acusadas.filter((m) => m.includes(pessoa24))).toEqual([]);
    expect(acusadas.filter((m) => m.includes('A0024') || m.includes('A0005'))).toEqual([]);
    expect(acusadas.filter((m) => /Histórico (800024|900024|800005|900005) /.test(m))).toEqual([]);
  });
});
