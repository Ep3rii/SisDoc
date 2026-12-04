import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { calcular, linhasDeclaracaoDof, REGRAS_PLANILHA } from '@sisdoc/calculo';
import {
  atualizarRascunhoDofSchema,
  atualizarBlocosDofSchema,
  atualizarProcessoDofSchema,
  conferirDofSchema,
  confirmarInicioDofSchema,
  devolverConferidoDofSchema,
  devolverRascunhoDofSchema,
  emitirDofSchema,
  encaminharRascunhoDofSchema,
  perfilPermiteAcao,
  processoCorrespondeMascara,
  criarRascunhoDofSchema,
  recolherRascunhoDofSchema,
  resultadoCalculoDofSchema,
  solicitarCalculoDofSchema,
  type RascunhoDof,
  type ResultadoCalculoDof,
  type SolicitarCalculoDof,
} from '@sisdoc/contratos';
import { verificarVariaveisDof } from '@sisdoc/templates';
import { ROTULOS_DTC } from '@sisdoc/contratos';
import { chromium, type Browser, type Locator, type Page, type Route } from 'playwright';
import { preview, type PreviewServer } from 'vite';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { cpfSintetico } from './apoio/dados-sinteticos.js';
import { CSP_APLICACAO } from '../apps/api/dist/aplicacao.js';
import { limiteTempo } from './apoio/tempo.js';
import { consultaReferenciaValida } from './apoio/consulta-referencia.js';
import { documentoId as documentoDtcId, nomes, previaDtc } from './visual/fixtures';
import { respostaDoInicio, rotaDoInicio } from './apoio/inicio-simulado';

const pessoaId = '11111111-1111-4111-8111-111111111111';
const vinculoId = '22222222-2222-4222-8222-222222222222';
const usuarioId = '33333333-3333-4333-8333-333333333333';
const documentoId = '44444444-4444-4444-8444-444444444444';
const coordenadorId = '55555555-5555-4555-8555-555555555555';
const adminId = '5aaaaaaa-5555-4555-8555-555555555555';
const outroAnalistaId = '3bbbbbbb-3333-4333-8333-333333333333';
const documentoOrigemId = '66666666-6666-4666-8666-666666666666';
const emissaoOrigemId = '77777777-7777-4777-8777-777777777777';
const csrf = 'a'.repeat(43);
const nome = 'Pessoa Ficticia';
const matricula = 'FICTICIA-1';

type PapelTeste = 'analista' | 'coordenador' | 'admin';
type Simulacao = {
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
};

function resultadoSintetico(entrada: SolicitarCalculoDof, admissao: string): ResultadoCalculoDof {
  const resultado = calcular({
    tipo: 'DOF', posse: admissao, dataReferencia: '2026-01-01', regras: REGRAS_PLANILHA,
    periodos: [{
      inicio: entrada.inicio, fim: entrada.fim, anos: entrada.anos,
      ...(entrada.acumuladoAnterior ? { acumuladoAnterior: entrada.acumuladoAnterior } : {}),
    }],
  });
  if (!resultado.sucesso) throw new Error('A fixture de cálculo é inválida.');
  const periodo = resultado.periodos[0];
  return resultadoCalculoDofSchema.parse({
    admissaoConsiderada: admissao,
    regra: {
      codigo: resultado.regras.codigo, versao: resultado.regras.versao,
      classificacao: resultado.regras.classificacao,
    },
    periodo: {
      inicioInformado: periodo.inicioInformado, inicioEfetivo: periodo.inicioEfetivo,
      fim: periodo.fim, linhas: periodo.linhas,
    },
    totais: resultado.totais,
    declaracao: linhasDeclaracaoDof(resultado.totais, resultado.regras),
    avisos: resultado.avisos,
  });
}

function resumo(rascunho: RascunhoDof) {
  return {
    id: rascunho.id, pessoaId: rascunho.pessoaId, vinculoId: rascunho.vinculoId,
    nome: rascunho.nome, matricula: rascunho.matricula,
    revisao: rascunho.revisao, atualizadoEm: rascunho.atualizadoEm,
  };
}

function fonteSintetica(rascunho: RascunhoDof, admissao: string | null, revisaoFonte: number) {
  return {
    documentoId: rascunho.id, revisao: rascunho.revisao, consultadoEm: new Date().toISOString(),
    provaFonte: (rascunho.revisao * 1000000 + revisaoFonte).toString(16).padStart(64, '0'),
    nome: rascunho.nome, matricula: rascunho.matricula, cpf: cpfSintetico(),
    nascimento: '1960-05-04', nomeMae: 'Mãe fictícia <img src=x>', regimeJuridico: 'ESTATUTARIO',
    cargo: 'Cargo fictício', nivel: null, avisoNivel: 'Referência sem hífen; confira o nível.',
    referencia: 'UNICA', orgao: 'Órgão fictício', admissao, numeroVinculo: 1, situacao: 'ATIVO',
  };
}

async function responder(rota: Route, status: number, corpo: unknown) {
  await rota.fulfill({ status, contentType: 'application/json', body: JSON.stringify(corpo) });
}

/** Texto do motivo ligado ao botão por aria-describedby (FR-032), ou null se o botão não tem motivo visível. */
async function motivoDe(botao: Locator) {
  const descricao = await botao.getAttribute('aria-describedby');
  if (!descricao) return null;
  const motivo = botao.page().locator(`[id="${descricao}"]`);
  if (!await motivo.isVisible()) return null;
  return motivo.innerText();
}

async function simularApi(pagina: Page): Promise<Simulacao> {
  const estado: Simulacao = {
    papel: 'analista', admissao: '1980-01-01', rascunho: null, autorId: null, conferido: null,
    conflito: false, falhaRede: false, falhaListagem: false, falhaPreviaConferida: false, revisaoPreviaInvalida: false,
    extras: 0, erros: [], escritas: 0, anosConfirmados: [],
    previas: 0, revisaoFonte: 1,
    adiarPrevia: false, liberarPrevia: null, adiarPreconferencia: false, liberarPreconferencia: null,
    adiarEmissao: false, liberarEmissao: null,
    devolucao: null,
    falhaConsultaDevolucao: false,
    adiarConsultaDevolucao: false, liberarConsultaDevolucao: null,
    outroAnalista: false, ultimaCriacao: null, emissoes: [], conferenciaEmissao: null, modeloSemAprovacao: false,
  };
  const usuarioAtual = () => estado.papel === 'coordenador' ? coordenadorId
    : estado.papel === 'admin' ? adminId : estado.outroAnalista ? outroAnalistaId : usuarioId;
  /** Ações por item com a matriz real e a regra de linha da API (contracts/listas-documentos.md §1). */
  const acoesItem = (situacao: string) => {
    const pode = (acao: Parameters<typeof perfilPermiteAcao>[1]) => perfilPermiteAcao(estado.papel, acao);
    const autor = estado.autorId === usuarioAtual();
    const destinatario = estado.rascunho?.encaminhamento?.destinatarioId === usuarioAtual();
    const coordenador = estado.papel === 'coordenador';
    return {
      editar: pode('editar_rascunho') && (situacao === 'rascunhos' || situacao === 'devolvidas'),
      conferir: pode('conferir') && situacao !== 'conferidas' && (autor || (coordenador && destinatario)),
      devolver: pode('receber_encaminhamento') && ((situacao === 'encaminhadas' && destinatario && !autor)
        || (situacao === 'conferidas' && (autor || destinatario))),
      emitir: pode('emitir') && (situacao === 'conferidas' ? autor || destinatario
        : situacao === 'encaminhadas' ? destinatario && !autor : autor),
      retirarEncaminhamento: pode('editar_rascunho') && situacao === 'encaminhadas' && autor,
    };
  };
  const situacaoEmissao = () => {
    const conferencia = estado.conferenciaEmissao ?? 'sem_conferencia';
    return {
      emissaoId: emissaoOrigemId, documentoId, tipo: 'DOF', numero: 'N° 9P/2026', emitidoEm: '2026-01-03T12:00:00.000Z',
      emitidoPorNome: 'Operador Ficticio', status: 'emitido', canceladoEm: null,
      pdf: { status: 'concluido', tentativas: 1, erro: null, disponivel: true },
      autorNome: conferencia === 'coordenador' ? 'Analista Ficticio' : 'Operador Ficticio', conferencia,
      conferidoPorNome: conferencia === 'sem_conferencia' ? null : conferencia === 'autor' ? 'Operador Ficticio' : 'Coordenador Revisor Ficticio',
      conferidoEm: conferencia === 'sem_conferencia' ? null : '2026-01-02T15:00:00.000Z',
    };
  };
  const provaRelatorio = () => 'b'.repeat(63) + (estado.papel === 'coordenador' ? 'c' : 'd');
  await pagina.route('**/api/v1/**', async (rota) => {
    try {
      const requisicao = rota.request();
      const endereco = new URL(requisicao.url());
      const metodo = requisicao.method();
      const caminho = endereco.pathname;
      if (caminho === '/api/v1/auth/me') {
        return responder(rota, 200, {
          usuario: {
            id: usuarioAtual(),
            matricula: 'OPERADOR-FICTICIO', nome: 'Operador Ficticio',
            papel: estado.papel, trocaSenhaObrigatoria: false,
          },
          csrf,
        });
      }
      if (caminho === '/api/v1/admin/usuarios') {
        return responder(rota, 200, { itens: [], proximoCursor: null });
      }
      if (caminho === '/api/v1/notificacoes/declaracoes') {
        return responder(rota, 200, { encaminhados: estado.rascunho?.encaminhamento && !estado.conferido ? 1 : 0, retornos: estado.devolucao ? 1 : 0 });
      }
      if (caminho === `/api/v1/servidores/${pessoaId}/historico`) {
        return responder(rota, 200, { itens: [], proximoCursor: null,
          totais: { registros: 0, proventosPagos: '0.00', descontosPagos: '0.00', proventosEstornados: '0.00', descontosEstornados: '0.00' } });
      }
      if (rotaDoInicio(caminho)) return responder(rota, 200, respostaDoInicio(caminho));
      if (caminho === '/api/v1/sincronizacao/situacao') {
        return responder(rota, 200, { configurada: false, intervaloMinutos: null, horarios: null, emAndamento: false, ultimoSucessoEm: null, ultimaTentativaEm: null, proximoPrevistoEm: null, ultimoResultado: null, ultimaCargaId: null, falhasConsecutivas: 0, suspensoAte: null, avisoAtraso: false });
      }
      if (caminho === '/api/v1/servidores') {
        return responder(rota, 200, {
          itens: [{ pessoaId, vinculoId, nome, cpfMascarado: '***.000.001-**', matricula, numeroVinculo: 1, situacao: 'ATIVO', cargo: 'Cargo fictício', orgao: 'Órgão fictício' }],
          proximoCursor: null,
        });
      }
      if (caminho === '/api/v1/emissoes' && metodo === 'GET') {
        return responder(rota, 200, { proximoCursor: null,
          itens: [{ exclusaoEmAndamento: false, emissaoId: emissaoOrigemId, documentoId: documentoOrigemId, tipo: 'DOF', numero: 'DOF/2026/7',
            emitidoEm: '2026-01-02T12:00:00.000Z', emitidoPorNome: 'Coordenador Ficticio', autorNome: 'Autor fictício', conferencia: 'coordenador', conferidoPorNome: 'Conferente fictício', conferidoEm: '2026-01-02T11:00:00.000Z', status: 'emitido', canceladoEm: null,
            pdf: { status: 'concluido', tentativas: 1, erro: null, disponivel: true }, nome, matricula, revisao: 3,
            podeCopiar: true, podeCancelar: false, podeBaixar: true, podeExcluir: false }] });
      }
      if (caminho === `/api/v1/servidores/${pessoaId}/documentos`) {
        return responder(rota, 200, { itens: [], proximoCursor: null });
      }
      if (caminho === `/api/v1/servidores/${pessoaId}` || caminho === `/api/v1/servidores/${pessoaId}/ficha`) {
        return responder(rota, 200, {
          pessoa: { id: pessoaId, nome, cpf: cpfSintetico() },
          matriculas: [{ matricula, matricula2: null, vinculos: [{
            id: vinculoId, numeroVinculo: 1, situacao: 'ATIVO', categoria: null, regimeJuridico: 'ESTATUTARIO', tipoVinculo: null,
            cargo: 'Cargo fictício', classe: null, nivel: null, referencia: 'UNICA', setor: null, orgao: 'Órgão fictício',
            unidadeExercicio: null, turno: null, jornadaSemanal: null, admissao: estado.admissao ?? '1980-01-01', desligamento: null,
          }] }],
          ...(caminho.endsWith('/ficha') ? { dependentes: [], totalVinculos: 1, totalHistoricoFuncional: 2 } : {}),
        });
      }
      if (caminho === `/api/v1/servidores/${pessoaId}/referencias` && metodo === 'GET') {
        if (!consultaReferenciaValida(requisicao.url())) return responder(rota, 400, { detail: 'Consulta de referências inválida.' });
        return responder(rota, 200, {
          pessoaId, vinculoId, revisaoPessoa: '1', revisaoVinculo: '1',
          cadastro: {
            nome, cpf: cpfSintetico(), nascimento: '1960-05-04', nomeMae: 'Mãe fictícia <img src=x>', nomePai: null,
            pisPasep: null, rgNumero: null, rgOrgao: null, rgExpedicao: null, tituloEleitor: null, endereco: null,
            matricula, numeroVinculo: 1, situacao: 'ATIVO', regimeJuridico: 'ESTATUTARIO', cargo: 'Cargo fictício', classe: null, nivel: null, referencia: 'UNICA',
            setor: null, orgaoCodigo: null, orgao: 'Órgão fictício', admissao: estado.admissao, desligamento: null,
          },
          pessoa: { Nome: nome }, registros: [], proximoCursor: null,
        });
      }
      if (metodo !== 'GET' && requisicao.headers()['x-csrf-token'] !== csrf) {
        return responder(rota, 403, { detail: 'CSRF inválido na fixture.' });
      }
      if (caminho === '/api/v1/calculos' && metodo === 'POST') {
        if (!estado.admissao) return responder(rota, 400, { detail: 'Admissão ausente na fixture.' });
        return responder(rota, 200, resultadoSintetico(solicitarCalculoDofSchema.parse(requisicao.postDataJSON()), estado.admissao));
      }
      if (caminho.startsWith('/api/v1/documentos') && !['analista', 'coordenador', 'admin'].includes(estado.papel)) {
        return responder(rota, 403, { detail: 'Perfil sem permissão para rascunhos.' });
      }
      if (caminho === '/api/v1/documentos/coordenadores' && metodo === 'GET') {
        return responder(rota, 200, {
          itens: [{ id: coordenadorId, nome: 'Coordenador Ficticio', matricula: 'COORD-FICTICIO' }],
          proximoCursor: null,
        });
      }
      if (caminho === '/api/v1/documentos/lista' && metodo === 'GET') {
        if (estado.falhaListagem) return responder(rota, 503, { detail: 'Falha sintética de listagem.' });
        const rascunho = estado.rascunho;
        const situacao = estado.conferido ? 'conferidas' : rascunho?.encaminhamento ? 'encaminhadas'
          : estado.devolucao ? 'devolvidas' : 'rascunhos';
        const conferenciaDof = rascunho && estado.conferido ? {
          ...resumo(rascunho), autorNome: 'Analista Ficticio',
          conferidoPorNome: estado.conferido.conferidoPorNome, conferidoEm: estado.conferido.conferidoEm,
          fonteSelecionadaAlterada: estado.conferido.revisaoFonte !== estado.revisaoFonte,
        } : null;
        const visivel = estado.papel === 'admin' || estado.autorId === usuarioAtual()
          || (estado.papel === 'coordenador' && (situacao === 'rascunhos' || rascunho?.encaminhamento?.destinatarioId === usuarioAtual()));
        const extras = Array.from({ length: estado.extras }, (_, indice) => ({
          id: `aaaaaaaa-aaaa-4aaa-8aaa-${String(indice + 1).padStart(12, '0')}`,
          pessoaId, vinculoId, nome: `Pessoa fictícia ${String(indice + 1).padStart(2, '0')}`, matricula,
          revisao: 1, atualizadoEm: new Date(Date.UTC(2026, 0, 1, 12, indice)).toISOString(),
          tipo: 'DOF', numeroVinculo: 1, autorNome: 'Analista Ficticio', situacao: 'rascunhos', somenteLeitura: estado.papel === 'admin',
          conferenciaDof: null, acoes: { editar: perfilPermiteAcao(estado.papel, 'editar_rascunho'), conferir: false, devolver: false,
            emitir: false, retirarEncaminhamento: false },
          encaminhamento: null, devolucao: null, conferencia: null, emissao: null,
        }));
        // Campos da fatia 5 (contracts/listas-documentos.md §1): quem devolveu e quando, sem o motivo; destinatário;
        // conferência literal; elegibilidade da emissão calculada na leitura.
        const camposFatia5 = {
          encaminhamento: rascunho?.encaminhamento
            ? { destinatarioNome: rascunho.encaminhamento.destinatarioNome, encaminhadoEm: rascunho.encaminhamento.encaminhadoEm } : null,
          devolucao: situacao === 'devolvidas' && estado.devolucao
            ? { devolvidoPorNome: estado.devolucao.coordenadorNome, devolvidoEm: estado.devolucao.devolvidoEm } : null,
          conferencia: estado.conferido ? { conferidoPorNome: estado.conferido.conferidoPorNome, conferidoEm: estado.conferido.conferidoEm,
            peloAutor: estado.conferido.conferidoPorNome === 'Operador Ficticio' && estado.autorId === usuarioAtual() } : null,
          emissao: situacao !== 'conferidas' || !estado.conferido ? null
            : estado.conferido.revisaoFonte !== estado.revisaoFonte ? { elegivel: false, motivo: 'dados_mudaram' }
            : estado.modeloSemAprovacao ? { elegivel: false, motivo: 'modelo_sem_aprovacao' } : { elegivel: true, motivo: null },
        };
        const todos = endereco.searchParams.get('grupo') === 'DOF' ? [
          ...(rascunho && visivel ? [{ ...resumo(rascunho), tipo: 'DOF', numeroVinculo: 1, autorNome: 'Analista Ficticio', situacao, conferenciaDof,
            somenteLeitura: estado.papel === 'admin' || (situacao === 'encaminhadas' && estado.autorId !== usuarioAtual()),
            acoes: acoesItem(situacao), ...camposFatia5 }] : []),
          ...extras,
        ] : [];
        const aba = endereco.searchParams.get('aba') ?? 'rascunhos';
        const campos = { nome: 'nome', matricula: 'matricula', autor: 'autorNome', situacao: 'situacao', atualizadoEm: 'atualizadoEm' } as const;
        const criterio = endereco.searchParams.get('ordem');
        const campo = criterio === 'nome' || criterio === 'matricula' || criterio === 'autor' || criterio === 'situacao'
          ? campos[criterio] : 'atualizadoEm';
        const ordenados = todos.filter((item) => item.situacao === aba).sort((a, b) =>
          (endereco.searchParams.get('direcao') === 'asc' ? 1 : -1) * a[campo].localeCompare(b[campo]) || a.id.localeCompare(b.id));
        const paginaAtual = Number(endereco.searchParams.get('pagina') ?? 1);
        return responder(rota, 200, {
          itens: ordenados.slice((paginaAtual - 1) * 50, paginaAtual * 50),
          contagens: Object.fromEntries(['rascunhos', 'encaminhadas', 'devolvidas', 'conferidas']
            .map((aba) => [aba, todos.filter((item) => item.situacao === aba).length])),
          total: ordenados.length, totalPaginas: Math.ceil(ordenados.length / 50), pagina: paginaAtual,
        });
      }
      if (caminho === '/api/v1/documentos/encaminhados' && metodo === 'GET') {
        if (estado.papel !== 'coordenador') return responder(rota, 403, { detail: 'Perfil sem permissão.' });
        const encaminhamento = estado.rascunho?.encaminhamento;
        const itens = estado.rascunho && !estado.conferido && encaminhamento?.destinatarioId === coordenadorId
          ? [{ ...resumo(estado.rascunho), autorNome: 'Analista Ficticio', encaminhadoEm: encaminhamento.encaminhadoEm }]
          : [];
        return responder(rota, 200, { itens, proximoCursor: null });
      }
      if (caminho === '/api/v1/documentos/conferidos' && metodo === 'GET') {
        const itens = estado.rascunho && estado.conferido
          && (estado.autorId === usuarioAtual() || estado.rascunho.encaminhamento?.destinatarioId === usuarioAtual())
          ? [{
            ...resumo(estado.rascunho), autorNome: 'Analista Ficticio',
            conferidoPorNome: estado.conferido.conferidoPorNome, conferidoEm: estado.conferido.conferidoEm,
            fonteSelecionadaAlterada: estado.conferido.revisaoFonte !== estado.revisaoFonte,
          }] : [];
        return responder(rota, 200, { itens, proximoCursor: null });
      }
      if (caminho === '/api/v1/documentos' && metodo === 'GET') {
        if (estado.falhaListagem) return responder(rota, 503, { detail: 'Falha sintética de listagem.' });
        const extras = Array.from({ length: estado.extras }, (_, indice) => ({
          id: `aaaaaaaa-aaaa-4aaa-8aaa-${String(indice + 1).padStart(12, '0')}`,
          pessoaId, vinculoId, nome: `Pessoa fictícia ${indice + 1}`, matricula,
          revisao: 1, atualizadoEm: '2026-01-01T12:00:00.000Z',
        }));
        const itens = [...(estado.rascunho && !estado.conferido && estado.autorId === usuarioAtual() ? [resumo(estado.rascunho)] : []), ...extras]
          .sort((a, b) => a.id.localeCompare(b.id));
        const cursor = endereco.searchParams.get('cursor');
        const seguintes = itens.filter((item) => !cursor || item.id > cursor);
        const paginaAtual = seguintes.slice(0, 25);
        return responder(rota, 200, {
          itens: paginaAtual, proximoCursor: seguintes.length > 25 ? paginaAtual[24].id : null,
        });
      }
      if (caminho === '/api/v1/documentos' && metodo === 'POST') {
        estado.ultimaCriacao = requisicao.postDataJSON() as Record<string, unknown>;
        const dados = criarRascunhoDofSchema.parse(estado.ultimaCriacao);
        if (!estado.admissao || estado.admissao !== dados.admissaoEsperada) {
          return responder(rota, 409, { detail: 'A admissão do vínculo mudou.' });
        }
        const agora = new Date().toISOString();
        estado.rascunho = {
          id: documentoId, pessoaId, vinculoId, nome, matricula, admissao: estado.admissao,
          revisao: 1, criadoEm: agora, atualizadoEm: agora, status: 'rascunho',
          entrada: dados.calculo, resultado: resultadoSintetico(dados.calculo, estado.admissao),
          inicioAjustadoConfirmado: false, blocos: [], processo: null,
          mascarasProcesso: ['####/####'], encaminhamento: null,
        };
        estado.autorId = usuarioAtual();
        estado.escritas += 1;
        return responder(rota, 201, estado.rascunho);
      }
      if (caminho === `/api/v1/documentos/${documentoId}` && metodo === 'GET' && estado.rascunho && !estado.conferido) {
        // Como a API: o admin lê tudo; o rascunho não encaminhado é compartilhado entre os perfis de edição.
        if (estado.papel !== 'admin' && estado.autorId !== usuarioAtual()
            && estado.rascunho.encaminhamento && estado.rascunho.encaminhamento.destinatarioId !== usuarioAtual()) {
          return responder(rota, 404, { detail: 'Rascunho não encontrado.' });
        }
        return responder(rota, 200, { ...estado.rascunho, admissao: estado.admissao });
      }
      if (caminho === `/api/v1/documentos/${documentoId}/ultima-devolucao` && metodo === 'GET' && estado.rascunho) {
        if (estado.autorId !== usuarioAtual() && (estado.papel === 'admin' || estado.rascunho.encaminhamento)) {
          return responder(rota, 404, { detail: 'Rascunho não encontrado.' });
        }
        if (estado.falhaConsultaDevolucao) return responder(rota, 503, { detail: 'Falha sintética de devolução.' });
        const resposta = { documentoId, revisao: estado.rascunho.revisao, devolucao: estado.devolucao };
        if (estado.adiarConsultaDevolucao) {
          await new Promise<void>((resolve) => { estado.liberarConsultaDevolucao = resolve; });
        }
        return responder(rota, 200, resposta);
      }
      if (caminho === `/api/v1/documentos/${documentoId}/dados-previa` && metodo === 'GET' && estado.rascunho) {
        if (estado.falhaRede) return rota.abort('failed');
        estado.previas += 1;
        const fonte = fonteSintetica(estado.rascunho, estado.admissao, estado.revisaoFonte);
        if (estado.adiarPrevia) {
          await new Promise<void>((resolve) => { estado.liberarPrevia = resolve; });
        }
        return responder(rota, 200, fonte);
      }
      if (caminho === `/api/v1/documentos/${documentoId}/dados-previa-conferida`
          && metodo === 'GET' && estado.conferido && estado.rascunho) {
        if (estado.falhaPreviaConferida) return responder(rota, 503, { detail: 'Falha sintética de prévia.' });
        const revisao = estado.rascunho.revisao + (estado.revisaoPreviaInvalida ? 1 : 0);
        const fonte = fonteSintetica({ ...estado.rascunho, revisao }, estado.admissao, estado.revisaoFonte);
        return responder(rota, 200, {
          documentoId, revisao, status: 'conferido', nome, matricula,
          resultado: estado.rascunho.resultado, blocos: estado.rascunho.blocos, processo: estado.rascunho.processo,
          fonte, fonteSelecionadaAlterada: estado.conferido.revisaoFonte !== estado.revisaoFonte,
        });
      }
      if (caminho === `/api/v1/documentos/${documentoId}/preconferencia` && metodo === 'GET' && estado.rascunho) {
        const provaFonte = requisicao.headers()['x-sisdoc-fonte-dof'];
        const fonte = fonteSintetica(estado.rascunho, estado.admissao, estado.revisaoFonte);
        if (provaFonte !== undefined && provaFonte !== fonte.provaFonte) {
          return responder(rota, 409, { detail: 'A fonte ou a revisão do rascunho mudou desde a prévia. Feche e reabra a prévia antes de verificar.' });
        }
        const variaveis = verificarVariaveisDof({
          ...estado.rascunho, fonte,
        });
        const resposta = {
          documentoId, revisao: estado.rascunho.revisao, verificadoEm: new Date().toISOString(),
          status: 'nao_conferido', conferenciaDisponivel: true, fontePreviaValidada: provaFonte !== undefined,
          provaRelatorio: provaFonte === undefined ? null : provaRelatorio(),
          bloqueios: [
            ...(!estado.rascunho.processo ? [{ codigo: 'processo_ausente', mensagem: 'Informe o número do processo.' }] : []),
            ...(variaveis.indisponiveis.length ? [{ codigo: 'variaveis_ausentes', mensagem: 'Há variáveis indisponíveis.' }] : []),
            ...(variaveis.malformadas ? [{ codigo: 'variaveis_malformadas', mensagem: 'Há expressões malformadas.' }] : []),
            ...(estado.rascunho.entrada.inicio < estado.rascunho.resultado.admissaoConsiderada
              && !estado.rascunho.inicioAjustadoConfirmado
              ? [{ codigo: 'inicio_ajustado_sem_confirmacao', mensagem: 'Confirme o ajuste do início.' }] : []),
          ],
          avisos: [
            { codigo: 'aprovacao_modelo_nao_verificada', mensagem: 'A aprovação do modelo ainda não foi verificada.' },
            { codigo: 'regra_provisoria', mensagem: 'A regra é provisória.' },
          ],
        };
        if (estado.adiarPreconferencia) {
          await new Promise<void>((resolve) => { estado.liberarPreconferencia = resolve; });
        }
        return responder(rota, 200, resposta);
      }
      if (caminho === `/api/v1/documentos/${documentoId}/conferir` && metodo === 'POST' && estado.rascunho && !estado.conferido) {
        if (estado.falhaRede) return rota.abort('failed');
        // Regra de linha da API (R14): confere o autor ou o coordenador destinatário; outro analista recebe 404.
        if (estado.autorId !== usuarioAtual() && !(estado.papel === 'coordenador'
            && estado.rascunho.encaminhamento?.destinatarioId === usuarioAtual())) {
          return responder(rota, 404, { detail: 'Rascunho não encontrado para conferência.' });
        }
        const dados = conferirDofSchema.parse(requisicao.postDataJSON());
        const fonte = fonteSintetica(estado.rascunho, estado.admissao, estado.revisaoFonte);
        if (dados.revisao !== estado.rascunho.revisao || dados.provaFonte !== fonte.provaFonte
            || dados.provaRelatorio !== provaRelatorio() || !estado.rascunho.processo) {
          return responder(rota, 409, { detail: 'A fonte ou as pendências mudaram. Reabra e verifique novamente.' });
        }
        const conferidoEm = new Date().toISOString();
        estado.rascunho = { ...estado.rascunho, revisao: estado.rascunho.revisao + 1, atualizadoEm: conferidoEm };
        estado.conferido = { conferidoEm, conferidoPorNome: 'Operador Ficticio', revisaoFonte: estado.revisaoFonte };
        estado.escritas += 1;
        return responder(rota, 201, { documentoId, revisao: estado.rascunho.revisao, status: 'conferido', conferidoEm });
      }
      if (caminho === `/api/v1/documentos/${documentoId}/devolver-conferido`
          && metodo === 'POST' && estado.rascunho && estado.conferido) {
        if (estado.falhaRede) return rota.abort('failed');
        if (estado.papel !== 'coordenador') return responder(rota, 403, { detail: 'Perfil sem permissão.' });
        const dados = devolverConferidoDofSchema.parse(requisicao.postDataJSON());
        if (dados.revisao !== estado.rascunho.revisao) return responder(rota, 409, { detail: 'A revisão mudou.' });
        const devolvidoEm = new Date().toISOString();
        estado.devolucao = { coordenadorNome: 'Operador Ficticio', devolvidoEm, motivo: dados.motivo };
        estado.rascunho = {
          ...estado.rascunho, revisao: estado.rascunho.revisao + 1, atualizadoEm: devolvidoEm, encaminhamento: null,
        };
        estado.conferido = null;
        estado.escritas += 1;
        return responder(rota, 201, { documentoId, revisao: estado.rascunho.revisao, status: 'rascunho', devolvidoEm });
      }
      if (caminho === `/api/v1/documentos/${documentoId}/emitir` && metodo === 'POST' && estado.rascunho) {
        if (estado.papel !== 'coordenador') return responder(rota, 403, { detail: 'Seu perfil não permite esta ação.' });
        const corpo = emitirDofSchema.parse(requisicao.postDataJSON());
        estado.emissoes.push({ corpo, chave: requisicao.headers()['idempotency-key'] ?? '' });
        if (corpo.revisao !== estado.rascunho.revisao) return responder(rota, 409, { detail: 'A revisão da DOF mudou.' });
        if (!estado.conferido && (!corpo.provaRelatorio || corpo.revisaoConfirmada !== true)) {
          return responder(rota, 400, { detail: 'Revise a prévia e confirme antes de emitir.' });
        }
        if (estado.adiarEmissao) {
          await new Promise<void>((resolve) => { estado.liberarEmissao = resolve; });
        }
        estado.escritas += 1;
        return responder(rota, 200, situacaoEmissao());
      }
      if (caminho === `/api/v1/emissoes/${emissaoOrigemId}` && metodo === 'GET') {
        return responder(rota, 200, situacaoEmissao());
      }
      if (caminho === `/api/v1/documentos/${documentoId}/confirmar-inicio` && metodo === 'POST' && estado.rascunho) {
        if (estado.falhaRede) return rota.abort('failed');
        const dados = confirmarInicioDofSchema.parse(requisicao.postDataJSON());
        if (estado.conflito || dados.revisao !== estado.rascunho.revisao || estado.rascunho.encaminhamento
            || estado.admissao !== estado.rascunho.resultado.admissaoConsiderada) {
          return responder(rota, 409, { detail: 'O rascunho ou a admissão mudou; reabra antes de confirmar.' });
        }
        if (estado.rascunho.entrada.inicio >= estado.rascunho.resultado.admissaoConsiderada) {
          return responder(rota, 400, { detail: 'Este rascunho não possui início ajustado.' });
        }
        estado.rascunho = {
          ...estado.rascunho, revisao: estado.rascunho.revisao + 1,
          atualizadoEm: new Date().toISOString(), inicioAjustadoConfirmado: true,
        };
        estado.escritas += 1;
        return responder(rota, 201, estado.rascunho);
      }
      if (caminho === `/api/v1/documentos/${documentoId}/encaminhar` && metodo === 'POST' && estado.rascunho) {
        if (estado.falhaRede) return rota.abort('failed');
        const dados = encaminharRascunhoDofSchema.parse(requisicao.postDataJSON());
        if (estado.conflito || dados.revisao !== estado.rascunho.revisao || estado.rascunho.encaminhamento) {
          return responder(rota, 409, { detail: 'O rascunho foi alterado; reabra-o antes de continuar.' });
        }
        if (dados.destinatarioId !== coordenadorId) {
          return responder(rota, 400, { detail: 'Selecione um coordenador ativo.' });
        }
        estado.rascunho = {
          ...estado.rascunho, revisao: estado.rascunho.revisao + 1, atualizadoEm: new Date().toISOString(),
          encaminhamento: {
            destinatarioId: coordenadorId, destinatarioNome: 'Coordenador Ficticio',
            destinatarioDisponivel: true, encaminhadoEm: new Date().toISOString(),
          },
        };
        estado.escritas += 1;
        return responder(rota, 201, estado.rascunho);
      }
      if (caminho === `/api/v1/documentos/${documentoId}/recolher` && metodo === 'POST' && estado.rascunho) {
        if (estado.falhaRede) return rota.abort('failed');
        const dados = recolherRascunhoDofSchema.parse(requisicao.postDataJSON());
        if (estado.conflito || dados.revisao !== estado.rascunho.revisao || !estado.rascunho.encaminhamento) {
          return responder(rota, 409, { detail: 'O rascunho foi alterado; reabra-o antes de continuar.' });
        }
        estado.rascunho = {
          ...estado.rascunho, revisao: estado.rascunho.revisao + 1,
          atualizadoEm: new Date().toISOString(), encaminhamento: null,
        };
        estado.escritas += 1;
        return responder(rota, 201, estado.rascunho);
      }
      if (caminho === `/api/v1/documentos/${documentoId}/devolver` && metodo === 'POST' && estado.rascunho) {
        if (estado.falhaRede) return rota.abort('failed');
        const dados = devolverRascunhoDofSchema.parse(requisicao.postDataJSON());
        if (estado.papel !== 'coordenador' || estado.autorId === usuarioAtual()
            || estado.rascunho.encaminhamento?.destinatarioId !== usuarioAtual()) {
          return responder(rota, 404, { detail: 'Rascunho não encontrado.' });
        }
        if (estado.conflito || dados.revisao !== estado.rascunho.revisao) {
          return responder(rota, 409, { detail: 'O rascunho foi alterado; reabra-o antes de continuar.' });
        }
        const devolvidoEm = new Date().toISOString();
        estado.devolucao = { coordenadorNome: 'Coordenador Ficticio', devolvidoEm, motivo: dados.motivo };
        estado.rascunho = {
          ...estado.rascunho, revisao: estado.rascunho.revisao + 1,
          atualizadoEm: devolvidoEm, encaminhamento: null,
        };
        estado.escritas += 1;
        return responder(rota, 201, { documentoId, revisao: estado.rascunho.revisao, devolvidoEm });
      }
      if (caminho === `/api/v1/documentos/${documentoId}/blocos` && metodo === 'PATCH' && estado.rascunho) {
        if (estado.falhaRede) return rota.abort('failed');
        const dados = atualizarBlocosDofSchema.parse(requisicao.postDataJSON());
        if (estado.conflito || dados.revisao !== estado.rascunho.revisao || estado.rascunho.encaminhamento) {
          return responder(rota, 409, { detail: 'O rascunho foi alterado; reabra-o antes de continuar.' });
        }
        estado.rascunho = {
          ...estado.rascunho, revisao: estado.rascunho.revisao + 1,
          atualizadoEm: new Date().toISOString(), blocos: dados.blocos,
        };
        estado.escritas += 1;
        return responder(rota, 200, estado.rascunho);
      }
      if (caminho === `/api/v1/documentos/${documentoId}/processo` && metodo === 'PATCH' && estado.rascunho) {
        if (estado.falhaRede) return rota.abort('failed');
        const dados = atualizarProcessoDofSchema.parse(requisicao.postDataJSON());
        if (estado.conflito || dados.revisao !== estado.rascunho.revisao || estado.rascunho.encaminhamento) {
          return responder(rota, 409, { detail: 'O rascunho foi alterado; reabra-o antes de continuar.' });
        }
        const processoNovo = dados.processo;
        if (processoNovo !== null
            && !estado.rascunho.mascarasProcesso.some((mascara) => processoCorrespondeMascara(processoNovo, mascara))) {
          return responder(rota, 400, { detail: 'O número do processo não corresponde às máscaras configuradas.' });
        }
        estado.rascunho = {
          ...estado.rascunho, revisao: estado.rascunho.revisao + 1,
          atualizadoEm: new Date().toISOString(), processo: dados.processo,
        };
        estado.escritas += 1;
        return responder(rota, 200, estado.rascunho);
      }
      if (caminho === `/api/v1/documentos/${documentoId}` && metodo === 'PATCH' && estado.rascunho) {
        if (estado.falhaRede) return rota.abort('failed');
        const dados = atualizarRascunhoDofSchema.parse(requisicao.postDataJSON());
        if (estado.conflito || dados.revisao !== estado.rascunho.revisao || estado.rascunho.encaminhamento) {
          return responder(rota, 409, { detail: 'O rascunho foi alterado; reabra-o antes de continuar.' });
        }
        if (!estado.admissao || estado.admissao !== dados.admissaoEsperada) {
          return responder(rota, 409, { detail: 'A admissão do vínculo mudou.' });
        }
        const anosAtuais = new Set(dados.calculo.anos.map((ano) => ano.ano));
        const removidos = estado.rascunho.entrada.anos.map((ano) => ano.ano)
          .filter((ano) => !anosAtuais.has(ano)).sort((a, b) => a - b);
        const confirmados = [...(dados.anosRemovidosConfirmados ?? [])].sort((a, b) => a - b);
        if (removidos.length !== confirmados.length || removidos.some((ano, indice) => ano !== confirmados[indice])) {
          return responder(rota, 400, { detail: 'Confirme explicitamente todos os anos removidos do rascunho.' });
        }
        estado.anosConfirmados = confirmados;
        estado.rascunho = {
          ...estado.rascunho, admissao: estado.admissao, revisao: estado.rascunho.revisao + 1,
          atualizadoEm: new Date().toISOString(), entrada: dados.calculo,
          resultado: resultadoSintetico(dados.calculo, estado.admissao), inicioAjustadoConfirmado: false,
        };
        estado.escritas += 1;
        return responder(rota, 200, estado.rascunho);
      }
      if (caminho === `/api/v1/documentos/${documentoOrigemId}/copia` && metodo === 'POST') {
        if (!estado.admissao) return responder(rota, 400, { detail: 'Admissão ausente na fixture.' });
        const calculo = solicitarCalculoDofSchema.parse({ pessoaId, vinculoId, inicio: estado.admissao, fim: `${estado.admissao.slice(0, 4)}-12-31`,
          confirmacaoDados: true, anos: [{ ano: Number(estado.admissao.slice(0, 4)), abrangencia: estado.admissao.endsWith('-01-01') ? 'ano_civil' : 'intervalo_declarado', faltas: 0, ts: 0, pf: 0, ip: 0, outros: 0, pb: 0, pv: 0, licencaPremio: 0 }] });
        const agora = new Date().toISOString();
        estado.rascunho = {
          id: documentoId, pessoaId, vinculoId, nome, matricula, admissao: estado.admissao,
          revisao: 1, criadoEm: agora, atualizadoEm: agora, status: 'rascunho',
          entrada: calculo, resultado: resultadoSintetico(calculo, estado.admissao),
          inicioAjustadoConfirmado: false, blocos: [], processo: null, mascarasProcesso: ['####/####'], encaminhamento: null,
        };
        estado.autorId = usuarioAtual();
        estado.escritas += 1;
        return responder(rota, 201, { documentoId, revisao: 1, origemEmissaoId: emissaoOrigemId });
      }
      estado.erros.push(`Rota sintética não prevista: ${metodo} ${caminho}`);
      return responder(rota, 500, { detail: 'Rota sintética não prevista.' });
    } catch (erro) {
      estado.erros.push(erro instanceof Error ? erro.message : 'Erro inesperado na fixture.');
      return responder(rota, 500, { detail: 'Falha na fixture de teste.' });
    }
  });
  return estado;
}

/** Item do menu principal (fatia 7: a trilha também tem botões "DOFs" e "DTCs"). */
function menu(pagina: Page, nome: string) {
  return pagina.getByRole('navigation', { name: 'Navegação', exact: true }).getByRole('button', { name: nome, exact: true });
}

async function iniciarCalculo(pagina: Page) {
  await pagina.getByLabel('Termo de busca').fill('Pessoa');
  await pagina.locator('.cabecalho').getByRole('button', { name: 'Buscar', exact: true }).click();
  await pagina.getByRole('button', { name: /^Abrir ficha de / }).click();
  // Fatia 7: "Nova DOF" na faixa fixa da ficha, no vínculo ativo (FR-007).
  await pagina.locator('.faixa-ficha').getByRole('button', { name: 'Nova DOF', exact: true }).click();
  await pagina.getByLabel('Fim do período').fill('2024-12-31');
  await pagina.getByRole('button', { name: 'Preparar tabela anual' }).click();
  await pagina.getByText('45 ano(s) no intervalo efetivo.', { exact: false }).waitFor();
}

async function calcularTabela(pagina: Page) {
  await selecionarAba(pagina, 'Tabela ano a ano');
  await pagina.getByRole('checkbox', { name: /Confirmei todos os anos/ }).check();
  await pagina.getByRole('button', { name: 'Calcular DOF', exact: true }).click();
  await pagina.getByRole('heading', { name: 'Resultado provisório' }).waitFor();
}

async function selecionarAba(pagina: Page, nome: 'Dados do servidor' | 'Período' | 'Tabela ano a ano' | 'Blocos de texto' | 'Conferência') {
  await pagina.getByRole('tab', { name: nome, exact: true }).click();
}

async function abrirRascunho(pagina: Page) {
  await menu(pagina, 'DOFs').click();
  await pagina.locator('.paginacao-documentos').waitFor({ state: 'attached' }); // só existe com a lista carregada (fatia 4)
  if (!await pagina.getByRole('button', { name: /Abrir DOF de Pessoa Ficticia/ }).count()) {
    // Só as abas da lista (main): o menu tem o contador "Devolvidas a mim" desde a fatia 8.
    const encaminhadas = pagina.locator('main').getByRole('button', { name: /^Encaminhadas/ });
    if ((await encaminhadas.textContent())?.includes('1')) await encaminhadas.click();
    else await pagina.locator('main').getByRole('button', { name: /^Devolvidas/ }).click();
  }
  await pagina.getByRole('button', { name: /Abrir DOF de Pessoa Ficticia/ }).click();
  await pagina.getByRole('heading', { name: 'Resultado salvo' }).waitFor();
}

/** Aba Encaminhadas da lista de DOFs; se não aparecer, registra o estado da tela (instabilidade rara no CI). */
async function clicarAbaEncaminhadas(pagina: Page): Promise<void> {
  try { await pagina.getByRole('button', { name: /^Encaminhadas/ }).click({ timeout: 15000 }); }
  catch (erro) {
    const diag = await pagina.evaluate(() => ({
      hash: location.hash, titulo: document.title,
      titulos: [...document.querySelectorAll('h1, h2, h3')].map((e) => e.textContent),
      botoes: [...document.querySelectorAll('button')].map((e) => e.textContent?.trim()).filter(Boolean).slice(0, 40),
      status: [...document.querySelectorAll('[role=status], [role=alert]')].map((e) => e.textContent),
    }));
    throw new Error(`DIAG-ENCAMINHADAS ${JSON.stringify(diag)}`, { cause: erro });
  }
}

/** Documentos emitidos (fatia 9): abre "Mais ações" da emissão e escolhe a ação. */
async function maisAcoes(pagina: Page, numero: string, acao: string) {
  const botao = pagina.getByRole('button', { name: `Mais ações da emissão ${numero}`, exact: true });
  await botao.waitFor();
  await botao.click();
  await pagina.getByRole('group', { name: `Ações da emissão ${numero}`, exact: true }).getByRole('button', { name: acao, exact: true }).click();
}

describe('interface de rascunhos com API sintética', () => {
  let servidor: PreviewServer;
  let navegador: Browser;
  let pagina: Page;
  let estado: Simulacao;
  let endereco: string;

  beforeAll(async () => {
    servidor = await preview({
      configFile: false, root: path.join(process.cwd(), 'apps', 'web'), logLevel: 'silent',
      preview: { host: '127.0.0.1', port: 0, strictPort: true, headers: { 'Content-Security-Policy': CSP_APLICACAO } },
    });
    const porta = servidor.httpServer.address();
    if (!porta || typeof porta === 'string') throw new Error('Prévia de teste não iniciou em loopback.');
    endereco = `http://127.0.0.1:${porta.port}/`;
    navegador = await chromium.launch({ headless: true });
  });

  afterAll(async () => {
    if (navegador) await navegador.close();
    if (servidor) {
      await new Promise<void>((resolve, rejeitar) => {
        servidor.httpServer.close((erro) => erro ? rejeitar(erro) : resolve());
      });
    }
  });

  beforeEach(async () => {
    pagina = await navegador.newPage({ viewport: { width: 1366, height: 768 } });
    estado = await simularApi(pagina);
    pagina.on('pageerror', (erro) => estado.erros.push(erro.message));
  });

  afterEach(async () => {
    estado.liberarPrevia?.();
    estado.liberarPreconferencia?.();
    estado.liberarEmissao?.();
    await pagina.close({ runBeforeUnload: false });
    expect(estado.erros).toEqual([]);
  });

  it('organiza menu, abas, ordenação global, paginação e exclusão no menu de ações', async () => {
    estado.papel = 'admin'; estado.extras = 52;
    await pagina.goto(endereco);
    const menu = pagina.getByRole('navigation', { name: 'Navegação', exact: true });
    await menu.waitFor();
    // Fatia 6 (FR-003): menu por objetivo; Dados e Administração só ao admin.
    expect(await menu.locator('.titulo-menu').allTextContents())
      .toEqual(['Início', 'Servidores', 'DOFs', 'DTCs', 'Documentos emitidos', 'Dados', 'Administração']);
    await menu.getByRole('button', { name: 'DOFs', exact: true }).click();
    await pagina.getByRole('button', { name: /Rascunhos 52/ }).waitFor();
    expect(await pagina.locator('thead th').allTextContents()).toEqual(['Servidor', 'Matrícula', 'Autor', 'Atualizado ↓', 'Ações']);
    expect(await pagina.locator('tbody tr').count()).toBe(50);
    expect(await pagina.locator('tbody tr').first().textContent()).toContain('Pessoa fictícia 52');
    await pagina.getByRole('button', { name: 'Servidor', exact: true }).click();
    await pagina.locator('th[aria-sort="ascending"]').getByRole('button', { name: 'Servidor', exact: true }).waitFor();
    await expect.poll(() => pagina.locator('tbody tr').first().textContent()).toContain('Pessoa fictícia 01');
    await pagina.getByRole('button', { name: 'Próxima', exact: true }).click();
    await expect.poll(async () => (await pagina.locator('.paginacao').textContent())?.replace(/\s+/g, ' ').trim())
      .toBe('‹ Anterior · 51–52 de 52 · Próxima ›');
    expect(await pagina.locator('tbody tr').count()).toBe(2);
    expect(await pagina.locator('tbody tr').first().textContent()).toContain('Pessoa fictícia 51');
    expect(await pagina.getByRole('button', { name: /Rascunhos 52/ }).count()).toBe(1);
    expect(await pagina.getByRole('button', { name: 'Excluir', exact: true }).count()).toBe(0);
    await pagina.getByRole('button', { name: 'Ações de Pessoa fictícia 51', exact: true }).click();
    await pagina.getByRole('button', { name: 'Excluir', exact: true }).click();
    const confirmar = pagina.getByRole('button', { name: 'Confirmar exclusão física' });
    expect(await confirmar.isDisabled()).toBe(true);
    const id = 'aaaaaaaa-aaaa-4aaa-8aaa-000000000051';
    await pagina.getByLabel('Motivo da exclusão').fill('Exclusão fictícia para testar confirmação');
    await pagina.getByLabel(/Digite exatamente/).fill(`EXCLUIR DOCUMENTO ${id}`);
    expect(await confirmar.isDisabled()).toBe(false);
    let pedido: unknown;
    await pagina.route(`**/api/v1/admin/documentos/${id}/excluir`, async (rota) => {
      pedido = rota.request().postDataJSON();
      return responder(rota, 200, { solicitacaoId: documentoId, estado: 'pendente', numero: null });
    });
    await confirmar.click();
    await pagina.getByText(/Solicitação registrada e pendente de remoção segura/).waitFor();
    expect(pedido).toMatchObject({ revisao: 1, confirmacao: `EXCLUIR DOCUMENTO ${id}` });
    for (const largura of [1366, 768, 390]) {
      await pagina.setViewportSize({ width: largura, height: 900 });
      expect(await pagina.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(largura);
      await pagina.screenshot({ path: path.join(os.tmpdir(), `sisdoc-listas-${largura}.png`), fullPage: true });
    }
    await pagina.setViewportSize({ width: 1366, height: 768 });
    await menu.getByRole('button', { name: 'DTCs', exact: true }).click();
    await pagina.getByLabel('Tipo de DTC').selectOption('DTC_INSS');
    await pagina.getByRole('button', { name: /Conferidas 0/ }).click();
    expect(new URL(pagina.url()).hash).toBe('#/dtcs/conferidas?tipo=DTC_INSS');
    await pagina.goBack();
    await pagina.getByRole('button', { name: /Rascunhos 0/ }).waitFor();
    expect(new URL(pagina.url()).hash).toBe('#/dtcs/rascunhos?tipo=DTC_INSS');
    for (const [antiga, nova] of [['rascunhos', 'rascunhos'], ['dofs-conferidas', 'conferidas'],
      ['todos-os-encaminhados', 'encaminhadas'], ['retornos-para-ajustes', 'devolvidas']]) {
      await pagina.goto(`${endereco}#/${antiga}`);
      await pagina.getByRole('heading', { name: 'DOFs', exact: true }).waitFor();
      expect(new URL(pagina.url()).hash).toBe(`#/dofs/${nova}`);
    }
    await pagina.goto(`${endereco}rascunhos`);
    await pagina.getByRole('heading', { name: 'DOFs', exact: true }).waitFor();
    expect(new URL(pagina.url()).pathname).toBe('/');
    expect(new URL(pagina.url()).hash).toBe('#/dofs/rascunhos');
  });

  it('abre o rascunho pela linha e pelo teclado e protege a saída por URL durante edição', async () => {
    await pagina.goto(endereco);
    await iniciarCalculo(pagina); await calcularTabela(pagina);
    await pagina.getByRole('button', { name: 'Salvar rascunho' }).click();
    await pagina.getByText('Rascunho salvo na revisão 1.', { exact: false }).waitFor();
    await menu(pagina, 'DOFs').click();
    await pagina.locator('tbody tr').first().locator('td').nth(1).click();
    await pagina.getByRole('heading', { name: 'Resultado salvo' }).waitFor();
    await menu(pagina, 'DOFs').click();
    const abrir = pagina.getByRole('button', { name: /Abrir DOF de Pessoa Ficticia/ });
    await abrir.focus(); await abrir.press('Enter');
    await pagina.getByRole('heading', { name: 'Resultado salvo' }).waitFor();
    await pagina.getByLabel('Faltas em 1980').fill('2');
    pagina.once('dialog', (dialogo) => void dialogo.dismiss());
    await pagina.evaluate(() => { window.location.hash = '#/dtcs/rascunhos'; });
    // Fatia 6: o documento tem endereço próprio; recusada a saída, o endereço volta ao do documento.
    await pagina.waitForFunction((id) => window.location.hash === `#/dofs/${id}`, documentoId);
    expect(await pagina.getByLabel('Faltas em 1980').inputValue()).toBe('2');
    expect(await pagina.getByRole('navigation', { name: 'Navegação', exact: true }).locator('.titulo-menu').allTextContents())
      .toEqual(['Início', 'Servidores', 'DOFs', 'DTCs', 'Documentos emitidos']);
  });

  // Fatia 6 (T110; US1 cenas 4 e 5; FR-001; contracts/rotas-web.md §1): documento e etapa com endereço próprio.
  // Revisão da fatia 8: depois do F5 no documento, a abertura ainda pendente não pode reabrir o documento por cima da
  // lista quando o operador já foi para DOFs (o endereço mudava e a tela continuava no documento).
  it('não reabre o documento do F5 depois que o operador já voltou à lista', async () => {
    estado.papel = 'analista';
    semearRascunho(usuarioId);
    let liberar: (() => void) | null = null;
    const caminhoDocumento = `**/api/v1/documentos/${documentoId}`;
    await pagina.route(caminhoDocumento, async (rota) => {
      if (rota.request().method() !== 'GET') return rota.fallback();
      await new Promise<void>((resolve) => { liberar = resolve; });
      return rota.fallback();
    });
    try {
      await pagina.goto(`${endereco}#/dofs/${documentoId}`);
      await expect.poll(() => liberar !== null, { timeout: 10000 }).toBe(true);
      await menu(pagina, 'DOFs').click();
      await pagina.getByRole('button', { name: /Abrir DOF de Pessoa Ficticia/ }).waitFor();
      const resposta = pagina.waitForResponse((r) => r.url().endsWith(`/api/v1/documentos/${documentoId}`) && r.request().method() === 'GET');
      (liberar as (() => void) | null)?.();
      await resposta;
      // A resposta atrasada já chegou: a tela fica na lista (sem esperar por tempo; o React aplica no mesmo ciclo).
      await pagina.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      expect(new URL(pagina.url()).hash).toBe('#/dofs/rascunhos');
      expect(await pagina.getByRole('heading', { name: 'DOF — Pessoa Ficticia' }).count()).toBe(0);
      expect(await pagina.getByRole('button', { name: /Abrir DOF de Pessoa Ficticia/ }).count()).toBe(1);
    } finally {
      await pagina.unroute(caminhoDocumento);
    }
  });

  it('mantém documento e etapa no F5, no Voltar e no Avançar; a etapa troca por replaceState sem remontar nem confirmar', async () => {
    estado.papel = 'analista';
    semearRascunho(usuarioId);
    const dialogos: string[] = [];
    let aceitarSaida = false;
    pagina.on('dialog', (dialogo) => { dialogos.push(dialogo.message()); void (aceitarSaida ? dialogo.accept() : dialogo.dismiss()); });
    await pagina.goto(endereco);
    await abrirRascunho(pagina);
    expect(new URL(pagina.url()).hash).toBe(`#/dofs/${documentoId}`);
    expect(await pagina.title()).toBe('DOF em rascunho · SisDoc');
    // Aberto pela linha: o foco vai para o título do documento (revisão da fatia 6; glossário da auditoria, §6 "Foco").
    await expect.poll(() => pagina.evaluate(() => document.activeElement?.id ?? '')).toBe('calculo-dof-titulo');
    // Voltar com alteração não salva e saída recusada: o documento continua, e a entrada da lista não é sobrescrita.
    const entradasAntes = await pagina.evaluate(() => history.length);
    await pagina.getByLabel('Faltas em 1980').fill('2');
    // A proteção só vale depois que a tela registra a alteração pendente (aviso no cabeçalho).
    await pagina.getByText('Há alterações não salvas.', { exact: true }).waitFor();
    // A prévia recalculada não cria entrada no histórico (iframe novo por conteúdo); senão o Voltar só voltaria a prévia.
    await new Promise((resolver) => setTimeout(resolver, 1500));
    expect(await pagina.evaluate(() => history.length)).toBe(entradasAntes);
    // Sem esperar o goBack: o app desfaz o movimento recusado (history.go) dentro do diálogo, e o Playwright no Windows
    // fica esperando uma navegação que não conclui (nem "load" nem "commit"). O efeito é conferido logo abaixo.
    void pagina.goBack({ timeout: 10000 }).catch(() => undefined);
    await expect.poll(() => dialogos.length, { timeout: 10000 }).toBe(1);
    await expect.poll(() => new URL(pagina.url()).hash, { timeout: 10000 }).toBe(`#/dofs/${documentoId}`);
    expect(await pagina.getByLabel('Faltas em 1980').inputValue()).toBe('2');
    expect(dialogos).toHaveLength(1);
    // Voltar de novo, agora aceito: chega à lista (não pula para a entrada anterior a ela).
    aceitarSaida = true;
    await pagina.goBack();
    await pagina.getByRole('button', { name: /Abrir DOF de Pessoa Ficticia/ }).waitFor();
    expect(new URL(pagina.url()).hash).toBe('#/dofs/rascunhos');
    aceitarSaida = false;
    dialogos.length = 0;
    // Avançar reabre o documento (a entrada dele também ficou intacta).
    await pagina.goForward();
    await pagina.getByRole('heading', { name: 'Resultado salvo' }).waitFor();
    expect(new URL(pagina.url()).hash).toBe(`#/dofs/${documentoId}`);
    const entradas = await pagina.evaluate(() => history.length);
    await selecionarAba(pagina, 'Blocos de texto');
    await expect.poll(() => new URL(pagina.url()).hash).toBe(`#/dofs/${documentoId}?etapa=texto`);
    expect(await pagina.evaluate(() => history.length)).toBe(entradas);
    // F5: o mesmo documento, na mesma etapa.
    await pagina.reload();
    await pagina.getByRole('tab', { name: 'Blocos de texto', exact: true, selected: true }).waitFor();
    expect(new URL(pagina.url()).hash).toBe(`#/dofs/${documentoId}?etapa=texto`);
    // Voltar leva à lista; Avançar reabre o documento na etapa.
    await pagina.goBack();
    try { await pagina.getByRole('button', { name: /Abrir DOF de Pessoa Ficticia/ }).waitFor(); }
    catch (erro) {
      const diag = await pagina.evaluate(() => ({ hash: location.hash, titulo: document.title, estado: JSON.stringify(history.state),
        tamanho: history.length, h2: [...document.querySelectorAll('h1,h2,[role=status],[role=alert]')].map((e) => e.textContent?.slice(0, 80)) }));
      throw new Error(`DIAG ${JSON.stringify({ ...diag, dialogos })}`);
    }
    expect(new URL(pagina.url()).hash).toBe('#/dofs/rascunhos');
    expect(await pagina.title()).toBe('DOFs · Rascunhos · SisDoc');
    await pagina.goForward();
    await pagina.getByRole('tab', { name: 'Blocos de texto', exact: true, selected: true }).waitFor();
    // Sem remontar: a alteração não salva continua depois de trocar de etapa e voltar, sem pedir confirmação.
    await selecionarAba(pagina, 'Tabela ano a ano');
    await pagina.getByLabel('Faltas em 1980').fill('3');
    await selecionarAba(pagina, 'Conferência');
    await expect.poll(() => new URL(pagina.url()).hash).toBe(`#/dofs/${documentoId}?etapa=concluir`);
    await selecionarAba(pagina, 'Tabela ano a ano');
    await expect.poll(() => new URL(pagina.url()).hash).toBe(`#/dofs/${documentoId}?etapa=lancamentos`);
    expect(await pagina.getByLabel('Faltas em 1980').inputValue()).toBe('3');
    expect(dialogos).toEqual([]);
    // Trocar de tela com alteração não salva pede confirmação; recusada, nada muda.
    await pagina.getByRole('navigation', { name: 'Navegação', exact: true }).getByRole('button', { name: 'DTCs', exact: true }).click();
    expect(dialogos).toHaveLength(1);
    expect(new URL(pagina.url()).hash).toBe(`#/dofs/${documentoId}?etapa=lancamentos`);
    expect(await pagina.getByLabel('Faltas em 1980').inputValue()).toBe('3');
  });

  it('mostra erro recuperável quando o download de uma tela falha', async () => {
    estado.papel = 'admin';
    await pagina.route('**/assets/auditoria-*.js', (rota) => rota.abort('failed'));
    await pagina.goto(endereco);
    await pagina.getByRole('button', { name: 'Administração', exact: true }).click();
    await pagina.getByRole('button', { name: 'Auditoria', exact: true }).click();
    await pagina.getByRole('alert').getByText('Não foi possível abrir esta tela.').waitFor();
    expect(await pagina.getByRole('button', { name: 'Recarregar aplicação' }).isVisible()).toBe(true);
    await pagina.getByRole('button', { name: 'Início', exact: true }).click();
    await pagina.getByText('Busque por nome, CPF ou matrícula', { exact: false }).first().waitFor();
  });

  it('copia uma emissão de Documentos emitidos e abre direto o rascunho criado, sem botão de emissão no editor', async () => {
    await pagina.goto(endereco);
    await pagina.getByRole('button', { name: 'Documentos emitidos', exact: true }).click();
    await maisAcoes(pagina, 'DOF/2026/7', 'Copiar como rascunho');
    await pagina.getByRole('dialog', { name: 'Copiar como rascunho' }).getByRole('button', { name: 'Criar rascunho', exact: true }).click();
    await pagina.getByRole('heading', { name: 'Resultado salvo' }).waitFor();
    expect(estado.rascunho?.id).toBe(documentoId);
    expect(new URL(pagina.url()).hash).toBe(`#/dofs/${documentoId}`);
    expect(await pagina.getByRole('button', { name: /^Emitir (PDF|DOF|DTC)/ }).count()).toBe(0);
    await pagina.getByText('DOF/2026/7', { exact: false }).first().waitFor();
    // O foco vai para o título do editor aberto, não fica perdido no corpo da página.
    expect(await pagina.getByRole('heading', { name: /^DOF —/ }).evaluate((titulo) => document.activeElement === titulo)).toBe(true);
  });

  it('copia uma DTC emitida de Documentos emitidos e abre o documento com a faixa "Cópia de" e o foco no título', async () => {
    const dtcOrigemId = '88888888-8888-4888-8888-888888888888';
    const emissaoDtcId = '99999999-9999-4999-8999-999999999999';
    const config = { perfil: 'analista', estado: 'dados', viewport: { width: 1366, height: 768 }, zoom: 100 } as const;
    let copias = 0;
    await pagina.route((url) => url.pathname === '/api/v1/emissoes', (rota) => responder(rota, 200, {
      proximoCursor: null, itens: [{ exclusaoEmAndamento: false, emissaoId: emissaoDtcId, documentoId: dtcOrigemId, tipo: 'DTC_IPAM',
        numero: 'DTC-IPAM/2026/4', emitidoEm: '2026-01-02T12:00:00.000Z', emitidoPorNome: 'Coordenador Ficticio', autorNome: 'Autor fictício', conferencia: 'coordenador', conferidoPorNome: 'Conferente fictício', conferidoEm: '2026-01-02T11:00:00.000Z',
        status: 'emitido', canceladoEm: null, pdf: { status: 'concluido', tentativas: 1, erro: null, disponivel: true },
        nome, matricula, revisao: 2, podeCopiar: true, podeCancelar: false, podeBaixar: true, podeExcluir: false }] }));
    await pagina.route(`**/api/v1/dtc/${dtcOrigemId}/copia`, (rota) => {
      copias += 1;
      return responder(rota, 201, { documentoId: documentoDtcId, revisao: 1, origemEmissaoId: emissaoDtcId });
    });
    await pagina.route(`**/api/v1/dtc/${documentoDtcId}/previa`, (rota) => responder(rota, 200, previaDtc(config, 'DTC_IPAM', false)));
    await pagina.goto(endereco);
    await pagina.getByRole('button', { name: 'Documentos emitidos', exact: true }).click();
    await maisAcoes(pagina, 'DTC-IPAM/2026/4', 'Copiar como rascunho');
    await pagina.getByRole('dialog', { name: 'Copiar como rascunho' }).getByRole('button', { name: 'Criar rascunho', exact: true }).click();
    const titulo = pagina.getByRole('heading', { name: `${ROTULOS_DTC.DTC_IPAM} — ${nomes(config)}`, exact: true });
    await titulo.waitFor();
    expect(copias).toBe(1);
    expect(new URL(pagina.url()).hash).toBe(`#/dtcs/${documentoDtcId}`);
    await pagina.getByText('Cópia de DTC-IPAM/2026/4: rascunho novo criado a partir da emissão. A emissão original não foi alterada.', { exact: true }).waitFor();
    expect(await pagina.getByRole('button', { name: 'Editar rascunho', exact: true }).isVisible()).toBe(true);
    expect(await titulo.evaluate((elemento) => document.activeElement === elemento)).toBe(true);
  });

  it('protege o motivo da exclusão em andamento: fechar pede confirmação; recusada, nada se perde e a cópia segue depois', async () => {
    estado.papel = 'coordenador';
    // Proteção: hoje a matriz real não dá a analista nem a coordenador a exclusão (é do admin, que não copia). O teste
    // força podeExcluir só para provar a ordem das confirmações, caso uma ação editável chegue a esses perfis.
    await pagina.route((url) => url.pathname === '/api/v1/emissoes', (rota) => responder(rota, 200, {
      proximoCursor: null, itens: [{ exclusaoEmAndamento: false, emissaoId: emissaoOrigemId, documentoId: documentoOrigemId, tipo: 'DOF',
        numero: 'DOF/2026/7', emitidoEm: '2026-01-02T12:00:00.000Z', emitidoPorNome: 'Coordenador Ficticio', autorNome: 'Autor fictício', conferencia: 'coordenador', conferidoPorNome: 'Conferente fictício', conferidoEm: '2026-01-02T11:00:00.000Z',
        status: 'emitido', canceladoEm: null, pdf: { status: 'concluido', tentativas: 1, erro: null, disponivel: true },
        nome, matricula, revisao: 3, podeCopiar: true, podeCancelar: false, podeBaixar: true, podeExcluir: true }] }));
    const dialogos: string[] = [];
    let aceitar = false;
    pagina.on('dialog', (dialogo) => {
      dialogos.push(dialogo.message());
      void (aceitar ? dialogo.accept() : dialogo.dismiss());
    });
    await pagina.goto(endereco);
    await pagina.getByRole('button', { name: 'Documentos emitidos', exact: true }).click();
    await maisAcoes(pagina, 'DOF/2026/7', 'Excluir…');
    const exclusao = pagina.getByRole('dialog', { name: 'Excluir documento', exact: true });
    await exclusao.getByLabel('Motivo da exclusão').fill('Motivo fictício em andamento');
    // Esc com o motivo digitado: a saída é confirmada (nativa, R12); recusada, o diálogo e o texto ficam.
    await pagina.keyboard.press('Escape');
    await expect.poll(() => dialogos.length).toBe(1);
    expect(dialogos[0]).toMatch(/^Há alterações não salvas/);
    expect(await exclusao.getByLabel('Motivo da exclusão').inputValue()).toBe('Motivo fictício em andamento');
    expect(estado.escritas).toBe(0);
    aceitar = true;
    await exclusao.getByRole('button', { name: 'Fechar', exact: true }).click();
    await expect.poll(() => exclusao.count()).toBe(0);
    expect(dialogos).toHaveLength(2);
    // Sem nada pendente, a cópia não pede outra confirmação de saída; só o diálogo único da criação.
    await maisAcoes(pagina, 'DOF/2026/7', 'Copiar como rascunho');
    const criar = pagina.getByRole('dialog', { name: 'Copiar como rascunho' });
    await criar.waitFor();
    expect(await criar.innerText()).toContain('DOF/2026/7');
    expect(dialogos).toHaveLength(2);
    expect(estado.escritas).toBe(0);
    await criar.getByRole('button', { name: 'Criar rascunho', exact: true }).click();
    await pagina.getByRole('heading', { name: /^DOF —/ }).waitFor();
    expect(dialogos).toHaveLength(2);
    expect(estado.escritas).toBe(1);
  });

  it('mantém o layout em duas colunas, navega por teclado e protege a edição na busca global', async () => {
    await pagina.goto(endereco);
    await iniciarCalculo(pagina);
    expect(await pagina.getByLabel('Motivo dos lançamentos ou da alteração').isVisible()).toBe(false);
    await pagina.getByLabel('Faltas em 1980').fill('2');
    await pagina.getByLabel('PB em 1980').fill('10');
    await calcularTabela(pagina);
    // Fatia 2 (FR-011, D4): o primeiro salvamento dispensa o motivo; a criação não mostra o campo.
    expect(await pagina.getByLabel('Motivo dos lançamentos ou da alteração').count()).toBe(0);
    expect(await pagina.getByRole('button', { name: 'Salvar rascunho' }).isDisabled()).toBe(false);
    expect(await pagina.locator('.barra-totais dd').allTextContents()).toEqual(['16.437', '2', '16.435', '16.445']);
    await pagina.getByRole('button', { name: 'Salvar rascunho' }).click();
    await pagina.getByText('Rascunho salvo na revisão 1.', { exact: false }).waitFor();
    await selecionarAba(pagina, 'Dados do servidor');
    await pagina.frameLocator('iframe[title="Prévia provisória da DOF"]').getByText(/PRÉVIA PROVISÓRIA/).waitFor();
    expect(await pagina.frameLocator('iframe[title="Prévia provisória da DOF"]').locator('body')
      .evaluate((elemento) => getComputedStyle(elemento).color)).toBe('rgb(0, 0, 0)');
    expect(await pagina.getByLabel('Nome da mãe', { exact: true }).inputValue()).toBe('Mãe fictícia <img src=x>');
    expect(await pagina.locator('.dados-servidor img').count()).toBe(0);
    expect(await pagina.getByRole('tabpanel').count()).toBe(1);
    const editor = await pagina.locator('.editor-dof').boundingBox();
    const previa = await pagina.locator('.painel-previa').boundingBox();
    if (!editor || !previa) throw new Error('Editor ou painel de prévia não está visível.');
    expect(editor.width).toBeGreaterThan(300);
    expect(previa.width).toBeGreaterThan(300);
    expect(Math.abs(editor.width - previa.width)).toBeLessThanOrEqual(1);
    expect(previa.x).toBeGreaterThanOrEqual(editor.x + editor.width - 1);
    const quadro = await pagina.locator('iframe[title="Prévia provisória da DOF"]').boundingBox();
    const rodape = await pagina.locator('.barra-totais').boundingBox();
    if (!quadro || !rodape) throw new Error('Prévia ou rodapé não está visível.');
    expect(quadro.y + quadro.height).toBeLessThanOrEqual(rodape.y);
    const conferencia = await pagina.getByRole('tab', { name: 'Conferência', exact: true }).boundingBox();
    if (!conferencia) throw new Error('A aba de conferência não está visível.');
    expect(conferencia.x + conferencia.width).toBeLessThanOrEqual(editor.x + editor.width);
    expect(await pagina.getByRole('button', { name: /^Emitir (PDF|DOF|DTC)/ }).count()).toBe(0);
    expect(await menu(pagina, 'DTCs').isDisabled()).toBe(false);
    expect(await pagina.getByRole('button', { name: 'Documentos emitidos', exact: true }).isDisabled()).toBe(false);
    const dados = pagina.getByRole('tab', { name: 'Dados do servidor', exact: true });
    await dados.focus();
    await pagina.keyboard.press('ArrowRight');
    expect(await pagina.getByRole('tab', { name: 'Período', exact: true }).getAttribute('aria-selected')).toBe('true');
    await pagina.keyboard.press('End');
    expect(await pagina.getByRole('tab', { name: 'Conferência', exact: true }).getAttribute('aria-selected')).toBe('true');
    await pagina.keyboard.press('Home');
    expect(await dados.getAttribute('aria-selected')).toBe('true');
    await pagina.keyboard.press('ArrowRight');
    await pagina.keyboard.press('ArrowRight');
    await pagina.getByLabel('Faltas em 1980').fill('1');
    await selecionarAba(pagina, 'Dados do servidor');
    await pagina.getByText('Há dias não informados.', { exact: false }).waitFor();
    expect(await pagina.locator('iframe[title="Prévia provisória da DOF"]').count()).toBe(0);
    await selecionarAba(pagina, 'Tabela ano a ano');
    expect(await pagina.getByLabel('Faltas em 1980').inputValue()).toBe('1');
    await pagina.getByLabel('Confirmei todos os anos e intervalos parciais; campos vazios representam zero.').check();
    const celula = await pagina.getByLabel('Faltas em 1980').boundingBox();
    if (!celula) throw new Error('Campo anual indisponível.');
    expect(celula.width).toBeLessThanOrEqual(80);
    expect(celula.height).toBeLessThanOrEqual(36);
    await pagina.getByLabel('Termo de busca').fill('Outra pessoa');
    pagina.once('dialog', (dialogo) => void dialogo.dismiss());
    await pagina.locator('.cabecalho').getByRole('button', { name: 'Buscar', exact: true }).click();
    expect(await pagina.getByLabel('Faltas em 1980').inputValue()).toBe('1');
    expect(await pagina.getByText('Há alterações não salvas.', { exact: true }).isVisible()).toBe(true);
    await selecionarAba(pagina, 'Dados do servidor');
    expect(await pagina.locator('iframe[title="Prévia provisória da DOF"]').isVisible()).toBe(true);
    expect(await pagina.getByLabel('Nome da mãe', { exact: true }).inputValue()).toBe('Mãe fictícia <img src=x>');
    await pagina.setViewportSize({ width: 375, height: 812 });
    await pagina.getByRole('button', { name: 'Menu', exact: true }).click();
    expect(await menu(pagina, 'DOFs').isVisible()).toBe(true);
    expect(await pagina.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  });

  it('salva, reabre e revisa 45 anos; preserva edições diante de conflito e falha de comunicação', async () => {
    await pagina.goto(endereco);
    await iniciarCalculo(pagina);
    await pagina.getByLabel('Faltas em 1980').fill('1');
    await pagina.getByRole('button', { name: 'Próximos anos' }).click();
    await pagina.getByRole('button', { name: 'Próximos anos' }).click();
    await pagina.getByLabel('PV em 2024').fill('4');
    await calcularTabela(pagina);
    expect(await pagina.locator('section[aria-labelledby="resultado-dof-titulo"] tbody tr').count()).toBe(45);
    await pagina.getByRole('button', { name: 'Salvar rascunho' }).click();
    await pagina.getByText('Rascunho salvo na revisão 1.', { exact: false }).waitFor();
    expect(await pagina.getByLabel('Motivo dos lançamentos ou da alteração').isVisible()).toBe(false);
    expect(estado.escritas).toBe(1);

    await abrirRascunho(pagina);
    expect(await pagina.getByLabel('Faltas em 1980').inputValue()).toBe('1');
    await pagina.getByRole('button', { name: 'Próximos anos' }).click();
    await pagina.getByRole('button', { name: 'Próximos anos' }).click();
    expect(await pagina.getByLabel('PV em 2024').inputValue()).toBe('4');
    await pagina.getByRole('button', { name: 'Anos anteriores' }).click();
    await pagina.getByRole('button', { name: 'Anos anteriores' }).click();
    await pagina.getByLabel('Faltas em 1980').fill('2');
    expect(await pagina.getByRole('checkbox', { name: /Confirmei todos os anos/ }).isChecked()).toBe(false);
    await calcularTabela(pagina);
    await pagina.getByLabel('Motivo dos lançamentos ou da alteração').fill('Correção fictícia');
    await pagina.getByRole('button', { name: 'Salvar alterações' }).click();
    await pagina.getByText('Rascunho salvo na revisão 2.', { exact: false }).waitFor();
    expect(estado.escritas).toBe(2);
    expect(await pagina.getByText('Há alterações não salvas.').count()).toBe(0);

    await pagina.getByLabel('Faltas em 1980').fill('3');
    await calcularTabela(pagina);
    await pagina.getByLabel('Motivo dos lançamentos ou da alteração').fill('Tentativa fictícia');
    estado.conflito = true;
    await pagina.getByRole('button', { name: 'Salvar alterações' }).click();
    await pagina.getByRole('alert').getByText(/O rascunho foi alterado/).waitFor();
    expect(await pagina.getByLabel('Faltas em 1980').inputValue()).toBe('3');
    let avisoSaida = '';
    pagina.once('dialog', (dialogo) => { avisoSaida = dialogo.message(); void dialogo.dismiss(); });
    await menu(pagina, 'DOFs').click();
    expect(avisoSaida).toContain('gravação estiver em andamento');
    expect(await pagina.getByLabel('Faltas em 1980').inputValue()).toBe('3');
    pagina.once('dialog', (dialogo) => void dialogo.accept());
    await menu(pagina, 'DOFs').click();
    await pagina.getByRole('button', { name: /Abrir DOF de Pessoa Ficticia/ }).click();
    expect(await pagina.getByLabel('Faltas em 1980').inputValue()).toBe('2');

    estado.conflito = false;
    estado.falhaRede = true;
    await pagina.getByLabel('Faltas em 1980').fill('4');
    await calcularTabela(pagina);
    await pagina.getByLabel('Motivo dos lançamentos ou da alteração').fill('Falha fictícia');
    await pagina.getByRole('button', { name: 'Salvar alterações' }).click();
    await pagina.getByRole('alert').getByText(/Não foi possível confirmar a gravação/).waitFor();
    expect(await pagina.getByLabel('Faltas em 1980').inputValue()).toBe('4');
    expect(estado.escritas).toBe(2);
    expect(await pagina.evaluate(() => {
      const evento = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(evento);
      return evento.defaultPrevented;
    })).toBe(true);

    await pagina.setViewportSize({ width: 375, height: 812 });
    const medidas = await pagina.evaluate(() => ({
      tela: document.documentElement.clientWidth, conteudo: document.documentElement.scrollWidth,
      // Fatia 8: só "Continuar de onde parei" fica no localStorage, e só com identificadores.
      local: Object.keys(localStorage).filter((chave) => !chave.startsWith('sisdoc:recentes:')).length, sessao: sessionStorage.length,
      recentes: Object.keys(localStorage).filter((chave) => chave.startsWith('sisdoc:recentes:')).map((chave) => localStorage.getItem(chave) ?? ''),
    }));
    expect(medidas.conteudo).toBeLessThanOrEqual(medidas.tela);
    expect(medidas.local).toBe(0);
    for (const valor of medidas.recentes) {
      for (const item of JSON.parse(valor) as Array<Record<string, unknown>>) expect(Object.keys(item).every((campo) => ['t', 'id', 'v', 'em'].includes(campo))).toBe(true);
    }
    expect(medidas.sessao).toBe(0);
  });

  it('mostra divergência de admissão e mantém resultado legível se a fonte ficar sem data', async () => {
    await pagina.goto(endereco);
    await iniciarCalculo(pagina);
    await calcularTabela(pagina);
    await pagina.getByRole('button', { name: 'Salvar rascunho' }).click();
    await pagina.getByText('Rascunho salvo na revisão 1.', { exact: false }).waitFor();

    estado.admissao = '1981-01-01';
    await abrirRascunho(pagina);
    await pagina.getByRole('alert').getByText(/admissão considerada no resultado salvo/).waitFor();
    expect(await pagina.getByRole('button', { name: 'Salvar alterações' }).isDisabled()).toBe(true);
    await selecionarAba(pagina, 'Período');
    await pagina.getByRole('button', { name: 'Preparar tabela anual' }).click();
    await pagina.getByText('44 ano(s) no intervalo efetivo.', { exact: false }).waitFor();
    estado.admissao = null;
    pagina.once('dialog', (dialogo) => void dialogo.accept());
    await menu(pagina, 'DOFs').click();
    await pagina.getByRole('button', { name: /Abrir DOF de Pessoa Ficticia/ }).click();
    await pagina.getByText('A edição está indisponível até a correção na fonte.', { exact: false }).waitFor();
    expect(await pagina.getByLabel('Início do período').isDisabled()).toBe(true);
    expect(await pagina.getByRole('heading', { name: 'Resultado salvo' }).isVisible()).toBe(true);
  });

  it('exige confirmação específica antes de remover anos de um rascunho', async () => {
    await pagina.goto(endereco);
    await iniciarCalculo(pagina);
    await calcularTabela(pagina);
    await pagina.getByRole('button', { name: 'Salvar rascunho' }).click();
    await pagina.getByText('Rascunho salvo na revisão 1.', { exact: false }).waitFor();
    await abrirRascunho(pagina);
    await selecionarAba(pagina, 'Período');
    await pagina.getByLabel('Fim do período').fill('2023-12-31');
    await pagina.getByRole('button', { name: 'Preparar tabela anual' }).click();
    await calcularTabela(pagina);
    await pagina.getByText('Salvar removerá 1 ano(s) do rascunho anterior:', { exact: false }).waitFor();
    await pagina.getByLabel('Motivo dos lançamentos ou da alteração').fill('Período reduzido');
    await pagina.getByRole('button', { name: 'Salvar alterações' }).click();
    expect(estado.escritas).toBe(1);
    await pagina.getByRole('checkbox', { name: 'Confirmo a remoção desses anos do rascunho.' }).check();
    await pagina.getByRole('button', { name: 'Salvar alterações' }).click();
    await pagina.getByText('Rascunho salvo na revisão 2.', { exact: false }).waitFor();
    expect(estado.anosConfirmados).toEqual([2024]);
    expect(estado.rascunho?.entrada.anos).toHaveLength(44);
  });

  it('edita blocos com prévia isolada e atualizada, preservando alterações e conflitos', async () => {
    await pagina.goto(endereco);
    await pagina.route('**/api/v1/**', async (rota) => {
      const url = new URL(rota.request().url());
      if (url.pathname !== `/api/v1/servidores/${pessoaId}/referencias` || url.searchParams.get('limite') !== '50') {
        await rota.fallback();
        return;
      }
      expect(consultaReferenciaValida(url.toString())).toBe(true);
      await responder(rota, 200, {
        pessoaId, vinculoId, revisaoPessoa: '1', revisaoVinculo: '1',
        cadastro: {
          nome, cpf: cpfSintetico(), nascimento: '1960-05-04', nomeMae: 'Mãe fictícia', nomePai: null,
          pisPasep: null, rgNumero: null, rgOrgao: null, rgExpedicao: null, tituloEleitor: null, endereco: null,
          matricula, numeroVinculo: 1, situacao: 'ATIVO', regimeJuridico: 'ESTATUTARIO', cargo: 'Cargo fictício', classe: null, nivel: null, referencia: 'UNICA',
          setor: null, orgaoCodigo: null, orgao: 'Órgão fictício', admissao: estado.admissao, desligamento: null,
        },
        pessoa: { Nome: nome },
        registros: [{
          id: '66666666-6666-4666-8666-666666666666',
          campos: {
            tipo: 'progressao', data_inicio: '2024-06-10', data_fim: null, portaria: 'Portaria 123/2024',
            descricao: 'Progressão fictícia registrada', observacao: null,
          },
        }],
        proximoCursor: null,
      });
    });
    await iniciarCalculo(pagina);
    await calcularTabela(pagina);
    await pagina.getByRole('button', { name: 'Salvar rascunho' }).click();
    await pagina.getByText('Rascunho salvo na revisão 1.', { exact: false }).waitFor();

    await selecionarAba(pagina, 'Blocos de texto');
    expect(await pagina.getByLabel('Motivo da alteração dos blocos').isVisible()).toBe(false);
    await pagina.getByRole('button', { name: 'Carregar eventos funcionais' }).click();
    await pagina.getByRole('heading', { name: 'progressao', exact: true }).waitFor();
    await pagina.getByLabel('Destino da sugestão').selectOption('progressao');
    await pagina.getByRole('button', { name: 'Adicionar ao rascunho como bloco inativo' }).click();
    expect(await pagina.getByLabel('Texto do bloco 1').inputValue()).toContain('Tipo registrado: progressao');
    expect(await pagina.getByLabel('Texto do bloco 1').inputValue()).toContain('Ato: Portaria 123/2024');
    expect(await pagina.getByRole('checkbox', { name: 'Ativar bloco 1' }).isChecked()).toBe(false);
    await pagina.getByRole('button', { name: 'Remover bloco novo 1' }).click();
    expect(await pagina.getByLabel('Motivo da alteração dos blocos').isVisible()).toBe(false);
    await pagina.getByRole('button', { name: 'Adicionar bloco' }).click();
    const textoInicial = '<script>window.top.intrusao=1</script> {{nome}} {{cargo}} {{desconhecida}}';
    await pagina.getByLabel('Texto do bloco 1').fill(textoInicial);
    expect(await pagina.getByLabel('Motivo da alteração dos blocos').isVisible()).toBe(true);
    expect(await pagina.getByLabel('Fim do período').isDisabled()).toBe(true);
    expect(await pagina.getByText('Há alterações não salvas.').isVisible()).toBe(true);
    await expect.poll(() => estado.previas).toBe(1);
    const quadro = pagina.frameLocator('iframe[title="Prévia provisória da DOF"]');
    await quadro.getByText('Variável não disponível: desconhecida').waitFor();
    expect(await pagina.locator('iframe[title="Prévia provisória da DOF"]').getAttribute('sandbox')).toBe('');
    expect(await quadro.locator('script').count()).toBe(0);
    expect(await quadro.locator('img').count()).toBe(1);
    expect(await quadro.locator('img[alt="Brasão de São Luís"]').evaluate((imagem: HTMLImageElement) =>
      imagem.complete && imagem.naturalWidth > 0)).toBe(true);
    expect(await quadro.locator('img[src="x"]').count()).toBe(0);
    expect(await quadro.getByText('Cargo fictício', { exact: false }).count()).toBeGreaterThan(0);
    expect(await quadro.getByText('Mãe fictícia <img src=x>', { exact: false }).count()).toBeGreaterThan(0);
    expect(await quadro.getByText('Pessoa Ficticia', { exact: false }).count()).toBeGreaterThan(0);
    expect(await pagina.evaluate(() => Reflect.has(window, 'intrusao'))).toBe(false);

    const duracoes: number[] = [];
    for (let indice = 0; indice < 5; indice += 1) {
      const inicio = await pagina.evaluate(() => performance.now());
      await pagina.getByLabel('Texto do bloco 1').fill(`${'X'.repeat(7900)} MARCADOR-PREVIA-${indice}`);
      await quadro.getByText(`MARCADOR-PREVIA-${indice}`, { exact: false }).waitFor();
      duracoes.push(await pagina.evaluate(() => performance.now()) - inicio);
    }
    const maiorDuracao = Math.max(...duracoes);
    expect(maiorDuracao).toBeLessThan(limiteTempo(200));
    process.stdout.write(`Prévia sintética de 45 anos: maior tempo edição-exibição ${maiorDuracao.toFixed(1)} ms.\n`);

    await pagina.locator('form select').last().selectOption('progressao');
    await pagina.getByRole('button', { name: 'Adicionar bloco' }).click();
    await pagina.getByLabel('Texto do bloco 2').fill('Segundo bloco fictício');
    await pagina.getByRole('button', { name: 'Subir bloco 2' }).click();
    expect(await pagina.getByLabel('Texto do bloco 1').inputValue()).toBe('Segundo bloco fictício');
    await pagina.getByRole('checkbox', { name: 'Ativar bloco 2' }).uncheck();
    await quadro.getByText('Segundo bloco fictício').waitFor();
    expect(await quadro.getByText('MARCADOR-PREVIA-4', { exact: false }).count()).toBe(0);
    await pagina.getByLabel('Motivo da alteração dos blocos').fill('Edição fictícia de blocos');
    await pagina.getByRole('button', { name: 'Salvar blocos' }).click();
    await pagina.getByText('Blocos salvos na revisão 2.', { exact: false }).waitFor();
    expect(estado.rascunho?.blocos.map((bloco) => [bloco.codigo, bloco.ativo])).toEqual([
      ['progressao', true], ['contratacao', false],
    ]);
    expect(await pagina.getByLabel('Fim do período').isDisabled()).toBe(false);
    expect(await pagina.getByText('Há alterações não salvas.').count()).toBe(0);

    await pagina.getByLabel('Texto do bloco 1').fill('Alteração que deve ser preservada');
    await pagina.getByLabel('Motivo da alteração dos blocos').fill('Tentativa fictícia');
    estado.conflito = true;
    await pagina.getByRole('button', { name: 'Salvar blocos' }).click();
    await pagina.getByRole('alert').getByText(/O rascunho foi alterado/).waitFor();
    expect(await pagina.getByLabel('Texto do bloco 1').inputValue()).toBe('Alteração que deve ser preservada');
    estado.conflito = false;
    estado.falhaRede = true;
    await pagina.getByRole('button', { name: 'Salvar blocos' }).click();
    await pagina.getByRole('alert').getByText(/Não foi possível confirmar a gravação/).waitFor();
    expect(await pagina.getByLabel('Texto do bloco 1').inputValue()).toBe('Alteração que deve ser preservada');
    expect(await pagina.evaluate(() => {
      const evento = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(evento);
      return evento.defaultPrevented;
    })).toBe(true);
    estado.falhaRede = false;
    await pagina.getByRole('button', { name: 'Salvar blocos' }).click();
    await pagina.getByText('Blocos salvos na revisão 3.', { exact: false }).waitFor();
    await abrirRascunho(pagina);
    await selecionarAba(pagina, 'Blocos de texto');
    expect(await pagina.getByLabel('Texto do bloco 1').inputValue()).toBe('Alteração que deve ser preservada');
    expect(await pagina.getByRole('checkbox', { name: 'Ativar bloco 2' }).isChecked()).toBe(false);

    await pagina.setViewportSize({ width: 375, height: 812 });
    const medidas = await pagina.evaluate(() => ({
      tela: document.documentElement.clientWidth, conteudo: document.documentElement.scrollWidth,
      // Fatia 8: só "Continuar de onde parei" fica no localStorage, e só com identificadores.
      local: Object.keys(localStorage).filter((chave) => !chave.startsWith('sisdoc:recentes:')).length, sessao: sessionStorage.length,
      recentes: Object.keys(localStorage).filter((chave) => chave.startsWith('sisdoc:recentes:')).map((chave) => localStorage.getItem(chave) ?? ''),
    }));
    expect(medidas.conteudo).toBeLessThanOrEqual(medidas.tela);
    expect(medidas.local).toBe(0);
    for (const valor of medidas.recentes) {
      for (const item of JSON.parse(valor) as Array<Record<string, unknown>>) expect(Object.keys(item).every((campo) => ['t', 'id', 'v', 'em'].includes(campo))).toBe(true);
    }
    expect(medidas.sessao).toBe(0);
  });

  it('rejeita dados de prévia recebidos após mudança da revisão', async () => {
    await pagina.goto(endereco);
    await iniciarCalculo(pagina);
    await calcularTabela(pagina);
    await pagina.getByRole('button', { name: 'Salvar rascunho' }).click();
    await pagina.getByText('Rascunho salvo na revisão 1.', { exact: false }).waitFor();

    await pagina.frameLocator('iframe[title="Prévia provisória da DOF"]').getByText(/PRÉVIA PROVISÓRIA/).waitFor();
    estado.adiarPrevia = true;
    await pagina.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect.poll(() => estado.liberarPrevia !== null).toBe(true);
    await selecionarAba(pagina, 'Dados do servidor');
    expect(await pagina.getByLabel('Motivo da alteração do processo').isVisible()).toBe(false);
    await pagina.getByLabel('Número do processo').fill('1234/5678');
    expect(await pagina.getByLabel('Motivo da alteração do processo').isVisible()).toBe(true);
    await pagina.getByLabel('Motivo da alteração do processo').fill('Processo fictício');
    await pagina.getByRole('button', { name: 'Salvar processo' }).click();
    await pagina.getByText('Processo salvo na revisão 2.', { exact: false }).waitFor();
    estado.adiarPrevia = false;
    estado.liberarPrevia?.();
    await pagina.frameLocator('iframe[title="Prévia provisória da DOF"]').getByText('1234/5678', { exact: true }).waitFor();
  });

  it('vincula a verificação à prévia aberta e rejeita alteração da fonte ou resposta antiga', async () => {
    await pagina.goto(endereco);
    await iniciarCalculo(pagina);
    await calcularTabela(pagina);
    await pagina.getByRole('button', { name: 'Salvar rascunho' }).click();
    await selecionarAba(pagina, 'Conferência');
    await pagina.frameLocator('iframe[title="Prévia provisória da DOF"]').getByText(/PRÉVIA PROVISÓRIA/).waitFor();
    await pagina.getByRole('button', { name: 'Verificar pendências para conferência' }).click();
    await pagina.getByText('A prévia aberta e esta consulta usaram as mesmas revisões', { exact: false }).waitFor();
    await pagina.evaluate(() => window.dispatchEvent(new Event('focus')));
    await pagina.frameLocator('iframe[title="Prévia provisória da DOF"]').getByText(/PRÉVIA PROVISÓRIA/).waitFor();
    expect(await pagina.getByText('Esta consulta não foi vinculada a uma prévia aberta.', { exact: false }).count()).toBe(0);
    await pagina.getByRole('button', { name: 'Verificar pendências para conferência' }).click();
    await pagina.getByText('A prévia aberta e esta consulta usaram as mesmas revisões', { exact: false }).waitFor();

    estado.revisaoFonte += 1;
    await pagina.getByRole('button', { name: 'Verificar pendências para conferência' }).click();
    await pagina.getByRole('alert').getByText(/A fonte ou a revisão do rascunho mudou desde a prévia/).waitFor();
    expect(await pagina.getByText('A prévia aberta e esta consulta usaram as mesmas revisões', { exact: false }).count()).toBe(0);
    await pagina.evaluate(() => window.dispatchEvent(new Event('focus')));
    await pagina.frameLocator('iframe[title="Prévia provisória da DOF"]').getByText(/PRÉVIA PROVISÓRIA/).waitFor();
    await pagina.getByRole('button', { name: 'Verificar pendências para conferência' }).click();
    await pagina.getByText('A prévia aberta e esta consulta usaram as mesmas revisões', { exact: false }).waitFor();

    estado.adiarPreconferencia = true;
    await pagina.getByRole('button', { name: 'Verificar pendências para conferência' }).click();
    await expect.poll(() => estado.liberarPreconferencia !== null).toBe(true);
    estado.revisaoFonte += 1;
    await pagina.evaluate(() => window.dispatchEvent(new Event('focus')));
    await pagina.frameLocator('iframe[title="Prévia provisória da DOF"]').getByText(/PRÉVIA PROVISÓRIA/).waitFor();
    estado.adiarPreconferencia = false;
    estado.liberarPreconferencia?.();
    await pagina.getByRole('alert').getByText(/a prévia foi alterada/).waitFor();
    expect(await pagina.getByText('A prévia aberta e esta consulta usaram as mesmas revisões', { exact: false }).count()).toBe(0);
    await pagina.getByRole('button', { name: 'Verificar pendências para conferência' }).click();
    await pagina.getByText('A prévia aberta e esta consulta usaram as mesmas revisões', { exact: false }).waitFor();
  });

  it('edita identificação somente na declaração, reabre ajustes e adapta a prévia às telas', async () => {
    await pagina.goto(endereco);
    await iniciarCalculo(pagina);
    await calcularTabela(pagina);
    await pagina.getByRole('button', { name: 'Salvar rascunho' }).click();
    await pagina.getByText('Rascunho salvo na revisão 1.', { exact: false }).waitFor();
    await abrirRascunho(pagina);
    await selecionarAba(pagina, 'Dados do servidor');
    const escritas = estado.escritas;
    await pagina.getByLabel('Nome completo', { exact: true }).fill('Nome ajustado na declaração');
    const quadro = pagina.frameLocator('iframe[title="Prévia provisória da DOF"]');
    await quadro.getByText('Nome ajustado na declaração', { exact: true }).waitFor();
    expect(estado.escritas).toBe(escritas);
    expect(await pagina.getByText(`Referência: ${nome}`, { exact: false }).isVisible()).toBe(true);
    for (const [width, height] of [[1366, 768], [1920, 1080], [390, 844]]) {
      await pagina.setViewportSize({ width, height });
      expect(await pagina.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      if (width > 800) {
        await pagina.getByRole('button', { name: 'Página inteira', exact: true }).click();
        await expect.poll(async () => {
          const caixa = await pagina.locator('.janela-previa').boundingBox();
          const rodape = await pagina.locator('.barra-totais').boundingBox();
          if (!caixa || !rodape) throw new Error('Prévia e rodapé devem estar disponíveis.');
          return caixa.y + caixa.height - rodape.y;
        }).toBeLessThanOrEqual(0);
      }
      if (process.env.SISDOC_TEST_CAPTURAS) await pagina.screenshot({
        path: path.join(process.env.SISDOC_TEST_CAPTURAS, `sisdoc-previa-${width}.png`), fullPage: false,
      });
    }
    await pagina.setViewportSize({ width: 1366, height: 900 });
    expect(await pagina.getByRole('button', { name: 'Ampliar prévia', exact: true }).count()).toBe(0);
    expect(await pagina.getByLabel(/Largura do editor/).count()).toBe(0);
    await selecionarAba(pagina, 'Tabela ano a ano');
    await calcularTabela(pagina);
    await pagina.getByLabel('Motivo dos lançamentos ou da alteração').fill('Nome ajustado somente na declaração fictícia');
    await pagina.getByRole('button', { name: 'Salvar alterações' }).click();
    await pagina.getByText('Rascunho salvo na revisão 2.', { exact: false }).waitFor();
    expect(estado.rascunho?.entrada.ajustesCadastro?.nome).toBe('Nome ajustado na declaração');
    await abrirRascunho(pagina);
    await selecionarAba(pagina, 'Dados do servidor');
    expect(await pagina.getByLabel('Nome completo', { exact: true }).inputValue()).toBe('Nome ajustado na declaração');
    await pagina.getByRole('button', { name: 'Usar referência para Nome completo' }).click();
    expect(await pagina.getByLabel('Nome completo', { exact: true }).inputValue()).toBe(nome);
    expect(estado.erros).toEqual([]);
  });

  it('atualiza a prévia válida em até 200 ms no limite técnico de blocos', async () => {
    await pagina.goto(endereco);
    await iniciarCalculo(pagina);
    await calcularTabela(pagina);
    await pagina.getByRole('button', { name: 'Salvar rascunho' }).click();
    await pagina.getByText('Rascunho salvo na revisão 1.', { exact: false }).waitFor();
    if (!estado.rascunho) throw new Error('Rascunho sintético ausente.');
    estado.rascunho = {
      ...estado.rascunho,
      blocos: Array.from({ length: 200 }, (_, indice) => ({
        id: `aaaaaaaa-aaaa-4aaa-8aaa-${String(indice + 1).padStart(12, '0')}`,
        codigo: 'complementares', ativo: true, texto: `BLOCO-${indice + 1}-`.padEnd(100, 'x'),
      })),
    };
    await abrirRascunho(pagina);
    await pagina.evaluate(() => window.dispatchEvent(new Event('focus')));
    const quadro = pagina.frameLocator('iframe[title="Prévia provisória da DOF"]');
    await quadro.getByText('BLOCO-200-', { exact: false }).waitFor();
    await selecionarAba(pagina, 'Blocos de texto');
    expect(await quadro.locator('.frequencia tbody tr').count()).toBe(46);
    const duracoes: number[] = [];
    for (let indice = 0; indice < 5; indice += 1) {
      const inicio = await pagina.evaluate(() => performance.now());
      await pagina.getByLabel('Texto do bloco 200').fill(`LIMITE-${indice}-`.padEnd(100, 'x'));
      await quadro.getByText(`LIMITE-${indice}-`, { exact: false }).waitFor();
      duracoes.push(await pagina.evaluate(() => performance.now()) - inicio);
    }
    const maiorDuracao = Math.max(...duracoes);
    expect(maiorDuracao).toBeLessThan(limiteTempo(200));
    process.stdout.write(
      `Prévia sintética no limite (45 anos, 200 blocos, 20.000 caracteres): ${maiorDuracao.toFixed(1)} ms.\n`,
    );
  });

  it('mantém a prévia abaixo de um segundo com muitos delimitadores malformados', async () => {
    await pagina.goto(endereco);
    await iniciarCalculo(pagina);
    await calcularTabela(pagina);
    await pagina.getByRole('button', { name: 'Salvar rascunho' }).click();
    await pagina.getByText('Rascunho salvo na revisão 1.', { exact: false }).waitFor();
    if (!estado.rascunho) throw new Error('Rascunho sintético ausente.');
    estado.rascunho = {
      ...estado.rascunho,
      blocos: Array.from({ length: 200 }, (_, indice) => ({
        id: `aaaaaaaa-aaaa-4aaa-8aaa-${String(indice + 1).padStart(12, '0')}`,
        codigo: 'complementares', ativo: true, texto: `${'}}X'.repeat(33)}Z`,
      })),
    };
    await abrirRascunho(pagina);
    await pagina.evaluate(() => window.dispatchEvent(new Event('focus')));
    const quadro = pagina.frameLocator('iframe[title="Prévia provisória da DOF"]');
    await quadro.getByText('Há expressões de variáveis malformadas nos blocos ativos.').waitFor();
    expect(await quadro.locator('mark').count()).toBe(6600);
    await selecionarAba(pagina, 'Blocos de texto');
    const duracoes: number[] = [];
    for (let indice = 0; indice < 5; indice += 1) {
      const inicio = await pagina.evaluate(() => performance.now());
      await pagina.getByLabel('Texto do bloco 200').fill(`MARCADOR-MALFORMADO-${indice}`.padEnd(100, '}'));
      await quadro.getByText(`MARCADOR-MALFORMADO-${indice}`, { exact: false }).waitFor();
      duracoes.push(await pagina.evaluate(() => performance.now()) - inicio);
    }
    const maiorDuracao = Math.max(...duracoes);
    expect(maiorDuracao).toBeLessThan(limiteTempo(1000));
    process.stdout.write(
      `Prévia sintética com delimitadores malformados (45 anos, 200 blocos, 20.000 caracteres): ${maiorDuracao.toFixed(1)} ms.\n`,
    );
  });

  it('valida e salva o processo somente com máscara configurada, preservando alterações pendentes', async () => {
    await pagina.goto(endereco);
    await iniciarCalculo(pagina);
    await calcularTabela(pagina);
    await pagina.getByRole('button', { name: 'Salvar rascunho' }).click();
    await pagina.getByText('Rascunho salvo na revisão 1.', { exact: false }).waitFor();
    await selecionarAba(pagina, 'Dados do servidor');
    await pagina.getByLabel('Número do processo').fill('12345678');
    await pagina.getByLabel('Motivo da alteração do processo').fill('Processo fictício');
    expect(await pagina.getByRole('button', { name: 'Adicionar bloco', includeHidden: true }).isDisabled()).toBe(true);
    await pagina.getByRole('button', { name: 'Salvar processo' }).click();
    await pagina.getByRole('alert').getByText(/Confira o número do processo/).waitFor();
    expect(estado.escritas).toBe(1);
    await pagina.getByLabel('Número do processo').fill('1234/5678');
    await pagina.getByRole('button', { name: 'Salvar processo' }).click();
    await pagina.getByText('Processo salvo na revisão 2.', { exact: false }).waitFor();
    expect(estado.rascunho?.processo).toBe('1234/5678');
    await selecionarAba(pagina, 'Blocos de texto');
    expect(await pagina.getByRole('button', { name: 'Adicionar bloco' }).isDisabled()).toBe(false);
    await pagina.getByRole('button', { name: 'Adicionar bloco' }).click();
    await pagina.getByLabel('Texto do bloco 1').fill('Referência {{processo}}');
    await pagina.evaluate(() => window.dispatchEvent(new Event('focus')));
    await pagina.frameLocator('iframe[title="Prévia provisória da DOF"]')
      .getByText('Referência 1234/5678').waitFor();
    await pagina.getByLabel('Motivo da alteração dos blocos').fill('Referência fictícia');
    await pagina.getByRole('button', { name: 'Salvar blocos' }).click();
    await pagina.getByText('Blocos salvos na revisão 3.', { exact: false }).waitFor();

    await selecionarAba(pagina, 'Dados do servidor');
    await pagina.getByLabel('Número do processo').fill('9999/9999');
    await pagina.getByLabel('Motivo da alteração do processo').fill('Correção fictícia');
    estado.conflito = true;
    await pagina.getByRole('button', { name: 'Salvar processo' }).click();
    await pagina.getByRole('alert').getByText(/O rascunho foi alterado/).waitFor();
    expect(await pagina.getByLabel('Número do processo').inputValue()).toBe('9999/9999');
    estado.conflito = false;
    estado.falhaRede = true;
    await pagina.getByRole('button', { name: 'Salvar processo' }).click();
    await pagina.getByRole('alert').getByText(/Não foi possível confirmar a gravação/).waitFor();
    expect(await pagina.getByLabel('Número do processo').inputValue()).toBe('9999/9999');
    estado.falhaRede = false;
    await pagina.getByRole('button', { name: 'Salvar processo' }).click();
    await pagina.getByText('Processo salvo na revisão 4.', { exact: false }).waitFor();
    if (!estado.rascunho) throw new Error('Rascunho sintético ausente.');
    estado.rascunho = { ...estado.rascunho, mascarasProcesso: [] };
    await abrirRascunho(pagina);
    await selecionarAba(pagina, 'Dados do servidor');
    await pagina.getByText('Nenhuma máscara de processo está configurada.', { exact: false }).waitFor();
    expect(await pagina.getByLabel('Número do processo').inputValue()).toBe('9999/9999');
    expect(await pagina.getByLabel('Número do processo').isDisabled()).toBe(true);
    await pagina.getByRole('checkbox', { name: 'Confirmo a remoção do número de processo.' }).check();
    await pagina.getByLabel('Motivo da alteração do processo').fill('Remoção fictícia');
    await pagina.getByRole('button', { name: 'Salvar processo' }).click();
    await pagina.getByText('Processo salvo na revisão 5.', { exact: false }).waitFor();
    expect(estado.rascunho?.processo).toBeNull();
  });

  it('encaminha apenas rascunho salvo, mostra consulta ao destinatário e recolhe com motivo', async () => {
    await pagina.goto(endereco);
    await iniciarCalculo(pagina);
    await calcularTabela(pagina);
    await pagina.getByRole('button', { name: 'Salvar rascunho' }).click();
    await pagina.getByText('Rascunho salvo na revisão 1.', { exact: false }).waitFor();

    await selecionarAba(pagina, 'Blocos de texto');
    await pagina.getByRole('button', { name: 'Adicionar bloco' }).click();
    expect(await pagina.getByRole('button', { name: 'Escolher coordenador', includeHidden: true }).isDisabled()).toBe(true);
    expect(await pagina.getByRole('button', { name: 'Escolher coordenador', includeHidden: true }).getAttribute('aria-describedby'))
      .toBe('aviso-bloqueio-encaminhamento');
    // Motivos em texto ao lado dos botões (FR-032): Salvar nomeia a aba com a alteração pendente.
    const salvarAlteracoes = pagina.getByRole('button', { name: 'Salvar alterações', exact: true });
    expect(await salvarAlteracoes.isDisabled()).toBe(true);
    expect(await motivoDe(salvarAlteracoes)).toBe('Salve ou descarte as alterações da aba Blocos de texto.');
    expect(await motivoDe(pagina.getByRole('button', { name: 'Salvar blocos', exact: true })))
      .toBe('Informe o motivo da alteração dos blocos.');
    await pagina.getByRole('button', { name: 'Remover bloco novo 1' }).click();
    expect(await motivoDe(pagina.getByRole('button', { name: 'Salvar blocos', exact: true })))
      .toBe('Nenhuma alteração nos blocos para salvar.');
    expect(await motivoDe(salvarAlteracoes)).toBe('Nenhuma alteração para salvar.');
    await selecionarAba(pagina, 'Conferência');
    await pagina.getByRole('button', { name: 'Escolher coordenador' }).click();
    const encaminhar = pagina.getByRole('button', { name: 'Encaminhar rascunho', exact: true });
    expect(await encaminhar.isDisabled()).toBe(true);
    expect(await motivoDe(encaminhar)).toBe('Selecione o coordenador destinatário.');
    await pagina.getByLabel('Coordenador destinatário').selectOption(coordenadorId);
    expect(await motivoDe(encaminhar)).toBeNull();
    estado.falhaRede = true;
    await pagina.getByRole('button', { name: 'Encaminhar rascunho' }).click();
    await pagina.getByRole('alert').getByText(/Não foi possível confirmar a operação/).waitFor();
    expect(estado.rascunho?.encaminhamento).toBeNull();
    estado.falhaRede = false;
    await pagina.getByRole('button', { name: 'Encaminhar rascunho' }).click();
    await pagina.getByText('Rascunho encaminhado na revisão 2.', { exact: false }).waitFor();
    expect(await salvarAlteracoes.isDisabled()).toBe(true);
    expect(await motivoDe(salvarAlteracoes)).toBe('Rascunho encaminhado: recolha o encaminhamento na aba Conferência para editar.');
    // Encaminhado pelo próprio autor: blocos, processo e cálculo dizem por que estão bloqueados (FR-032).
    const leitura = 'Rascunho encaminhado: edição indisponível até o recolhimento do encaminhamento.';
    await selecionarAba(pagina, 'Blocos de texto');
    expect(await motivoDe(pagina.getByRole('button', { name: 'Salvar blocos', exact: true }))).toBe(leitura);
    await selecionarAba(pagina, 'Dados do servidor');
    expect(await motivoDe(pagina.getByRole('button', { name: 'Salvar processo', exact: true }))).toBe(leitura);
    await selecionarAba(pagina, 'Período');
    expect(await motivoDe(pagina.getByRole('button', { name: 'Preparar tabela anual', exact: true })))
      .toBe('Rascunho encaminhado: recolha o encaminhamento na aba Conferência para editar.');
    await selecionarAba(pagina, 'Conferência');
    expect(await pagina.getByLabel('Faltas em 1980').isDisabled()).toBe(true);
    expect(await pagina.getByLabel('Número do processo').isDisabled()).toBe(true);
    expect(await pagina.getByRole('button', { name: 'Adicionar bloco', includeHidden: true }).isDisabled()).toBe(true);
    expect(estado.rascunho?.encaminhamento?.destinatarioId).toBe(coordenadorId);
    await pagina.evaluate(() => window.dispatchEvent(new Event('focus')));
    await pagina.frameLocator('iframe[title="Prévia provisória da DOF"]').getByText(/PRÉVIA PROVISÓRIA/).waitFor();
    await pagina.getByRole('button', { name: 'Verificar pendências para conferência' }).click();
    await pagina.getByText('Rascunho não conferido — revisão 2,', { exact: false }).waitFor();
    expect(await pagina.getByText('A aprovação do modelo ainda não foi verificada.').count()).toBe(1);

    estado.papel = 'coordenador';
    await pagina.reload();
    await menu(pagina, 'DOFs').click();
    await clicarAbaEncaminhadas(pagina);
    await pagina.getByText('Analista Ficticio', { exact: true }).waitFor();
    await pagina.getByRole('button', { name: /Abrir DOF de Pessoa Ficticia/ }).click();
    await pagina.getByText('Rascunho encaminhado — revisão 2.', { exact: false }).waitFor();
    expect(await pagina.getByLabel('Faltas em 1980').isDisabled()).toBe(true);
    expect(await pagina.getByLabel('Número do processo').isDisabled()).toBe(true);
    expect(await pagina.getByRole('button', { name: 'Recolher encaminhamento' }).count()).toBe(0);
    await pagina.evaluate(() => window.dispatchEvent(new Event('focus')));
    await pagina.frameLocator('iframe[title="Prévia provisória da DOF"]').getByText(/PRÉVIA PROVISÓRIA/).waitFor();

    await selecionarAba(pagina, 'Conferência');
    await pagina.getByRole('button', { name: 'Verificar pendências para conferência' }).click();
    await pagina.getByText('Rascunho não conferido — revisão 2,', { exact: false }).waitFor();
    estado.papel = 'analista';
    await pagina.reload();
    await abrirRascunho(pagina);
    await selecionarAba(pagina, 'Conferência');
    await pagina.getByLabel('Motivo do recolhimento').fill('Correção fictícia necessária');
    expect(await pagina.getByText('Há alterações não salvas.').count()).toBe(1);
    estado.falhaRede = true;
    await pagina.getByRole('button', { name: 'Recolher encaminhamento' }).click();
    await pagina.getByRole('alert').getByText(/Não foi possível confirmar a operação/).waitFor();
    expect(await pagina.getByLabel('Motivo do recolhimento').inputValue()).toBe('Correção fictícia necessária');
    estado.falhaRede = false;
    await pagina.getByRole('button', { name: 'Recolher encaminhamento' }).click();
    await pagina.getByText('Encaminhamento recolhido na revisão 3.', { exact: false }).waitFor();
    expect(estado.rascunho?.encaminhamento).toBeNull();
    expect(await pagina.getByLabel('Faltas em 1980').isEnabled()).toBe(true);
    expect(await pagina.getByText('Há alterações não salvas.').count()).toBe(0);
  });

  it('devolve rascunho com motivo e o apresenta somente ao autor sem interpretar HTML', async () => {
    await pagina.goto(endereco);
    await iniciarCalculo(pagina);
    await calcularTabela(pagina);
    await pagina.getByRole('button', { name: 'Salvar rascunho' }).click();
    await selecionarAba(pagina, 'Conferência');
    await pagina.getByRole('button', { name: 'Escolher coordenador' }).click();
    await pagina.getByLabel('Coordenador destinatário').selectOption(coordenadorId);
    await pagina.getByRole('button', { name: 'Encaminhar rascunho' }).click();
    await pagina.getByText('Rascunho encaminhado na revisão 2.', { exact: false }).waitFor();

    estado.papel = 'coordenador';
    await pagina.reload();
    await menu(pagina, 'DOFs').click();
    await clicarAbaEncaminhadas(pagina);
    await pagina.getByRole('button', { name: /Abrir DOF de Pessoa Ficticia/ }).click();
    await selecionarAba(pagina, 'Conferência');
    await pagina.getByRole('heading', { name: 'Devolver para ajustes' }).waitFor();
    expect(await pagina.getByRole('heading', { name: 'Última devolução para ajustes' }).count()).toBe(0);
    const motivo = 'Ajustar dado fictício <img src="x" onerror="alert(1)">';
    await pagina.getByLabel('Motivo da devolução').fill(motivo);
    expect(await pagina.getByText('Há alterações não salvas.').count()).toBe(1);
    estado.conflito = true;
    await pagina.getByRole('button', { name: 'Devolver rascunho' }).click();
    await pagina.getByRole('alert').getByText(/O rascunho foi alterado/).waitFor();
    expect(await pagina.getByLabel('Motivo da devolução').inputValue()).toBe(motivo);
    estado.conflito = false;
    estado.falhaRede = true;
    await pagina.getByRole('button', { name: 'Devolver rascunho' }).click();
    await pagina.getByRole('alert').getByText(/Não foi possível confirmar a devolução/).waitFor();
    expect(estado.rascunho?.encaminhamento).not.toBeNull();
    estado.falhaRede = false;
    await pagina.getByRole('button', { name: 'Devolver rascunho' }).click();
    await pagina.getByText('Rascunho devolvido para ajustes. Ele continua não conferido.').waitFor();
    await pagina.getByText('Nenhum documento nesta aba.').waitFor();
    expect(estado.rascunho).toMatchObject({ revisao: 3, status: 'rascunho', encaminhamento: null });
    expect(estado.devolucao?.motivo).toBe(motivo);
    expect(await pagina.getByText('Há alterações não salvas.').count()).toBe(0);

    estado.papel = 'analista';
    await pagina.reload();
    estado.falhaConsultaDevolucao = true;
    await abrirRascunho(pagina);
    await pagina.getByRole('alert').getByText('Falha sintética de devolução.').waitFor();
    estado.falhaConsultaDevolucao = false;
    await pagina.getByRole('button', { name: 'Tentar novamente', exact: true }).click();
    await pagina.getByRole('heading', { name: 'Última devolução para ajustes' }).waitFor();
    expect(await pagina.getByRole('alert').count()).toBe(0);
    expect(await pagina.getByText(motivo, { exact: true }).count()).toBe(1);
    expect(await pagina.locator('img[src="x"]').count()).toBe(0);
    const armazenamentos = await pagina.evaluate(() => JSON.stringify([localStorage, sessionStorage]));
    expect(armazenamentos).not.toContain(motivo);
    expect(await pagina.getByLabel('Faltas em 1980').isEnabled()).toBe(true);
    expect(await pagina.getByRole('button', { name: 'Conferir DOF provisória', includeHidden: true }).count()).toBe(0);
    estado.adiarConsultaDevolucao = true;
    await selecionarAba(pagina, 'Dados do servidor');
    await pagina.getByLabel('Número do processo').fill('1234/5678');
    await pagina.getByLabel('Motivo da alteração do processo').fill('Ajuste fictício após devolução');
    await pagina.getByRole('button', { name: 'Salvar processo' }).click();
    await pagina.getByText('Processo salvo na revisão 4.', { exact: false }).waitFor();
    await expect.poll(() => estado.liberarConsultaDevolucao !== null).toBe(true);
    expect(await pagina.getByText('Consultando devoluções...', { exact: true }).count()).toBe(1);
    expect(await pagina.getByText(motivo, { exact: true }).count()).toBe(0);
    estado.adiarConsultaDevolucao = false;
    estado.liberarConsultaDevolucao?.();
    await pagina.getByText(motivo, { exact: true }).waitFor();
  });

  it('confere a prévia revisada e devolve a DOF conferida ao autor', async () => {
    await pagina.goto(endereco);
    await iniciarCalculo(pagina);
    await calcularTabela(pagina);
    await pagina.getByRole('button', { name: 'Salvar rascunho' }).click();
    await selecionarAba(pagina, 'Dados do servidor');
    await pagina.getByLabel('Número do processo').fill('1234/5678');
    await pagina.getByLabel('Motivo da alteração do processo').fill('Processo fictício');
    await pagina.getByRole('button', { name: 'Salvar processo' }).click();
    await pagina.getByText('Processo salvo na revisão 2.', { exact: false }).waitFor();
    await selecionarAba(pagina, 'Conferência');
    await pagina.getByRole('button', { name: 'Escolher coordenador' }).click();
    await pagina.getByLabel('Coordenador destinatário').selectOption(coordenadorId);
    await pagina.getByRole('button', { name: 'Encaminhar rascunho' }).click();
    await pagina.getByText('Rascunho encaminhado na revisão 3.', { exact: false }).waitFor();

    estado.papel = 'coordenador';
    await pagina.reload();
    await menu(pagina, 'DOFs').click();
    await clicarAbaEncaminhadas(pagina);
    await pagina.getByRole('button', { name: /Abrir DOF de Pessoa Ficticia/ }).click();
    // F5 no documento (sem lista anterior na memória): o aviso de sucesso de Conferir não pode sumir (revisão da fatia 6).
    await pagina.getByRole('heading', { name: 'Resultado salvo' }).waitFor();
    await pagina.reload();
    await pagina.getByRole('heading', { name: 'Resultado salvo' }).waitFor();
    await selecionarAba(pagina, 'Conferência');
    await pagina.evaluate(() => window.dispatchEvent(new Event('focus')));
    await pagina.frameLocator('iframe[title="Prévia provisória da DOF"]').getByText(/PRÉVIA PROVISÓRIA/).waitFor();
    await pagina.getByRole('button', { name: 'Verificar pendências para conferência' }).click();
    await pagina.getByText('Nenhum bloqueio técnico identificado nesta consulta.').waitFor();
    expect(await pagina.getByRole('button', { name: 'Conferir DOF provisória' }).isDisabled()).toBe(true);
    await pagina.getByRole('checkbox', { name: /Revisei a prévia/ }).check();
    estado.falhaRede = true;
    await pagina.getByRole('button', { name: 'Conferir DOF provisória' }).click();
    await pagina.getByRole('alert').getByText('Não foi possível confirmar a conferência.', { exact: false }).waitFor();
    expect(estado.conferido).toBeNull();
    estado.falhaRede = false;
    await pagina.getByRole('button', { name: 'Verificar pendências para conferência' }).click();
    await pagina.getByRole('checkbox', { name: /Revisei a prévia/ }).check();
    estado.revisaoFonte += 1;
    await pagina.getByRole('button', { name: 'Conferir DOF provisória' }).click();
    await pagina.getByRole('alert').getByText(/A fonte ou as pendências mudaram/).waitFor();
    expect(estado.conferido).toBeNull();
    await pagina.evaluate(() => window.dispatchEvent(new Event('focus')));
    await pagina.getByRole('button', { name: 'Verificar pendências para conferência' }).click();
    await pagina.getByRole('checkbox', { name: /Revisei a prévia/ }).check();
    await pagina.getByRole('button', { name: 'Conferir DOF provisória' }).click();
    await pagina.getByText('DOF conferida. Consulte-a em DOFs conferidas', { exact: false }).waitFor();
    expect(estado.conferido).not.toBeNull();
    expect(await pagina.getByText('Há alterações não salvas.').count()).toBe(0);

    await menu(pagina, 'DOFs').click();
    await pagina.getByRole('button', { name: /^Conferidas/ }).click();
    await pagina.getByRole('button', { name: /Abrir DOF de Pessoa Ficticia/ }).waitFor();
    estado.revisaoFonte += 1;
    estado.falhaPreviaConferida = true;
    await pagina.getByRole('button', { name: /Abrir DOF de Pessoa Ficticia/ }).click();
    await pagina.getByRole('alert').getByText('Falha sintética de prévia.').waitFor();
    estado.falhaPreviaConferida = false;
    estado.revisaoPreviaInvalida = true;
    // A falha da prévia fica no estado único da tela (FR-030): o que falhou e "Tentar de novo".
    await pagina.getByRole('alert').getByText('Não foi possível carregar a prévia da DOF conferida.').waitFor();
    await pagina.getByRole('button', { name: 'Tentar de novo', exact: true }).click();
    await pagina.getByRole('alert').getByText('A DOF conferida mudou.', { exact: false }).waitFor();
    estado.revisaoPreviaInvalida = false;
    await pagina.getByRole('button', { name: 'Tentar de novo', exact: true }).click();
    const quadroConferido = pagina.frameLocator('iframe[title="Prévia atual da DOF conferida"]');
    await quadroConferido.getByText(/PRÉVIA PROVISÓRIA/).waitFor();
    await pagina.getByText('A pessoa ou o vínculo mudou após a conferência.', { exact: false }).waitFor();
    await quadroConferido.getByText(/Mãe fictícia <img src=x>/).waitFor();
    expect(await quadroConferido.locator('img[src="x"]').count()).toBe(0);
    expect(await pagina.locator('iframe[title="Prévia atual da DOF conferida"]').getAttribute('sandbox')).toBe('');
    expect(await quadroConferido.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute('content'))
      .toContain("default-src 'none'");
    // F5 na revisão: o aviso "DOF devolvida ao autor" também continua visível depois de devolver.
    await pagina.reload();
    await quadroConferido.getByText(/PRÉVIA PROVISÓRIA/).waitFor();
    // Fatia 7 (T124a): trilha da revisão aberta por endereço (grupo › aba › documento), com os níveis de cima acionáveis.
    const trilha = pagina.getByRole('navigation', { name: 'Trilha', exact: true });
    expect((await trilha.innerText()).replace(/\s+/g, ' ').trim()).toBe('DOFs › Conferidas › Revisão de DOF');
    expect(await trilha.locator('[aria-current="page"]').innerText()).toBe('Revisão de DOF');
    expect(await trilha.getByRole('button').allInnerTexts()).toEqual(['DOFs', 'Conferidas']);
    await pagina.getByLabel('Motivo da devolução ao autor').fill('Correção sintética <img src=x>');
    estado.falhaRede = true;
    await pagina.getByRole('button', { name: 'Devolver DOF para ajustes' }).click();
    await pagina.getByRole('alert').getByText('Não foi possível confirmar a devolução.', { exact: false }).waitFor();
    expect(estado.conferido).not.toBeNull();
    estado.falhaRede = false;
    await pagina.getByRole('button', { name: 'Devolver DOF para ajustes' }).click();
    await pagina.getByText('DOF devolvida ao autor como rascunho.', { exact: false }).waitFor();
    expect(estado.conferido).toBeNull();
    expect(estado.rascunho).toMatchObject({ status: 'rascunho', revisao: 5, encaminhamento: null });
    expect(await pagina.getByText('Há alterações não salvas.').count()).toBe(0);
    estado.papel = 'analista';
    await pagina.reload();
    await abrirRascunho(pagina);
    await pagina.getByText('Correção sintética <img src=x>', { exact: true }).waitFor();
    expect(await pagina.locator('img[src="x"]').count()).toBe(0);
  });

  it('mostra bloqueios preliminares e invalida o resultado diante de edições locais', async () => {
    await pagina.goto(endereco);
    await iniciarCalculo(pagina);
    await calcularTabela(pagina);
    await pagina.getByRole('button', { name: 'Salvar rascunho' }).click();
    await selecionarAba(pagina, 'Conferência');
    await pagina.getByRole('button', { name: 'Verificar pendências para conferência' }).click();
    await pagina.getByText('Rascunho não conferido — revisão 1,', { exact: false }).waitFor();
    await pagina.getByText('Informe o número do processo.').waitFor();
    expect(await pagina.getByText('A aprovação do modelo ainda não foi verificada.').count()).toBe(1);
    expect(await pagina.getByRole('button', { name: 'Conferir DOF provisória' }).count()).toBe(0);

    await selecionarAba(pagina, 'Dados do servidor');
    await pagina.getByLabel('Número do processo').fill('1234/5678');
    expect(await pagina.getByRole('button', { name: 'Verificar pendências para conferência', includeHidden: true }).isDisabled()).toBe(true);
    expect(await pagina.getByText('Rascunho não conferido — revisão 1,', { exact: false }).count()).toBe(0);
    await pagina.getByLabel('Número do processo').clear();
    await selecionarAba(pagina, 'Blocos de texto');
    await pagina.getByRole('button', { name: 'Adicionar bloco' }).click();
    await pagina.getByLabel('Texto do bloco 1').fill('Teste {{nome}} {{inexistente}} {{malformada');
    await pagina.getByLabel('Motivo da alteração dos blocos').fill('Teste de variáveis');
    await pagina.getByRole('button', { name: 'Salvar blocos' }).click();
    await pagina.getByText('Blocos salvos na revisão 2.', { exact: false }).waitFor();
    await pagina.evaluate(() => window.dispatchEvent(new Event('focus')));
    await pagina.frameLocator('iframe[title="Prévia provisória da DOF"]').getByText(/Expressão malformada/).first().waitFor();
    await selecionarAba(pagina, 'Conferência');
    await pagina.getByRole('button', { name: 'Verificar pendências para conferência' }).click();
    await pagina.getByText('Rascunho não conferido — revisão 2,', { exact: false }).waitFor();
    await pagina.getByText('Há variáveis indisponíveis.').waitFor();
    await pagina.getByText('Há expressões malformadas.').waitFor();

    estado.adiarPreconferencia = true;
    await pagina.getByRole('button', { name: 'Verificar pendências para conferência' }).click();
    await expect.poll(() => estado.liberarPreconferencia !== null).toBe(true);
    await selecionarAba(pagina, 'Dados do servidor');
    await pagina.getByLabel('Número do processo').fill('1234/5678');
    await pagina.getByLabel('Motivo da alteração do processo').fill('Processo fictício');
    await pagina.getByRole('button', { name: 'Salvar processo' }).click();
    await pagina.getByText('Processo salvo na revisão 3.', { exact: false }).waitFor();
    estado.liberarPreconferencia?.();
    await pagina.getByRole('alert').getByText(/O rascunho mudou durante a verificação/).waitFor();
    expect(await pagina.getByText('Rascunho não conferido — revisão 2,', { exact: false }).count()).toBe(0);
  });

  it('exige confirmação explícita do início ajustado sem conferir o rascunho', async () => {
    await pagina.goto(endereco);
    await iniciarCalculo(pagina);
    await selecionarAba(pagina, 'Período');
    await pagina.getByLabel('Início do período').fill('1979-01-01');
    await pagina.getByRole('button', { name: 'Preparar tabela anual' }).click();
    await calcularTabela(pagina);
    await pagina.getByRole('button', { name: 'Salvar rascunho' }).click();
    await pagina.getByText('Rascunho salvo na revisão 1.', { exact: false }).waitFor();
    await selecionarAba(pagina, 'Conferência');
    const botao = pagina.getByRole('button', { name: 'Confirmar ajuste do início' });
    expect(await botao.isDisabled()).toBe(true);
    await pagina.getByRole('button', { name: 'Verificar pendências para conferência' }).click();
    await pagina.getByText('Confirme o ajuste do início.').waitFor();
    await pagina.getByRole('checkbox', { name: 'Confirmei que o início efetivo deve ser ajustado à admissão informada.' }).check();
    await botao.click();
    await pagina.getByText('O autor confirmou o ajuste para este cálculo.', { exact: false }).waitFor();
    expect(estado.rascunho).toMatchObject({ revisao: 2, inicioAjustadoConfirmado: true, status: 'rascunho' });
    await pagina.getByRole('button', { name: 'Verificar pendências para conferência' }).click();
    await pagina.getByText('Rascunho não conferido — revisão 2,', { exact: false }).waitFor();
    expect(await pagina.getByText('Confirme o ajuste do início.').count()).toBe(0);
    expect(await pagina.getByRole('button', { name: 'Conferir', exact: true }).count()).toBe(0);
  });

  it('permite que os perfis de edição trabalhem com rascunhos e preserva controles administrativos', async () => {
    estado.papel = 'analista';
    await pagina.goto(endereco);
    await pagina.getByText('Operador Ficticio').waitFor();
    expect(await menu(pagina, 'DOFs').count()).toBe(1);
    await iniciarCalculo(pagina);
    await calcularTabela(pagina);
    expect(await pagina.getByRole('button', { name: 'Salvar rascunho' }).count()).toBe(1);
    pagina.once('dialog', (dialogo) => void dialogo.accept());
    estado.papel = 'admin';
    await pagina.reload();
    // Fatia 6: o F5 mantém a DOF nova (#/dofs/nova?vinculo=); o admin só calcula, sem gravar.
    await pagina.getByRole('heading', { name: /^DOF —/ }).waitFor();
    expect(await pagina.getByRole('button', { name: 'Salvar rascunho' }).count()).toBe(0);
    expect(await pagina.getByRole('button', { name: 'Início', exact: true }).count()).toBe(1);
    await menu(pagina, 'DOFs').click();
    await pagina.getByRole('heading', { name: 'DOFs', exact: true }).waitFor();

    estado.papel = 'coordenador';
    await pagina.reload();
    estado.falhaListagem = true;
    await menu(pagina, 'DOFs').click();
    await pagina.getByRole('alert').getByText('Falha sintética de listagem.').waitFor();
    estado.falhaListagem = false;
    estado.extras = 52;
    await pagina.getByRole('button', { name: 'Tentar de novo', exact: true }).click();
    await pagina.getByRole('button', { name: 'Próxima', exact: true }).waitFor();
    expect(await pagina.locator('tbody tr').count()).toBe(50);
    await pagina.getByRole('button', { name: 'Próxima', exact: true }).click();
    await pagina.getByText('Pessoa fictícia 01', { exact: true }).waitFor();
    expect(await pagina.locator('tbody tr').count()).toBe(2);
    await pagina.getByRole('button', { name: 'Anterior', exact: true }).click();
    await pagina.getByText('Pessoa fictícia 52', { exact: true }).waitFor();
  });
  /** Rascunho salvo direto na API simulada (45 anos, com processo), para as telas por perfil da fatia 2. */
  function semearRascunho(autorId: string, extras: Partial<RascunhoDof> = {}) {
    const calculo = solicitarCalculoDofSchema.parse({
      pessoaId, vinculoId, inicio: '1980-01-01', fim: '2024-12-31', confirmacaoDados: true,
      anos: Array.from({ length: 45 }, (_, indice) => ({
        ano: 1980 + indice, abrangencia: 'intervalo_declarado', faltas: 0, ts: 0, pf: 0, ip: 0, outros: 0, pb: 0, pv: 0, licencaPremio: 0,
      })),
    });
    const agora = new Date().toISOString();
    estado.rascunho = {
      id: documentoId, pessoaId, vinculoId, nome, matricula, admissao: '1980-01-01', revisao: 2, criadoEm: agora, atualizadoEm: agora,
      status: 'rascunho', entrada: calculo, resultado: resultadoSintetico(calculo, '1980-01-01'), inicioAjustadoConfirmado: false,
      blocos: [], processo: '1234/5678', mascarasProcesso: ['####/####'], encaminhamento: null, ...extras,
    };
    estado.autorId = autorId;
  }

  /** Abre a aba Conferência e verifica as pendências com a prova da prévia aberta. */
  async function verificarPendencias() {
    await selecionarAba(pagina, 'Conferência');
    await pagina.evaluate(() => window.dispatchEvent(new Event('focus')));
    await pagina.frameLocator('iframe[title="Prévia provisória da DOF"]').getByText(/PRÉVIA PROVISÓRIA/).waitFor();
    await pagina.getByRole('button', { name: 'Verificar pendências para conferência' }).click();
    await pagina.getByText('Nenhum bloqueio técnico identificado nesta consulta.').waitFor();
  }

  it('cria a DOF sem campo de motivo e envia a criação sem motivo', async () => {
    await pagina.goto(endereco);
    await iniciarCalculo(pagina);
    await calcularTabela(pagina);
    expect(await pagina.getByLabel('Motivo dos lançamentos ou da alteração').count()).toBe(0);
    await pagina.getByRole('button', { name: 'Salvar rascunho' }).click();
    await pagina.getByText('Rascunho salvo na revisão 1.', { exact: false }).waitFor();
    expect(estado.ultimaCriacao).not.toBeNull();
    expect(estado.ultimaCriacao).not.toHaveProperty('motivo');
  });

  it('o admin abre a DOF só para leitura, sem Editar, Conferir, Emitir, Devolver nem Encaminhar (SC-007)', async () => {
    semearRascunho(usuarioId);
    estado.papel = 'admin';
    await pagina.goto(endereco);
    await abrirRascunho(pagina);
    const ausentes = ['Salvar alterações', 'Salvar rascunho', 'Verificar pendências para conferência', 'Conferir DOF provisória',
      'Emitir agora', 'Escolher coordenador', 'Encaminhar rascunho', 'Recolher encaminhamento', 'Devolver rascunho'];
    // Os controles de edição que a leitura mostra (blocos, processo, início) ficam todos desabilitados.
    const desabilitados = ['Confirmar ajuste do início', 'Salvar blocos', 'Salvar processo', 'Adicionar bloco'];
    const contar = async () => {
      for (const rotulo of ausentes) {
        expect(await pagina.getByRole('button', { name: rotulo, exact: true, includeHidden: true }).count(), rotulo).toBe(0);
      }
      for (const rotulo of desabilitados) {
        for (const botao of await pagina.getByRole('button', { name: rotulo, exact: true, includeHidden: true }).all()) {
          expect(await botao.isDisabled(), rotulo).toBe(true);
        }
      }
    };
    await contar();
    expect(await pagina.getByLabel('Faltas em 1980').isDisabled()).toBe(true);
    await selecionarAba(pagina, 'Dados do servidor');
    expect(await pagina.getByLabel('Número do processo').isDisabled()).toBe(true);
    // Encaminhada a um coordenador: o admin continua só lendo, sem devolver.
    semearRascunho(usuarioId, {
      encaminhamento: { destinatarioId: coordenadorId, destinatarioNome: 'Coordenador Ficticio', destinatarioDisponivel: true, encaminhadoEm: new Date().toISOString() },
    });
    await pagina.reload();
    await abrirRascunho(pagina);
    await contar();
    // Conferida: o admin vê a prévia, sem "Emitir DOF" nem "Devolver DOF para ajustes".
    semearRascunho(usuarioId);
    estado.conferido = { conferidoEm: new Date().toISOString(), conferidoPorNome: 'Analista Ficticio', revisaoFonte: estado.revisaoFonte };
    await pagina.reload();
    await menu(pagina, 'DOFs').click();
    await pagina.getByRole('button', { name: /^Conferidas/ }).click();
    await pagina.getByRole('button', { name: /Abrir DOF de Pessoa Ficticia/ }).click();
    await pagina.frameLocator('iframe[title="Prévia atual da DOF conferida"]').getByText(/PRÉVIA PROVISÓRIA/).waitFor();
    for (const rotulo of ['Emitir DOF', 'Devolver DOF para ajustes']) {
      expect(await pagina.getByRole('button', { name: rotulo, exact: true }).count(), rotulo).toBe(0);
    }
    expect(await pagina.locator('summary').filter({ hasText: 'Emitir em lote' }).count()).toBe(0);
    expect(estado.escritas).toBe(0);
  });

  it('o analista vê Conferir e "Emitir agora" no próprio documento (matriz da fatia 3) e não no de outro autor', async () => {
    semearRascunho(usuarioId);
    await pagina.goto(endereco);
    await abrirRascunho(pagina);
    await verificarPendencias();
    expect(await pagina.getByRole('button', { name: 'Conferir DOF provisória', exact: true }).count()).toBe(1);
    // Fatia 3: "Emitir agora" aparece só porque a matriz mudou (emitir = analista, coordenador), sem mudança de tela.
    expect(await pagina.getByRole('button', { name: 'Emitir agora', exact: true }).count()).toBe(1);
    expect(await pagina.getByText(/não autoriza emissão/).count()).toBe(0);
    expect(await pagina.getByText(/Para emitir direto, use Emitir agora/).count()).toBe(1);
    // Outro analista: como na API, a lista não lhe oferece o rascunho de outro autor.
    estado.outroAnalista = true;
    await pagina.reload();
    await menu(pagina, 'DOFs').click();
    await pagina.locator('.paginacao-documentos').waitFor({ state: 'attached' }); // só existe com a lista carregada (fatia 4)
    expect(await pagina.getByRole('button', { name: /Abrir DOF de Pessoa Ficticia/ }).count()).toBe(0);
    // Coordenador que não é autor nem destinatário: abre e edita o rascunho compartilhado, mas não confere nem emite.
    estado.outroAnalista = false;
    estado.papel = 'coordenador';
    await pagina.reload();
    await abrirRascunho(pagina);
    await selecionarAba(pagina, 'Conferência');
    for (const rotulo of ['Verificar pendências para conferência', 'Conferir DOF provisória', 'Emitir agora']) {
      expect(await pagina.getByRole('button', { name: rotulo, exact: true, includeHidden: true }).count(), rotulo).toBe(0);
    }
    expect(await pagina.getByLabel('Faltas em 1980').isEnabled()).toBe(true);
  });

  it('o coordenador vê "Emitir agora" no próprio rascunho, num diálogo próprio com o resumo; Esc fecha sem emitir', async () => {
    estado.papel = 'coordenador';
    semearRascunho(coordenadorId);
    const nativos: string[] = [];
    pagina.on('dialog', (dialogo) => { nativos.push(dialogo.message()); void dialogo.dismiss(); });
    await pagina.goto(endereco);
    await abrirRascunho(pagina);
    await verificarPendencias();
    const emitirAgora = pagina.getByRole('button', { name: 'Emitir agora', exact: true });
    expect(await emitirAgora.isDisabled()).toBe(true);
    expect(await motivoDe(emitirAgora)).toBe('Marque a revisão acima para emitir.');
    // Com "Emitir agora" oferecido, a seção não diz que a verificação "não autoriza emissão" (FR-033).
    expect(await pagina.getByText(/não autoriza emissão/).count()).toBe(0);
    expect(await pagina.getByText(/Para emitir direto, use Emitir agora/).count()).toBe(1);
    await pagina.getByRole('checkbox', { name: /Revisei a prévia/ }).check();
    await emitirAgora.click();
    const dialogo = pagina.getByRole('dialog', { name: 'Emitir agora' });
    await dialogo.waitFor();
    const resumo = await dialogo.innerText();
    for (const trecho of ['DOF', nome, matricula, 'vínculo 1', 'Rascunho']) expect(resumo).toContain(trecho);
    expect(await dialogo.getByRole('button', { name: 'Emitir agora', exact: true }).isVisible()).toBe(true);
    // O foco inicial nunca fica na ação irreversível: um Enter repetido não emite (FR-031/FR-034).
    expect(await dialogo.getByRole('button', { name: 'Cancelar', exact: true }).evaluate((botao) => botao === document.activeElement)).toBe(true);
    await pagina.keyboard.press('Escape');
    await expect.poll(() => dialogo.count()).toBe(0);
    expect(estado.emissoes).toEqual([]);
    expect(await emitirAgora.evaluate((botao) => botao === document.activeElement)).toBe(true);
    // Enter abre o diálogo e o Enter seguinte cai em "Cancelar", não em "Emitir agora".
    await pagina.keyboard.press('Enter');
    await dialogo.waitFor();
    await pagina.keyboard.press('Enter');
    await expect.poll(() => dialogo.count()).toBe(0);
    expect(estado.emissoes).toEqual([]);
    estado.adiarEmissao = true;
    await emitirAgora.click();
    await dialogo.getByRole('button', { name: 'Emitir agora', exact: true }).click();
    await expect.poll(() => estado.liberarEmissao !== null).toBe(true);
    // Durante a emissão, o botão de conferir ao fundo não diz que está conferindo.
    expect(await pagina.getByRole('button', { name: 'Conferindo...', exact: true, includeHidden: true }).count()).toBe(0);
    expect(await pagina.getByRole('button', { name: 'Conferir DOF provisória', exact: true, includeHidden: true }).count()).toBe(1);
    estado.liberarEmissao?.();
    const tituloEmitida = pagina.getByRole('heading', { name: 'DOF emitida', exact: true });
    await tituloEmitida.waitFor();
    // O botão que abriu o diálogo saiu da tela: o foco vai para o título da DOF emitida, não para o body.
    await expect.poll(() => tituloEmitida.evaluate((titulo) => titulo === document.activeElement)).toBe(true);
    await pagina.getByText('Emitida sem conferência', { exact: true }).waitFor();
    expect(estado.emissoes).toHaveLength(1);
    expect(estado.emissoes[0].corpo).toEqual({
      revisao: 2, provaFonte: fonteSintetica(estado.rascunho as RascunhoDof, estado.admissao, estado.revisaoFonte).provaFonte,
      provaRelatorio: 'b'.repeat(63) + 'c', revisaoConfirmada: true,
    });
    expect(estado.emissoes[0].chave).toMatch(/^[A-Za-z0-9._:-]{16,200}$/);
    expect(nativos).toEqual([]);
  });

  it.each([
    ['coordenador', 'Conferida por Coordenador Revisor Ficticio em 02/01/2026'],
    ['autor', 'Conferida pelo autor em 02/01/2026'],
    ['sem_conferencia', 'Emitida sem conferência'],
  ] as const)('mostra a conferência literal na emissão (%s)', async (conferencia, texto) => {
    estado.papel = 'coordenador';
    semearRascunho(coordenadorId);
    estado.conferido = { conferidoEm: new Date().toISOString(), conferidoPorNome: 'Operador Ficticio', revisaoFonte: estado.revisaoFonte };
    estado.conferenciaEmissao = conferencia;
    await pagina.goto(endereco);
    await menu(pagina, 'DOFs').click();
    await pagina.getByRole('button', { name: /^Conferidas/ }).click();
    await pagina.getByRole('button', { name: /Abrir DOF de Pessoa Ficticia/ }).click();
    await pagina.getByRole('checkbox', { name: 'Revisei a prévia e confirmo a emissão desta DOF' }).check();
    await pagina.getByRole('button', { name: 'Emitir DOF', exact: true }).click();
    await pagina.getByRole('dialog', { name: 'Emitir DOF' }).getByRole('button', { name: 'Emitir DOF', exact: true }).click();
    const tituloEmitida = pagina.getByRole('heading', { name: 'DOF emitida', exact: true });
    await tituloEmitida.waitFor();
    // O botão "Emitir DOF" saiu da tela: o foco vai ao título "DOF emitida", como na DTC (WCAG 2.4.3).
    await expect.poll(() => tituloEmitida.evaluate((titulo) => titulo === document.activeElement)).toBe(true);
    await pagina.getByText(texto, { exact: true }).waitFor();
  });

  // Fatia 4 (T078; FR-018, FR-033; auditoria seção 6): textos do glossário nas listas e telas de DOF.
  it('mostra o selo da situação no feminino, sem coluna que repete a aba, e a legenda das siglas da tabela anual', async () => {
    estado.papel = 'analista';
    semearRascunho(usuarioId);
    await pagina.goto(endereco);
    await menu(pagina, 'DOFs').click();
    await pagina.getByRole('button', { name: /Abrir DOF de Pessoa Ficticia/ }).waitFor();
    const abas = pagina.getByRole('navigation', { name: 'Situações de DOFs' }).getByRole('button');
    expect((await abas.allTextContents()).map((texto) => texto.replace(/\s*\d+$/, ''))).toEqual(['Rascunhos', 'Encaminhadas', 'Devolvidas', 'Conferidas']);
    // A coluna "Situação" repetiria o nome da aba; a situação vem num selo único, no feminino.
    expect(await pagina.locator('thead th').allTextContents()).toEqual(['Servidor', 'Matrícula', 'Autor', 'Atualizado ↓']);
    expect(await pagina.locator('.selo-situacao').innerText()).toBe('Rascunho — prévia sem validade');
    for (const [aba, selo] of [['Encaminhadas', 'Encaminhada — para conferir'], ['Devolvidas', 'Devolvida — para ajustes'],
      ['Conferidas', 'Conferida — aguardando emissão']] as const) {
      await abas.filter({ hasText: new RegExp(`^${aba}`) }).click();
      await expect.poll(() => pagina.locator('.selo-situacao').innerText()).toBe(selo);
    }
    await pagina.getByRole('button', { name: /^Rascunhos/ }).click();
    await pagina.getByRole('button', { name: /Abrir DOF de Pessoa Ficticia/ }).click();
    await pagina.getByRole('heading', { name: 'Resultado salvo' }).waitFor();
    await selecionarAba(pagina, 'Tabela ano a ano');
    const legenda = pagina.getByRole('region', { name: 'Legenda das siglas' }).filter({ visible: true }).first();
    await legenda.waitFor();
    const textoLegenda = await legenda.innerText();
    for (const trecho of ['T/S', 'Licença para tratamento de saúde', 'P/F', 'Licença por doença em pessoa da família',
      'I/P', 'Licença para interesse particular', 'PB', 'Incorporação de tempo público', 'PV', 'Incorporação de tempo privado',
      'Licença-prêmio', 'Incorporação de licença-prêmio']) expect(textoLegenda).toContain(trecho);
  });

  it('mostra "Emissão indisponível: modelo aguardando aprovação" antes da revisão e "PDF falhou; nova tentativa automática" no Histórico', async () => {
    estado.papel = 'coordenador';
    semearRascunho(coordenadorId);
    estado.conferido = { conferidoEm: new Date().toISOString(), conferidoPorNome: 'Operador Ficticio', revisaoFonte: estado.revisaoFonte };
    await pagina.route(`**/api/v1/documentos/${documentoId}/emitir`, (rota) => responder(rota, 409, {
      detail: 'Emissão operacional bloqueada: regra/template provisórios ainda não aprovados. Registre a aprovação com npm run aprovar-modelo.' }));
    await pagina.goto(endereco);
    await menu(pagina, 'DOFs').click();
    await pagina.getByRole('button', { name: /^Conferidas/ }).click();
    await pagina.getByRole('button', { name: /Abrir DOF de Pessoa Ficticia/ }).click();
    const aviso = pagina.locator('.aviso-situacao');
    await aviso.first().waitFor();
    expect(await aviso.first().innerText()).toContain('Conferida — aguardando emissão');
    // Selo estático: sem região viva ao abrir a tela.
    expect(await aviso.first().getAttribute('role')).toBeNull();
    // O aviso sobre a emissão oficial da DOF não fala de DTC.
    const sobre = pagina.locator('.situacao-implantacao');
    expect(await sobre.textContent()).not.toMatch(/DTC/);
    await pagina.getByRole('checkbox', { name: 'Revisei a prévia e confirmo a emissão desta DOF' }).check();
    await pagina.getByRole('button', { name: 'Emitir DOF', exact: true }).click();
    await pagina.getByRole('dialog', { name: 'Emitir DOF' }).getByRole('button', { name: 'Emitir DOF', exact: true }).click();
    const indisponivel = pagina.locator('.aviso-situacao').filter({ hasText: 'Emissão indisponível: modelo aguardando aprovação' });
    await indisponivel.waitFor();
    // O estado aparece antes da revisão (acima da confirmação) e explica o botão bloqueado (FR-032).
    expect(await indisponivel.evaluate((elemento) => {
      const caixa = [...document.querySelectorAll('label')].find((rotulo) => rotulo.textContent?.includes('Revisei a prévia e confirmo'));
      return Boolean(caixa && (elemento.compareDocumentPosition(caixa) & Node.DOCUMENT_POSITION_FOLLOWING));
    })).toBe(true);
    const emitir = pagina.getByRole('button', { name: 'Emitir DOF', exact: true });
    expect(await emitir.isDisabled()).toBe(true);
    expect(await motivoDe(emitir)).toBe('Emissão indisponível: modelo aguardando aprovação.');
    // Um aviso por assunto: com a recusa explicada, o aviso geral sobre a aprovação sai; nada de termo técnico.
    expect(await sobre.count()).toBe(0);
    expect(await pagina.locator('main').innerText()).not.toMatch(/npm run|template/);

    await pagina.route((url) => url.pathname === '/api/v1/emissoes', (rota) => responder(rota, 200, {
      proximoCursor: null, itens: [{ exclusaoEmAndamento: false, emissaoId: emissaoOrigemId, documentoId: documentoOrigemId, tipo: 'DOF',
        numero: 'DOF/2026/7', emitidoEm: '2026-01-02T12:00:00.000Z', emitidoPorNome: 'Coordenador Ficticio', autorNome: 'Autor fictício',
        conferencia: 'coordenador', conferidoPorNome: 'Conferente fictício', conferidoEm: '2026-01-02T11:00:00.000Z',
        status: 'emitido', canceladoEm: null, pdf: { status: 'falhou', tentativas: 1, erro: 'Erro fictício.', disponivel: false },
        nome, matricula, revisao: 3, podeCopiar: false, podeCancelar: false, podeBaixar: true, podeExcluir: false }] }));
    pagina.once('dialog', (dialogo) => void dialogo.accept());
    await pagina.getByRole('button', { name: 'Documentos emitidos', exact: true }).click();
    const linha = pagina.getByRole('row').filter({ hasText: 'DOF/2026/7' });
    await linha.waitFor();
    expect(await linha.innerText()).toContain('PDF falhou; nova tentativa automática');
  });

  it('"Emitir agora" da DOF recusado por modelo sem aprovação mostra o mesmo estado da DTC: aviso antes da revisão e botão bloqueado', async () => {
    estado.papel = 'coordenador';
    semearRascunho(coordenadorId);
    await pagina.route(`**/api/v1/documentos/${documentoId}/emitir`, (rota) => responder(rota, 409, {
      detail: 'Emissão operacional bloqueada: regra/template provisórios ainda não aprovados. Registre a aprovação com npm run aprovar-modelo.' }));
    await pagina.goto(endereco);
    await abrirRascunho(pagina);
    await verificarPendencias();
    await pagina.getByRole('checkbox', { name: /Revisei a prévia/ }).check();
    const emitirAgora = pagina.getByRole('button', { name: 'Emitir agora', exact: true });
    await emitirAgora.click();
    await pagina.getByRole('dialog', { name: 'Emitir agora' }).getByRole('button', { name: 'Emitir agora', exact: true }).click();
    const indisponivel = pagina.locator('.aviso-situacao').filter({ hasText: 'Emissão indisponível: modelo aguardando aprovação' });
    await indisponivel.waitFor();
    expect(await indisponivel.innerText()).toContain('O modelo de DOF ainda não tem aprovação formal');
    // Antes da revisão (acima da confirmação), como na DTC e na DOF conferida (FR-032).
    expect(await indisponivel.evaluate((elemento) => {
      const caixa = [...document.querySelectorAll('label')].find((rotulo) => rotulo.textContent?.includes('Revisei a prévia, os dados'));
      return Boolean(caixa && (elemento.compareDocumentPosition(caixa) & Node.DOCUMENT_POSITION_FOLLOWING));
    })).toBe(true);
    expect(await emitirAgora.isDisabled()).toBe(true);
    expect(await motivoDe(emitirAgora)).toBe('Emissão indisponível: modelo aguardando aprovação.');
    // A recusa não vai para o erro global com a mensagem técnica do serviço.
    expect(await pagina.locator('main').innerText()).not.toMatch(/npm run|template|Emissão operacional bloqueada/);
    // A conferência continua disponível: só a emissão fica bloqueada.
    expect(await pagina.getByRole('button', { name: 'Conferir DOF provisória', exact: true }).isEnabled()).toBe(true);
  });

  // Fatia 4 (T078a; D7, FR-033): o nome por extenso da DOF vem de uma constante única, igual ao do modelo aprovado.
  it('nomeia a DOF por extenso com "Declaração de Ocorrências Funcionais" vindo de uma constante única', async () => {
    const raiz = path.join(process.cwd(), 'apps', 'web', 'src');
    const ler = (arquivo: string) => readFileSync(path.join(raiz, arquivo), 'utf8');
    const listar = (pasta: string): string[] => readdirSync(path.join(raiz, pasta), { withFileTypes: true }).flatMap((item) =>
      item.isDirectory() ? listar(path.join(pasta, item.name)) : /\.tsx?$/.test(item.name) ? [path.join(pasta, item.name)] : []);
    const glossario = ler('compartilhado/glossario.ts');
    expect(glossario).toContain("export const NOME_DOF = 'Declaração de Ocorrências Funcionais';");
    const comLiteral = listar('').filter((arquivo) => ler(arquivo).includes('Declaração de Ocorrências Funcionais'))
      .map((arquivo) => arquivo.replaceAll('\\', '/'));
    expect(comLiteral).toEqual(['compartilhado/glossario.ts']);
    expect(listar('').filter((arquivo) => /Ocupação Funcional|ocorrências funcionais/.test(ler(arquivo)))).toEqual([]);
    for (const arquivo of ['dof/calculo-dof.tsx', 'documentos/lista-documentos.tsx', 'dof/preconferencia-dof.tsx', 'cadastro/documentos-servidor.tsx']) {
      expect(ler(arquivo), arquivo).toContain('NOME_DOF');
    }
    estado.papel = 'analista';
    semearRascunho(usuarioId);
    await pagina.route((url) => url.pathname === `/api/v1/servidores/${pessoaId}/documentos`, (rota) => responder(rota, 200, { itens: [{
      id: documentoId, vinculoId, matricula, numeroVinculo: 1, tipo: 'DOF', situacao: 'emitido', atualizadoEm: '2026-01-02T12:00:00.000Z',
      numero: 'DOF/2026/7', emissaoId: emissaoOrigemId, abrivel: true, falhaPdf: null }], proximoCursor: null }));
    await pagina.goto(endereco);
    await menu(pagina, 'DOFs').click();
    await pagina.getByRole('heading', { name: 'DOFs', exact: true }).waitFor();
    expect(await pagina.locator('.subtitulo-lista').innerText()).toBe('Declaração de Ocorrências Funcionais');
    await pagina.getByRole('button', { name: /Abrir DOF de Pessoa Ficticia/ }).click();
    await pagina.getByRole('heading', { name: 'Resultado salvo' }).waitFor();
    expect(await pagina.locator('.editor-dof .identificador-documento').first().textContent()).toBe('DOF · Declaração de Ocorrências Funcionais');
    await pagina.getByRole('button', { name: 'Início', exact: true }).click();
    await pagina.getByLabel('Termo de busca').fill('Pessoa');
    await pagina.locator('.cabecalho').getByRole('button', { name: 'Buscar', exact: true }).click();
    await pagina.getByRole('button', { name: /^Abrir ficha de / }).click();
    await pagina.getByRole('tab', { name: 'Documentos', exact: true }).click();
    const linha = pagina.getByRole('row').filter({ hasText: 'DOF/2026/7' });
    await linha.waitFor();
    expect(await linha.innerText()).toContain('DOF — Declaração de Ocorrências Funcionais');
    expect(await linha.innerText()).toContain('Emitida');
  });

  // Fatia 5 (T097; US3 cena 4; FR-017; contracts/listas-documentos.md §1-§2).
  it('mostra "Devolvida por · em" e "Encaminhada a · desde", o selo dos inelegíveis sem sumir da seleção e o filtro nas filas', async () => {
    estado.papel = 'analista';
    estado.extras = 2;
    semearRascunho(usuarioId);
    estado.devolucao = { coordenadorNome: 'Coordenador Revisor Ficticio', devolvidoEm: '2026-01-05T15:00:00.000Z',
      motivo: 'Motivo fictício que a lista não mostra.' };
    await pagina.goto(`${endereco}#/dofs/devolvidas`);
    await pagina.getByRole('button', { name: /Abrir DOF de Pessoa Ficticia/ }).waitFor();
    expect(await pagina.locator('thead th').allTextContents()).toEqual(['Servidor', 'Matrícula', 'Autor', 'Devolvida por · em', 'Atualizado ↓']);
    const linha = pagina.locator('tbody tr').filter({ hasText: 'Pessoa Ficticia' });
    expect(await linha.innerText()).toContain('Coordenador Revisor Ficticio · 05/01/2026');
    expect(await pagina.locator('main').innerText()).not.toContain('Motivo fictício que a lista não mostra.');

    // Encaminhadas: a quem e desde quando.
    estado.devolucao = null;
    if (!estado.rascunho) throw new Error('Rascunho sintético ausente.');
    estado.rascunho = { ...estado.rascunho, encaminhamento: { destinatarioId: coordenadorId, destinatarioNome: 'Coordenador Ficticio',
      destinatarioDisponivel: true, encaminhadoEm: '2026-01-04T13:00:00.000Z' } };
    await pagina.getByRole('button', { name: /^Encaminhadas/ }).click();
    await expect.poll(() => pagina.locator('thead th').allTextContents())
      .toEqual(['Servidor', 'Matrícula', 'Autor', 'Encaminhada a · desde', 'Atualizado ↓']);
    expect(await linha.innerText()).toContain('Coordenador Ficticio · 04/01/2026');

    // Filtro nas filas: só os itens carregados; a contagem da aba não muda.
    await pagina.getByRole('button', { name: /^Rascunhos/ }).click();
    await expect.poll(() => pagina.locator('tbody tr').count()).toBe(2);
    expect(await pagina.locator('thead th').allTextContents()).toEqual(['Servidor', 'Matrícula', 'Autor', 'Atualizado ↓']);
    await pagina.getByLabel('Filtrar lista carregada').fill('fictícia 02');
    await expect.poll(() => pagina.locator('tbody tr').count()).toBe(1);
    expect(await pagina.locator('tbody tr').first().innerText()).toContain('Pessoa fictícia 02');
    expect(await pagina.getByRole('button', { name: /^Rascunhos 2/ }).count()).toBe(1);
    await pagina.getByRole('button', { name: 'Limpar filtro', exact: true }).click();
    await expect.poll(() => pagina.locator('tbody tr').count()).toBe(2);

    // Conferidas: a fonte mudou depois da conferência. O selo aparece na linha e o item continua na seleção do
    // lote, bloqueado, com o motivo ao lado (FR-017, FR-032).
    estado.rascunho = { ...estado.rascunho, encaminhamento: null };
    estado.conferido = { conferidoEm: '2026-01-06T12:00:00.000Z', conferidoPorNome: 'Operador Ficticio', revisaoFonte: estado.revisaoFonte };
    estado.revisaoFonte += 1;
    await pagina.getByRole('button', { name: /^Conferidas/ }).click();
    await linha.waitFor();
    await expect.poll(() => linha.innerText()).toContain('Dados mudaram: devolver');
    await pagina.locator('.emissao-lote > summary').click();
    const marcador = pagina.locator('.emissao-lote').getByRole('checkbox', { name: /Pessoa Ficticia/ });
    await marcador.waitFor();
    expect(await marcador.isDisabled()).toBe(true);
    expect(await motivoDe(marcador)).toBe('Dados mudaram: devolver');

    // Modelo sem aprovação: o selo aparece antes de abrir o documento, e a DOF conferida já abre com a emissão bloqueada.
    estado.revisaoFonte -= 1;
    estado.modeloSemAprovacao = true;
    await pagina.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect.poll(() => linha.innerText()).toContain('Emissão indisponível: modelo aguardando aprovação');
    expect(await marcador.isDisabled()).toBe(true);
    expect(await motivoDe(marcador)).toBe('Emissão indisponível: modelo aguardando aprovação');
    await pagina.getByRole('button', { name: /Abrir DOF de Pessoa Ficticia/ }).click();
    await pagina.locator('.aviso-situacao').filter({ hasText: 'Emissão indisponível: modelo aguardando aprovação' }).waitFor();
    expect(await pagina.getByRole('button', { name: 'Emitir DOF', exact: true }).isDisabled()).toBe(true);
    expect(estado.emissoes).toEqual([]);
  });
});
