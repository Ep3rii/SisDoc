// Dados e estado da API sintética de rascunhos (interface-rascunhos-*.test.ts): identificadores fictícios, o
// estado da simulação, o cálculo sintético e o contexto passado a cada tratador de rota.
import type { Request, Route } from 'playwright';
import { calcular, linhasDeclaracaoDof, REGRAS_PLANILHA } from '@sisdoc/calculo';
import {
  resultadoCalculoDofSchema,
  solicitarCalculoDofSchema,
  type RascunhoDof,
  type ResultadoCalculoDof,
  type SolicitarCalculoDof,
} from '@sisdoc/contratos';
import { cpfSintetico } from './dados-sinteticos.js';

export const pessoaId = '11111111-1111-4111-8111-111111111111';
export const vinculoId = '22222222-2222-4222-8222-222222222222';
export const usuarioId = '33333333-3333-4333-8333-333333333333';
export const documentoId = '44444444-4444-4444-8444-444444444444';
export const coordenadorId = '55555555-5555-4555-8555-555555555555';
/** Segundo coordenador ativo, listado só pelo teste da escolha preservada (revisão da fatia 10). */
export const outroCoordenadorId = '5bbbbbbb-5555-4555-8555-555555555555';
export const coordenadoresAtivos: Record<string, string> = {
  [coordenadorId]: 'Coordenador Ficticio',
  [outroCoordenadorId]: 'Outro Coordenador Ficticio',
};
export const adminId = '5aaaaaaa-5555-4555-8555-555555555555';
export const outroAnalistaId = '3bbbbbbb-3333-4333-8333-333333333333';
export const documentoOrigemId = '66666666-6666-4666-8666-666666666666';
export const emissaoOrigemId = '77777777-7777-4777-8777-777777777777';
export const csrf = 'a'.repeat(43);
export const nome = 'Pessoa Ficticia';
export const matricula = 'FICTICIA-1';

export type PapelTeste = 'analista' | 'coordenador' | 'admin';
export type Simulacao = {
  papel: PapelTeste;
  admissao: string | null;
  rascunho: RascunhoDof | null;
  autorId: string | null;
  conferido: { conferidoEm: string; conferidoPorNome: string; revisaoFonte: number } | null;
  conflito: boolean;
  falhaRede: boolean;
  falhaListagem: boolean;
  falhaPreviaConferida: boolean;
  revisaoPreviaInvalida: boolean;
  extras: number;
  erros: string[];
  escritas: number;
  anosConfirmados: number[];
  previas: number;
  revisaoFonte: number;
  adiarPrevia: boolean;
  liberarPrevia: (() => void) | null;
  adiarPreconferencia: boolean;
  liberarPreconferencia: (() => void) | null;
  adiarEmissao: boolean;
  liberarEmissao: (() => void) | null;
  devolucao: { coordenadorNome: string; devolvidoEm: string; motivo: string } | null;
  falhaConsultaDevolucao: boolean;
  adiarConsultaDevolucao: boolean;
  liberarConsultaDevolucao: (() => void) | null;
  /** Analista diferente do autor (mesmo perfil, outro usuário), para a regra de linha da conferência. */
  outroAnalista: boolean;
  ultimaCriacao: Record<string, unknown> | null;
  emissoes: Array<{ corpo: Record<string, unknown>; chave: string }>;
  /** Conferência literal devolvida pela emissão simulada (contracts/permissoes-e-emissao.md §6). */
  conferenciaEmissao: 'autor' | 'coordenador' | 'sem_conferencia' | null;
  /** Fatia 5: o tipo DOF ainda sem aprovação formal do modelo (emissao.motivo = 'modelo_sem_aprovacao' na lista). */
  modeloSemAprovacao: boolean;
  /** Fatia 10: corpos das gravações únicas (PATCH /completo), na ordem. */
  gravacoes: Array<Record<string, unknown>>;
};

export function resultadoSintetico(entrada: SolicitarCalculoDof, admissao: string): ResultadoCalculoDof {
  const resultado = calcular({
    tipo: 'DOF',
    posse: admissao,
    dataReferencia: '2026-01-01',
    regras: REGRAS_PLANILHA,
    periodos: [
      {
        inicio: entrada.inicio,
        fim: entrada.fim,
        anos: entrada.anos,
        ...(entrada.acumuladoAnterior ? { acumuladoAnterior: entrada.acumuladoAnterior } : {}),
      },
    ],
  });
  if (!resultado.sucesso) throw new Error('A fixture de cálculo é inválida.');
  const periodo = resultado.periodos[0];
  return resultadoCalculoDofSchema.parse({
    admissaoConsiderada: admissao,
    regra: {
      codigo: resultado.regras.codigo,
      versao: resultado.regras.versao,
      classificacao: resultado.regras.classificacao,
    },
    periodo: {
      inicioInformado: periodo.inicioInformado,
      inicioEfetivo: periodo.inicioEfetivo,
      fim: periodo.fim,
      linhas: periodo.linhas,
    },
    totais: resultado.totais,
    declaracao: linhasDeclaracaoDof(resultado.totais, resultado.regras),
    avisos: resultado.avisos,
  });
}

export function resumo(rascunho: RascunhoDof) {
  return {
    id: rascunho.id,
    pessoaId: rascunho.pessoaId,
    vinculoId: rascunho.vinculoId,
    nome: rascunho.nome,
    matricula: rascunho.matricula,
    revisao: rascunho.revisao,
    atualizadoEm: rascunho.atualizadoEm,
  };
}

export function fonteSintetica(rascunho: RascunhoDof, admissao: string | null, revisaoFonte: number) {
  return {
    documentoId: rascunho.id,
    revisao: rascunho.revisao,
    consultadoEm: new Date().toISOString(),
    provaFonte: (rascunho.revisao * 1000000 + revisaoFonte).toString(16).padStart(64, '0'),
    nome: rascunho.nome,
    matricula: rascunho.matricula,
    cpf: cpfSintetico(),
    nascimento: '1960-05-04',
    nomeMae: 'Mãe fictícia <img src=x>',
    regimeJuridico: 'ESTATUTARIO',
    cargo: 'Cargo fictício',
    nivel: null,
    avisoNivel: 'Referência sem hífen; confira o nível.',
    referencia: 'UNICA',
    orgao: 'Órgão fictício',
    admissao,
    numeroVinculo: 1,
    situacao: 'ATIVO',
  };
}

export function estadoInicial(): Simulacao {
  return {
    papel: 'analista',
    admissao: '1980-01-01',
    rascunho: null,
    autorId: null,
    conferido: null,
    conflito: false,
    falhaRede: false,
    falhaListagem: false,
    falhaPreviaConferida: false,
    revisaoPreviaInvalida: false,
    extras: 0,
    erros: [],
    escritas: 0,
    anosConfirmados: [],
    previas: 0,
    revisaoFonte: 1,
    adiarPrevia: false,
    liberarPrevia: null,
    adiarPreconferencia: false,
    liberarPreconferencia: null,
    adiarEmissao: false,
    liberarEmissao: null,
    devolucao: null,
    falhaConsultaDevolucao: false,
    adiarConsultaDevolucao: false,
    liberarConsultaDevolucao: null,
    outroAnalista: false,
    ultimaCriacao: null,
    emissoes: [],
    conferenciaEmissao: null,
    modeloSemAprovacao: false,
    gravacoes: [],
  };
}

/** Usuário da sessão sintética, pelo papel e pela troca de analista (outroAnalista). */
export function usuarioAtual(estado: Simulacao) {
  return estado.papel === 'coordenador'
    ? coordenadorId
    : estado.papel === 'admin'
      ? adminId
      : estado.outroAnalista
        ? outroAnalistaId
        : usuarioId;
}

export const provaRelatorio = (estado: Simulacao) => 'b'.repeat(63) + (estado.papel === 'coordenador' ? 'c' : 'd');

export async function responder(rota: Route, status: number, corpo: unknown) {
  await rota.fulfill({ status, contentType: 'application/json', body: JSON.stringify(corpo) });
}

/** Requisição corrente e estado da simulação, entregues a cada tratador na ordem da cadeia. */
export type ContextoRota = {
  rota: Route;
  requisicao: Request;
  endereco: URL;
  metodo: string;
  caminho: string;
  estado: Simulacao;
};

/** Devolvido pelo tratador quando a rota não é dele: a requisição segue para o próximo da cadeia. */
export const PROXIMA = Symbol('rota de outro tratador');

/**
 * Anos que saíram da tabela só podem sair se vierem todos em anosRemovidosConfirmados. Devolve os confirmados em
 * ordem, ou null quando a lista não confere com os anos removidos.
 */
export function anosRemovidosConfirmados(
  anteriores: Array<{ ano: number }>,
  atuais: Array<{ ano: number }>,
  informados: number[] | undefined,
): number[] | null {
  const anosAtuais = new Set(atuais.map((ano) => ano.ano));
  const removidos = anteriores
    .map((ano) => ano.ano)
    .filter((ano) => !anosAtuais.has(ano))
    .sort((a, b) => a - b);
  const confirmados = [...(informados ?? [])].sort((a, b) => a - b);
  if (removidos.length !== confirmados.length || removidos.some((ano, indice) => ano !== confirmados[indice]))
    return null;
  return confirmados;
}

/** Rascunho salvo direto na API simulada (45 anos, com processo), para as telas por perfil da fatia 2. */
export function semearRascunho(estado: Simulacao, autorId: string, extras: Partial<RascunhoDof> = {}) {
  const calculo = solicitarCalculoDofSchema.parse({
    pessoaId,
    vinculoId,
    inicio: '1980-01-01',
    fim: '2024-12-31',
    confirmacaoDados: true,
    anos: Array.from({ length: 45 }, (_, indice) => ({
      ano: 1980 + indice,
      abrangencia: 'intervalo_declarado',
      faltas: 0,
      ts: 0,
      pf: 0,
      ip: 0,
      outros: 0,
      pb: 0,
      pv: 0,
      licencaPremio: 0,
    })),
  });
  const agora = new Date().toISOString();
  estado.rascunho = {
    id: documentoId,
    pessoaId,
    vinculoId,
    nome,
    matricula,
    admissao: '1980-01-01',
    revisao: 2,
    criadoEm: agora,
    atualizadoEm: agora,
    status: 'rascunho',
    entrada: calculo,
    resultado: resultadoSintetico(calculo, '1980-01-01'),
    inicioAjustadoConfirmado: false,
    blocos: [],
    processo: '1234/5678',
    mascarasProcesso: ['####/####'],
    encaminhamento: null,
    ...extras,
  };
  estado.autorId = autorId;
}
