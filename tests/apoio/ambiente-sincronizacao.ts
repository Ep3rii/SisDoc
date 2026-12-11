// Ambiente descartável das suítes do pull da API externa (spec 000-baseline, US6): cluster PostgreSQL, SisDoc
// instalado do zero, API externa simulada, uma aplicação com a sincronização configurada e outra sem ela, e três
// usuários sintéticos. Tudo em 127.0.0.1 e fictício; nada toca a Produção.
import { randomUUID } from 'node:crypto';
import {
  cargaResumoSchema,
  respostaSessaoSchema,
  situacaoSincronizacaoSchema,
  type ConfiguracaoSincronizacao,
} from '@sisdoc/contratos';
import { afterAll, beforeAll, expect } from 'vitest';
import { gerarHashSenha } from '../../apps/api/dist/seguranca/senhas.js';
import type { SincronizacaoService } from '../../apps/api/dist/sincronizacao/sincronizacao.js';
import { origemTeste } from './ambiente-servico';
import { requisitarHttp, type RespostaHttp } from './http-teste';
import {
  configuracaoSinc,
  encerrarAmbienteSincronizacao,
  novoEstadoSincronizacao,
  subirAmbienteSincronizacao,
  subirAplicacao,
  type EstadoSincronizacao,
  type Sessao,
} from './instalacao-sincronizacao';

export type { Sessao } from './instalacao-sincronizacao';

const senhaUsuarios = 'UsuarioSincFicticio!12345';

type PedidoSincronizacao = {
  metodo: 'GET' | 'POST';
  rota: string;
  corpo?: unknown;
  sessao?: Sessao;
  chave?: string;
  porta?: number;
};

function banco(estado: EstadoSincronizacao) {
  if (!estado.migrador) throw new Error('Conexão de migração indisponível.');
  return estado.migrador;
}

function sessao(estado: EstadoSincronizacao, chave: string): Sessao {
  const usuario = estado.usuarios.get(chave);
  if (!usuario) throw new Error(`Usuário sintético ${chave} ausente.`);
  return usuario.sessao;
}

async function requisitar(estado: EstadoSincronizacao, pedido: PedidoSincronizacao): Promise<RespostaHttp> {
  const conteudo = pedido.corpo === undefined ? undefined : JSON.stringify(pedido.corpo);
  return requisitarHttp(pedido.porta ?? estado.portaSinc, {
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
function pedirSincronizacao(
  estado: EstadoSincronizacao,
  tipo: string,
  quem: string,
  porta: number | undefined,
): Promise<RespostaHttp> {
  return requisitar(estado, {
    metodo: 'POST',
    rota: 'admin/sincronizacoes',
    sessao: sessao(estado, quem),
    corpo: { tipo },
    porta,
  });
}

async function criarUsuario(estado: EstadoSincronizacao, chave: string, papel: string): Promise<void> {
  const id = randomUUID();
  const matricula = `SINC-${chave.toUpperCase()}`;
  await banco(estado).query(
    `
      INSERT INTO seguranca.usuario (id, matricula, nome, senha_hash, papel, troca_senha_obrigatoria)
      VALUES ($1, $2, $3, $4, $5, false)
    `,
    [id, matricula, `Operador sintético ${chave}`, await gerarHashSenha(senhaUsuarios), papel],
  );
  const login = await requisitar(estado, {
    metodo: 'POST',
    rota: 'auth/login',
    corpo: { matricula, senha: senhaUsuarios },
  });
  expect(login.status, login.corpo).toBe(200);
  const cookie = login.headers['set-cookie']?.[0].split(';')[0];
  if (!cookie) throw new Error('Cookie sintético ausente.');
  estado.usuarios.set(chave, {
    id,
    sessao: { cookie, csrf: respostaSessaoSchema.parse(JSON.parse(login.corpo)).csrf },
  });
}

async function situacao(estado: EstadoSincronizacao, quem: string, porta: number) {
  const resposta = await requisitar(estado, {
    metodo: 'GET',
    rota: 'sincronizacao/situacao',
    sessao: sessao(estado, quem),
    porta,
  });
  expect(resposta.status, resposta.corpo).toBe(200);
  return situacaoSincronizacaoSchema.parse(JSON.parse(resposta.corpo));
}

async function pull(
  estado: EstadoSincronizacao,
  tipo: 'completa' | 'incremental',
  porta: number,
  alvo: SincronizacaoService,
) {
  const resposta = await pedirSincronizacao(estado, tipo, 'admin', porta);
  expect(resposta.status, resposta.corpo).toBe(202);
  expect(situacaoSincronizacaoSchema.parse(JSON.parse(resposta.corpo)).emAndamento).toBe(true);
  await alvo.aguardarExecucao();
  return situacao(estado, 'admin', porta);
}

async function cargasApi(estado: EstadoSincronizacao) {
  const resposta = await requisitar(estado, {
    metodo: 'GET',
    rota: 'admin/cargas?limite=50',
    sessao: sessao(estado, 'admin'),
  });
  expect(resposta.status, resposta.corpo).toBe(200);
  return (JSON.parse(resposta.corpo) as { itens: unknown[] }).itens
    .map((item) => cargaResumoSchema.parse(item))
    .filter((carga) => carga.canal === 'api');
}

async function ocorrencias(estado: EstadoSincronizacao, cargaId: string) {
  return (
    await banco(estado).query<{ tabela: string; tipo: string; motivo: string; posicao: number | null }>(
      'SELECT tabela, tipo, motivo, posicao FROM importacao.carga_ocorrencia WHERE carga_id = $1 ORDER BY id',
      [cargaId],
    )
  ).rows;
}

async function cargoDoVinculo(estado: EstadoSincronizacao, matricula: string): Promise<string> {
  return (
    await banco(estado).query<{ cargo: string }>(
      'SELECT cargo_descricao AS cargo FROM nucleo.vinculo WHERE matricula = $1 AND numero_vinculo = 1',
      [matricula],
    )
  ).rows[0].cargo;
}

/** Total de linhas de nucleo.<tabela> que atendem ao filtro (ex.: "vinculo WHERE matricula = 'A0003'"). */
async function contarNucleo(estado: EstadoSincronizacao, filtro: string, parametros: unknown[]): Promise<number> {
  return (await banco(estado).query(`SELECT count(*)::int AS total FROM nucleo.${filtro}`, parametros)).rows[0].total;
}

/** Acessos devolvidos aos testes, com os mesmos parâmetros e valores padrão de antes. */
function acessosDoAmbiente(estado: EstadoSincronizacao) {
  return {
    banco: () => banco(estado),
    sessao: (chave: string) => sessao(estado, chave),
    requisitar: (pedido: PedidoSincronizacao) => requisitar(estado, pedido),
    pedirSincronizacao: (tipo: string, quem = 'admin', porta?: number) => pedirSincronizacao(estado, tipo, quem, porta),
    subirAplicacao: (porta: number, sincronizacao: ConfiguracaoSincronizacao | undefined) =>
      subirAplicacao(estado, porta, sincronizacao),
    configuracaoSinc: (url: string, extra: Record<string, unknown> = {}) => configuracaoSinc(estado, url, extra),
    pull: (tipo: 'completa' | 'incremental', porta = estado.portaSinc, alvo = estado.servico) =>
      pull(estado, tipo, porta, alvo),
    situacao: (quem = 'analista', porta = estado.portaSinc) => situacao(estado, quem, porta),
    cargasApi: () => cargasApi(estado),
    ocorrencias: (cargaId: string) => ocorrencias(estado, cargaId),
    cargoDoVinculo: (matricula: string) => cargoDoVinculo(estado, matricula),
    contarNucleo: (filtro: string, parametros: unknown[] = []) => contarNucleo(estado, filtro, parametros),
    usuarios: estado.usuarios,
    pools: estado.pools,
  };
}

/** Registra, dentro do describe que a chama, o beforeAll e o afterAll do ambiente e devolve os acessos a ele. */
export function prepararAmbienteSincronizacao() {
  const estado = novoEstadoSincronizacao();

  beforeAll(async () => {
    await subirAmbienteSincronizacao(estado);
    for (const [chave, papel] of [
      ['analista', 'analista'],
      ['coordenador', 'coordenador'],
      ['admin', 'admin'],
    ] as const) {
      await criarUsuario(estado, chave, papel);
    }
  });

  afterAll(() => encerrarAmbienteSincronizacao(estado));

  return {
    ...acessosDoAmbiente(estado),
    get api() {
      return estado.api;
    },
    get servico() {
      return estado.servico;
    },
    get protetor() {
      return estado.protetor;
    },
    get raiz() {
      return estado.raiz;
    },
    get temporario() {
      return estado.temporario;
    },
    get arquivoToken() {
      return estado.arquivoToken;
    },
    get portaPadrao() {
      return estado.portaPadrao;
    },
  };
}
