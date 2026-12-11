// Ciclo do ambiente descartável do pull da API externa (spec 000-baseline, US6): cluster PostgreSQL, SisDoc instalado
// do zero, API externa simulada e as aplicações em loopback; o encerramento desfaz tudo e restaura o ambiente.
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { configuracaoSincronizacaoSchema, type Configuracao, type ConfiguracaoSincronizacao } from '@sisdoc/contratos';
import { Client, Pool } from 'pg';
import { criarAplicacao } from '../../apps/api/dist/aplicacao.js';
import { carregarConfiguracao } from '../../apps/api/dist/configuracao.js';
import { ProtetorDados } from '../../apps/api/dist/seguranca/protecao-dados.js';
import { instalar } from '../../apps/api/dist/setup/instalador.js';
import type { SincronizacaoService } from '../../apps/api/dist/sincronizacao/sincronizacao.js';
import { contaServicoTeste, origemTeste, pastaInstalacaoTeste } from './ambiente-servico';
import { iniciarApiSimulada, pessoaFicticia, type ApiSimulada } from './api-simulada.js';
import { criarClusterPostgres, criarPapeisEBanco, portaLivre } from './banco-descartavel';
import { itemInvalido, servicoSincronizacao, tokenFicticio, type Aplicacao } from './sincronizacao-simulada';

const senhaMigrador = 'MigracaoSincFicticia!12345';
const senhaAplicativo = 'AplicativoSincFicticio!12345';
const senhaAdmin = 'AdministradorSincFicticio!12345';

export type Sessao = { cookie: string; csrf: string };

/** Estado do ambiente, preenchido aos poucos no beforeAll: o afterAll desfaz só o que chegou a ser criado. */
export type EstadoSincronizacao = {
  temporario: string;
  raiz: string;
  pararPostgres?: () => Promise<void>;
  administradorBanco?: Client;
  migrador?: Client;
  pools: Pool[];
  aplicacoes: Aplicacao[];
  config: Configuracao;
  protetor: ProtetorDados;
  portaPadrao: number;
  portaSinc: number;
  arquivoToken: string;
  api: ApiSimulada;
  servico: SincronizacaoService;
  usuarios: Map<string, { id: string; sessao: Sessao }>;
  agendadaAnterior: string | undefined;
  workerAnterior: string | undefined;
};

/** Estado vazio; guarda as variáveis de ambiente de agora para o afterAll restaurá-las. */
export function novoEstadoSincronizacao(): EstadoSincronizacao {
  return {
    temporario: '',
    raiz: '',
    pools: [],
    aplicacoes: [],
    portaPadrao: 0,
    portaSinc: 0,
    arquivoToken: '',
    usuarios: new Map(),
    agendadaAnterior: process.env.SISDOC_SINCRONIZACAO_AGENDADA,
    workerAnterior: process.env.SISDOC_WORKER_PDF,
  } as Partial<EstadoSincronizacao> as EstadoSincronizacao;
}

export async function subirAplicacao(
  estado: EstadoSincronizacao,
  porta: number,
  sincronizacao: ConfiguracaoSincronizacao | undefined,
): Promise<Aplicacao> {
  const { config } = estado;
  const pool = new Pool({
    host: config.banco.host,
    port: config.banco.porta,
    database: config.banco.nome,
    user: config.banco.usuario,
    password: config.banco.senha,
    max: 10,
  });
  pool.on('error', () => {});
  estado.pools.push(pool);
  const app = await criarAplicacao({ ...config, porta, ...(sincronizacao ? { sincronizacao } : {}) }, pool);
  await app.listen(porta, '127.0.0.1');
  estado.aplicacoes.push(app);
  return app;
}

export function configuracaoSinc(
  estado: EstadoSincronizacao,
  url: string,
  extra: Record<string, unknown>,
): ConfiguracaoSincronizacao {
  return configuracaoSincronizacaoSchema.parse({
    url,
    credencialArquivo: estado.arquivoToken,
    timeoutMs: 500,
    limitePagina: 2,
    esperaRepeticaoMs: 10,
    ...extra,
  });
}

/** Pastas, portas, lista de senhas, token fictício e o cluster com os papéis e o banco; devolve a porta e a lista. */
async function prepararCluster(estado: EstadoSincronizacao): Promise<{ portaBanco: number; listaSenhas: string }> {
  const temporarios = process.env.SISDOC_TEST_TEMP ?? os.tmpdir();
  // eslint-disable-next-line no-control-regex -- \x00-\x7f delimita a faixa ASCII; não procura caractere de controle
  if (!path.isAbsolute(temporarios) || /[^\x00-\x7f]/.test(temporarios)) {
    throw new Error(
      'Defina SISDOC_TEST_TEMP com um diretório local absoluto ASCII ou com caminho curto 8.3 existente.',
    );
  }
  process.env.SISDOC_SINCRONIZACAO_AGENDADA = 'desligado';
  process.env.SISDOC_WORKER_PDF = 'desligado';
  estado.temporario = await mkdtemp(path.join(temporarios, 'sisdoc-sinc-'));
  estado.raiz = path.join(await pastaInstalacaoTeste(estado.temporario), `SisDocVerificacao-${randomUUID()}`);
  const portaBanco = await portaLivre();
  estado.portaPadrao = await portaLivre();
  estado.portaSinc = await portaLivre();
  const listaSenhas = path.join(estado.temporario, 'senhas.txt');
  estado.arquivoToken = path.join(estado.temporario, 'token-api.txt');
  await Promise.all([
    writeFile(listaSenhas, 'SenhaComumFicticia!12345\n'),
    writeFile(estado.arquivoToken, `${tokenFicticio}\n`),
  ]);
  const cluster = await criarClusterPostgres({
    diretorio: path.join(estado.temporario, 'postgres'),
    porta: portaBanco,
    senhaSuperusuario: 'SuperusuarioSincFicticio!12345',
  });
  estado.administradorBanco = cluster.administrador;
  estado.pararPostgres = cluster.parar;
  await criarPapeisEBanco(cluster.administrador, {
    migrador: 'sisdoc_migrador',
    aplicativo: 'sisdoc_aplicativo',
    banco: 'sisdoc_sinc',
    senhaMigrador,
    senhaAplicativo,
  });
  return { portaBanco, listaSenhas };
}

/** Instala o SisDoc, lê a configuração e abre a conexão do migrador. */
async function instalarEConectar(estado: EstadoSincronizacao, portaBanco: number, listaSenhas: string): Promise<void> {
  await instalar({
    raiz: estado.raiz,
    porta: estado.portaPadrao,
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
  estado.config = await carregarConfiguracao(path.join(estado.raiz, 'config', 'aplicacao.json'));
  estado.protetor = new ProtetorDados(estado.config.chaves);
  estado.migrador = new Client({
    host: '127.0.0.1',
    port: portaBanco,
    database: 'sisdoc_sinc',
    user: 'sisdoc_migrador',
    password: senhaMigrador,
  });
  estado.migrador.on('error', () => {});
  await estado.migrador.connect();
}

/** Sobe o ambiente inteiro: a API simulada, a aplicação com a sincronização e a padrão (sem os usuários). */
export async function subirAmbienteSincronizacao(estado: EstadoSincronizacao): Promise<void> {
  const { portaBanco, listaSenhas } = await prepararCluster(estado);
  await instalarEConectar(estado, portaBanco, listaSenhas);
  estado.api = await iniciarApiSimulada({
    token: tokenFicticio,
    itens: [1, 2, 3, 4, 5].map((i) => pessoaFicticia(i)).concat([itemInvalido()]),
  });
  estado.servico = servicoSincronizacao(
    await subirAplicacao(estado, estado.portaSinc, configuracaoSinc(estado, estado.api.url, {})),
  );
  estado.servico.opcoesCliente = { esperar: async () => undefined };
  await subirAplicacao(estado, estado.portaPadrao, undefined);
}

function restaurarVariavel(nome: string, anterior: string | undefined): void {
  if (anterior === undefined) delete process.env[nome];
  else process.env[nome] = anterior;
}

export async function encerrarAmbienteSincronizacao(estado: EstadoSincronizacao): Promise<void> {
  const { api, migrador, administradorBanco, pararPostgres, raiz, temporario } = estado;
  restaurarVariavel('SISDOC_SINCRONIZACAO_AGENDADA', estado.agendadaAnterior);
  restaurarVariavel('SISDOC_WORKER_PDF', estado.workerAnterior);
  for (const app of estado.aplicacoes) await app.close();
  for (const pool of estado.pools) if (!pool.ended) await pool.end();
  if (api) await api.encerrar();
  if (migrador) await migrador.end();
  if (administradorBanco) await administradorBanco.end();
  if (pararPostgres) await pararPostgres();
  if (raiz && path.basename(raiz).startsWith('SisDocVerificacao-'))
    await rm(raiz, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  if (temporario && path.basename(temporario).startsWith('sisdoc-sinc-'))
    await rm(temporario, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
