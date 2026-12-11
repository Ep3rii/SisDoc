// Ambiente descartável das suítes da importação única pelo canal arquivo (spec 000-baseline, US4): cluster
// PostgreSQL, SisDoc instalado do zero, a aplicação em loopback e os usuários admin e analista. Tudo fictício.
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { relatorioCargaSchema, respostaSessaoSchema, type RelatorioCarga } from '@sisdoc/contratos';
import { afterAll, beforeAll, expect } from 'vitest';
import { z } from 'zod';
import { gerarHashSenha } from '../../apps/api/dist/seguranca/senhas.js';
import { origemTeste } from './ambiente-servico';
import { requisitarHttp } from './http-teste';
import {
  encerrarAmbienteImportacao,
  novoEstadoImportacao,
  subirAmbienteImportacao,
  type EstadoImportacao,
  type Sessao,
} from './instalacao-importacao';

export type { Sessao } from './instalacao-importacao';

// O build da API é CommonJS; um único loader mantém a identidade dos módulos internos.
const carregar = createRequire(import.meta.url);
export const { processarCarga } = carregar(
  '../../apps/api/dist/importacao/carga-nucleo.js',
) as typeof import('../../apps/api/dist/importacao/carga-nucleo.js');
export const { lerPacote } = carregar(
  '../../apps/api/dist/importacao/pacote.js',
) as typeof import('../../apps/api/dist/importacao/pacote.js');

export const senhaUsuarios = 'UsuarioImportFicticio!12345';

export const respostaCargaSchema = relatorioCargaSchema.extend({ cargaId: z.uuid().nullable() });
export type RespostaCarga = RelatorioCarga & { cargaId: string | null };
type PedidoImportacao = {
  metodo: 'GET' | 'POST';
  rota: string;
  corpo?: Buffer;
  tipoConteudo?: string;
  sessao?: Sessao;
};
type OpcoesEnvio = { gravar?: boolean; completa?: boolean; tabela?: string; usuario?: string };
type OpcoesProcessamento = { completa?: boolean; ocorrenciasLeitura?: RelatorioCarga['ocorrencias'] };
type RespostaImportacao = { status: number | undefined; corpo: string; cookie?: string };

function banco(estado: EstadoImportacao) {
  if (!estado.migrador) throw new Error('Conexão de migração indisponível.');
  return estado.migrador;
}

function sessao(estado: EstadoImportacao, chave = 'admin'): Sessao {
  const usuario = estado.usuarios.get(chave);
  if (!usuario) throw new Error(`Usuário sintético ${chave} ausente.`);
  return usuario.sessao;
}

async function requisitar(estado: EstadoImportacao, opcoes: PedidoImportacao): Promise<RespostaImportacao> {
  const resposta = await requisitarHttp(estado.portaHttps, {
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

async function criarUsuario(estado: EstadoImportacao, chave: string, papel: string): Promise<void> {
  const id = randomUUID();
  const matricula = `IMP-${chave.toUpperCase()}`;
  await banco(estado).query(
    `INSERT INTO seguranca.usuario (id, matricula, nome, senha_hash, papel, troca_senha_obrigatoria)
      VALUES ($1, $2, $3, $4, $5, false)`,
    [id, matricula, `Operador sintético ${chave}`, await gerarHashSenha(senhaUsuarios), papel],
  );
  const login = await requisitar(estado, {
    metodo: 'POST',
    rota: 'auth/login',
    tipoConteudo: 'application/json',
    corpo: Buffer.from(JSON.stringify({ matricula, senha: senhaUsuarios })),
  });
  expect(login.status, login.corpo).toBe(200);
  if (!login.cookie) throw new Error('Cookie sintético ausente.');
  estado.usuarios.set(chave, {
    id,
    sessao: { cookie: login.cookie, csrf: respostaSessaoSchema.parse(JSON.parse(login.corpo)).csrf },
  });
}

/** Resposta da carga com o relatório lido quando ela foi aceita. */
function resultadoDaCarga(resposta: RespostaImportacao) {
  return {
    status: resposta.status,
    corpo: resposta.corpo,
    relatorio: resposta.status === 200 ? respostaCargaSchema.parse(JSON.parse(resposta.corpo)) : null,
  };
}

/** Valida e, se pedido, grava o pacote pela API (fluxo da tela). */
async function enviar(estado: EstadoImportacao, conteudo: Buffer, opcoes: OpcoesEnvio) {
  const parametros = new URLSearchParams({
    modo: 'validar',
    modoCarga: opcoes.completa ? 'completa' : 'incremental',
  });
  if (opcoes.tabela) parametros.set('tabela', opcoes.tabela);
  const validacao = await requisitar(estado, {
    metodo: 'POST',
    rota: `admin/cargas?${parametros}`,
    corpo: conteudo,
    sessao: sessao(estado, opcoes.usuario),
  });
  if (validacao.status !== 200 || !opcoes.gravar) return resultadoDaCarga(validacao);
  const relatorio = respostaCargaSchema.parse(JSON.parse(validacao.corpo));
  parametros.set('modo', 'gravar');
  parametros.set('validacao', relatorio.hashPacote);
  const gravacao = await requisitar(estado, {
    metodo: 'POST',
    rota: `admin/cargas?${parametros}`,
    corpo: conteudo,
    sessao: sessao(estado, opcoes.usuario),
  });
  return resultadoDaCarga(gravacao);
}

async function gravar(
  estado: EstadoImportacao,
  conteudo: Buffer,
  opcoes: { completa?: boolean; tabela?: string },
): Promise<RespostaCarga> {
  const resposta = await enviar(estado, conteudo, { ...opcoes, gravar: true });
  expect(resposta.status, resposta.corpo).toBe(200);
  return resposta.relatorio as RespostaCarga;
}

async function contar(estado: EstadoImportacao, tabela: string): Promise<number> {
  return (await banco(estado).query(`SELECT count(*)::int AS total FROM nucleo.${tabela}`)).rows[0].total;
}

/** Processa um pacote lido direto no motor, sem gravar (transação desfeita), com todas as ocorrências. */
async function processarSemGravar(
  estado: EstadoImportacao,
  lido: ReturnType<typeof lerPacote>,
  opcoes: OpcoesProcessamento,
) {
  if (!estado.poolAplicativo) throw new Error('Pool indisponível.');
  const cliente = await estado.poolAplicativo.connect();
  try {
    await cliente.query('BEGIN');
    const { relatorio } = await processarCarga(cliente, estado.protetor, lido.pacote, {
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

/** Registra, dentro do describe que a chama, o beforeAll e o afterAll do ambiente e devolve os acessos a ele. */
export function prepararAmbienteImportacao() {
  const estado = novoEstadoImportacao();

  beforeAll(async () => {
    await subirAmbienteImportacao(estado);
    await criarUsuario(estado, 'admin', 'admin');
    await criarUsuario(estado, 'analista', 'analista');
  }, 240_000);

  afterAll(() => encerrarAmbienteImportacao(estado));

  return {
    banco: () => banco(estado),
    sessao: (chave?: string) => sessao(estado, chave),
    requisitar: (opcoes: PedidoImportacao) => requisitar(estado, opcoes),
    enviar: (conteudo: Buffer, opcoes: OpcoesEnvio = {}) => enviar(estado, conteudo, opcoes),
    gravar: (conteudo: Buffer, opcoes: { completa?: boolean; tabela?: string } = {}) =>
      gravar(estado, conteudo, opcoes),
    contar: (tabela: string) => contar(estado, tabela),
    processarSemGravar: (lido: ReturnType<typeof lerPacote>, opcoes: OpcoesProcessamento = {}) =>
      processarSemGravar(estado, lido, opcoes),
    usuarios: estado.usuarios,
    get protetor() {
      return estado.protetor;
    },
    get poolAplicativo() {
      return estado.poolAplicativo;
    },
  };
}
