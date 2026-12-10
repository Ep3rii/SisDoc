// Ambiente descartável das suítes do pull da API externa (spec 000-baseline, US6): cluster PostgreSQL, SisDoc
// instalado do zero, API externa simulada, uma aplicação com a sincronização configurada e outra sem ela, e três
// usuários sintéticos. Tudo em 127.0.0.1 e fictício; nada toca a Produção.
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  cargaResumoSchema,
  configuracaoSincronizacaoSchema,
  respostaSessaoSchema,
  situacaoSincronizacaoSchema,
  type Configuracao,
  type ConfiguracaoSincronizacao,
} from '@sisdoc/contratos';
import { Client, Pool } from 'pg';
import { afterAll, beforeAll, expect } from 'vitest';
import { criarAplicacao } from '../../apps/api/dist/aplicacao.js';
import { carregarConfiguracao } from '../../apps/api/dist/configuracao.js';
import { ProtetorDados } from '../../apps/api/dist/seguranca/protecao-dados.js';
import { gerarHashSenha } from '../../apps/api/dist/seguranca/senhas.js';
import { instalar } from '../../apps/api/dist/setup/instalador.js';
import type { SincronizacaoService } from '../../apps/api/dist/sincronizacao/sincronizacao.js';
import { contaServicoTeste, origemTeste, pastaInstalacaoTeste } from './ambiente-servico';
import { iniciarApiSimulada, pessoaFicticia, type ApiSimulada } from './api-simulada.js';
import { criarClusterPostgres, criarPapeisEBanco, portaLivre } from './banco-descartavel';
import { requisitarHttp, type RespostaHttp } from './http-teste';
import { itemInvalido, servicoSincronizacao, tokenFicticio, type Aplicacao } from './sincronizacao-simulada';

const senhaMigrador = 'MigracaoSincFicticia!12345';
const senhaAplicativo = 'AplicativoSincFicticio!12345';
const senhaAdmin = 'AdministradorSincFicticio!12345';
const senhaUsuarios = 'UsuarioSincFicticio!12345';

export type Sessao = { cookie: string; csrf: string };
type PedidoSincronizacao = {
  metodo: 'GET' | 'POST';
  rota: string;
  corpo?: unknown;
  sessao?: Sessao;
  chave?: string;
  porta?: number;
};

/** Registra, dentro do describe que a chama, o beforeAll e o afterAll do ambiente e devolve os acessos a ele. */
export function prepararAmbienteSincronizacao() {
  let temporario = '';
  let raiz = '';
  let pararPostgres: (() => Promise<void>) | undefined;
  let administradorBanco: Client | undefined;
  let migrador: Client | undefined;
  const pools: Pool[] = [];
  const aplicacoes: Aplicacao[] = [];
  let config: Configuracao;
  let protetor: ProtetorDados;
  let portaPadrao = 0;
  let portaSinc = 0;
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

  async function requisitar(pedido: PedidoSincronizacao): Promise<RespostaHttp> {
    const conteudo = pedido.corpo === undefined ? undefined : JSON.stringify(pedido.corpo);
    return requisitarHttp(pedido.porta ?? portaSinc, {
      metodo: pedido.metodo,
      rota: pedido.rota,
      corpo: conteudo,
      timeoutMs: 30000,
      descricao: `${pedido.metodo} ${pedido.rota}`,
      cabecalhos: {
        Origin: origemTeste,
        ...(conteudo === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...(pedido.sessao ? { Cookie: pedido.sessao.cookie, 'X-CSRF-Token': pedido.sessao.csrf } : {}),
        ...(pedido.chave === undefined ? {} : { 'Idempotency-Key': pedido.chave }),
      },
    });
  }

  /** Pede um pull pela rota de administração, sem conferir a resposta (quem chama confere). */
  function pedirSincronizacao(tipo: string, quem = 'admin', porta?: number): Promise<RespostaHttp> {
    return requisitar({ metodo: 'POST', rota: 'admin/sincronizacoes', sessao: sessao(quem), corpo: { tipo }, porta });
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
    const resposta = await pedirSincronizacao(tipo, 'admin', porta);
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

  /** Total de linhas de nucleo.<tabela> que atendem ao filtro (ex.: "vinculo WHERE matricula = 'A0003'"). */
  async function contarNucleo(filtro: string, parametros: unknown[] = []): Promise<number> {
    return (await banco().query(`SELECT count(*)::int AS total FROM nucleo.${filtro}`, parametros)).rows[0].total;
  }

  beforeAll(async () => {
    const temporarios = process.env.SISDOC_TEST_TEMP ?? os.tmpdir();
    // eslint-disable-next-line no-control-regex -- \x00-\x7f delimita a faixa ASCII; não procura caractere de controle
    if (!path.isAbsolute(temporarios) || /[^\x00-\x7f]/.test(temporarios)) {
      throw new Error(
        'Defina SISDOC_TEST_TEMP com um diretório local absoluto ASCII ou com caminho curto 8.3 existente.',
      );
    }
    process.env.SISDOC_SINCRONIZACAO_AGENDADA = 'desligado';
    process.env.SISDOC_WORKER_PDF = 'desligado';
    temporario = await mkdtemp(path.join(temporarios, 'sisdoc-sinc-'));
    raiz = path.join(await pastaInstalacaoTeste(temporario), `SisDocVerificacao-${randomUUID()}`);
    const portaBanco = await portaLivre();
    portaPadrao = await portaLivre();
    portaSinc = await portaLivre();
    const listaSenhas = path.join(temporario, 'senhas.txt');
    arquivoToken = path.join(temporario, 'token-api.txt');
    await Promise.all([
      writeFile(listaSenhas, 'SenhaComumFicticia!12345\n'),
      writeFile(arquivoToken, `${tokenFicticio}\n`),
    ]);
    ({ administrador: administradorBanco, parar: pararPostgres } = await criarClusterPostgres({
      diretorio: path.join(temporario, 'postgres'),
      porta: portaBanco,
      senhaSuperusuario: 'SuperusuarioSincFicticio!12345',
    }));
    await criarPapeisEBanco(administradorBanco, {
      migrador: 'sisdoc_migrador',
      aplicativo: 'sisdoc_aplicativo',
      banco: 'sisdoc_sinc',
      senhaMigrador,
      senhaAplicativo,
    });
    await instalar({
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
    });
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

  return {
    banco,
    sessao,
    requisitar,
    pedirSincronizacao,
    subirAplicacao,
    configuracaoSinc,
    pull,
    situacao,
    cargasApi,
    ocorrencias,
    cargoDoVinculo,
    contarNucleo,
    usuarios,
    pools,
    get api() {
      return api;
    },
    get servico() {
      return servico;
    },
    get protetor() {
      return protetor;
    },
    get raiz() {
      return raiz;
    },
    get temporario() {
      return temporario;
    },
    get arquivoToken() {
      return arquivoToken;
    },
    get portaPadrao() {
      return portaPadrao;
    },
  };
}
