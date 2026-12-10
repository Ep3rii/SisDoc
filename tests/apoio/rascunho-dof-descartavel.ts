// Apoio das suítes de API que criam rascunhos de DOF num serviço descartável (encaminhamento, gravação e
// pendências): usuários sintéticos por chave, fonte fictícia com contador próprio, cálculo de 45 anos sem
// ocorrências e a conferência pelo próprio autor.
import {
  dadosFontePreviaDofSchema,
  preconferenciaDofSchema,
  rascunhoDofSchema,
  type RascunhoDof,
} from '@sisdoc/contratos';
import { afterAll, beforeAll, expect } from 'vitest';
import type { ProtetorDados } from '../../apps/api/dist/seguranca/protecao-dados.js';
import { cpfSintetico } from './dados-sinteticos.js';
import { inserirFonteSintetica } from './fonte-sintetica.js';
import { iniciarServicoDescartavel, type ServicoDescartavel, type SessaoTeste } from './servico-descartavel';

export type PapelSintetico = 'analista' | 'coordenador' | 'admin';

/** Serviço descartável preenchido no beforeAll, com os usuários sintéticos de cada chave. */
export type ContextoDescartavel<Chave extends string = string> = {
  api: () => ServicoDescartavel;
  sessao: (chave: Chave) => SessaoTeste;
  idUsuario: (chave: Chave) => string;
  iniciar: (
    prefixo: string,
    usuarios: ReadonlyArray<readonly [Chave, PapelSintetico]>,
    opcoes?: Parameters<typeof iniciarServicoDescartavel>[1],
  ) => Promise<ServicoDescartavel>;
  encerrar: () => Promise<void>;
};

export function criarContextoDescartavel<Chave extends string = string>(): ContextoDescartavel<Chave> {
  let servico: ServicoDescartavel | undefined;
  const usuarios = new Map<Chave, { id: string; sessao: SessaoTeste }>();
  const usuario = (chave: Chave) => {
    const encontrado = usuarios.get(chave);
    if (!encontrado) throw new Error(`Usuário sintético ${chave} ausente.`);
    return encontrado;
  };
  return {
    api: () => {
      if (!servico) throw new Error('Serviço descartável indisponível.');
      return servico;
    },
    sessao: (chave) => usuario(chave).sessao,
    idUsuario: (chave) => usuario(chave).id,
    iniciar: async (prefixo, lista, opcoes) => {
      servico = await iniciarServicoDescartavel(prefixo, opcoes);
      for (const [chave, papel] of lista) usuarios.set(chave, await servico.criarUsuario(chave, papel));
      return servico;
    },
    encerrar: async () => {
      if (servico) await servico.encerrar();
    },
  };
}

/** Os 45 anos de 1980 a 2024 sem ocorrências. */
export function anosSemOcorrencias(inicio = 1980, quantidade = 45) {
  return Array.from({ length: quantidade }, (_, indice) => ({
    ano: inicio + indice,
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
}

/**
 * Fábrica de rascunhos de DOF com fonte fictícia: o CPF e a matrícula partem da base de cada suíte e o contador
 * é o mesmo para todas as fontes que ela cria.
 */
export function fabricaRascunhosDof<Chave extends string>(
  contexto: ContextoDescartavel<Chave>,
  numeracao: { baseCpf: number; prefixoMatricula: string },
) {
  let contador = 0;
  const fonte = (nome: string) => {
    contador += 1;
    return inserirFonteSintetica(contexto.api().banco, contexto.api().protetor, {
      nome,
      cpf: cpfSintetico(numeracao.baseCpf + contador),
      matricula: `${numeracao.prefixoMatricula}${contador}`,
    });
  };
  /** Cálculo de 45 anos, com o início antes da admissão quando pedido (início ajustado). */
  const calculo = async (nome: string, inicio = '1980-01-01') => {
    const { pessoaId, vinculoId } = await fonte(nome);
    return { pessoaId, vinculoId, inicio, fim: '2024-12-31', confirmacaoDados: true, anos: anosSemOcorrencias() };
  };
  const criar = async (nome: string, autor: Chave, extras: Record<string, unknown> = {}, inicio?: string) => {
    const resposta = await contexto.api().requisitar({
      metodo: 'POST',
      rota: 'documentos',
      sessao: contexto.sessao(autor),
      corpo: { calculo: await calculo(nome, inicio), admissaoEsperada: '1980-01-01', ...extras },
    });
    expect(resposta.status, resposta.corpo).toBe(201);
    return rascunhoDofSchema.parse(JSON.parse(resposta.corpo));
  };
  return { fonte, calculo, criar };
}

/** O autor abre a prévia, roda a pré-conferência e confere o próprio rascunho. */
export async function conferirPeloAutor<Chave extends string>(
  contexto: ContextoDescartavel<Chave>,
  documento: { id: string; revisao: number },
  autor: Chave,
): Promise<void> {
  const previa = await contexto.api().requisitar({
    metodo: 'GET',
    rota: `documentos/${documento.id}/dados-previa`,
    sessao: contexto.sessao(autor),
  });
  expect(previa.status, previa.corpo).toBe(200);
  const fonte = dadosFontePreviaDofSchema.parse(JSON.parse(previa.corpo));
  const relatorio = await contexto.api().requisitar({
    metodo: 'GET',
    rota: `documentos/${documento.id}/preconferencia`,
    sessao: contexto.sessao(autor),
    provaFonte: fonte.provaFonte,
  });
  expect(relatorio.status, relatorio.corpo).toBe(200);
  const pre = preconferenciaDofSchema.parse(JSON.parse(relatorio.corpo));
  const conferido = await contexto.api().requisitar({
    metodo: 'POST',
    rota: `documentos/${documento.id}/conferir`,
    sessao: contexto.sessao(autor),
    corpo: {
      revisao: documento.revisao,
      provaFonte: fonte.provaFonte,
      provaRelatorio: pre.provaRelatorio,
      confirmar: true,
    },
  });
  expect(conferido.status, conferido.corpo).toBe(201);
}

/** Decifra o motivo gravado em documentos.ajuste_campo. */
export function decifrarMotivo(protetor: ProtetorDados, linha: { id: string; motivo_cifrado: Buffer }): string {
  return JSON.parse(
    protetor
      .decifrar(linha.motivo_cifrado, {
        schema: 'documentos',
        tabela: 'ajuste_campo',
        registroId: linha.id,
        campo: 'motivo_cifrado',
      })
      .toString('utf8'),
  ) as string;
}

/** Leituras e gravações da tela única do rascunho de DOF (PATCH /documentos/:id/completo). */
export function gravacaoRascunhoDof<Chave extends string>(
  contexto: ContextoDescartavel<Chave>,
  padrao: NoInfer<Chave>,
) {
  const api = contexto.api;
  const salvar = (id: string, corpo: unknown, quem: Chave = padrao) =>
    api().requisitar({ metodo: 'PATCH', rota: `documentos/${id}/completo`, sessao: contexto.sessao(quem), corpo });
  const ler = async (id: string, quem: Chave = padrao) => {
    const resposta = await api().requisitar({ metodo: 'GET', rota: `documentos/${id}`, sessao: contexto.sessao(quem) });
    expect(resposta.status, resposta.corpo).toBe(200);
    return rascunhoDofSchema.parse(JSON.parse(resposta.corpo));
  };
  const revisaoNoBanco = async (id: string) =>
    (await api().banco.query<{ revisao: number }>('SELECT revisao FROM documentos.documento WHERE id = $1', [id]))
      .rows[0].revisao;
  const ajustes = async (id: string) => {
    const linhas = await api().banco.query<{ id: string; campo: string; motivo_cifrado: Buffer; usuario_id: string }>(
      'SELECT id, campo, motivo_cifrado, usuario_id FROM documentos.ajuste_campo WHERE documento_id = $1 ORDER BY em, campo',
      [id],
    );
    return linhas.rows.map((linha) => ({
      campo: linha.campo,
      usuarioId: linha.usuario_id,
      motivo: decifrarMotivo(api().protetor, linha),
    }));
  };
  const auditoria = async (id: string, acao: string) =>
    (
      await api().banco.query<{ detalhes: Record<string, unknown> }>(
        'SELECT detalhes FROM seguranca.auditoria WHERE acao = $1 AND entidade_id = $2 ORDER BY id',
        [acao, id],
      )
    ).rows;
  /** Corpo do cálculo para a gravação: o mesmo pedido do rascunho com um ano alterado. */
  const calculoAlterado = (rascunho: RascunhoDof, faltas = 3) => ({
    ...rascunho.entrada,
    anos: rascunho.entrada.anos.map((ano) => (ano.ano === 2000 ? { ...ano, faltas } : ano)),
  });
  return { salvar, ler, revisaoNoBanco, ajustes, auditoria, calculoAlterado };
}

/** Os cinco usuários sintéticos das suítes com dois analistas e dois coordenadores. */
export const USUARIOS_COMPLETOS = [
  ['analista', 'analista'],
  ['analista2', 'analista'],
  ['coordenador', 'coordenador'],
  ['coordenador2', 'coordenador'],
  ['admin', 'admin'],
] as const;

/** Registra o beforeAll que instala o serviço e cria os usuários, e o afterAll que o encerra. */
export function usarServicoDescartavel(
  prefixo: string,
  usuarios: ReadonlyArray<readonly [string, PapelSintetico]>,
): ContextoDescartavel {
  const contexto = criarContextoDescartavel();
  beforeAll(async () => {
    await contexto.iniciar(prefixo, usuarios);
  }, 300000);
  afterAll(async () => {
    await contexto.encerrar();
  });
  return contexto;
}
