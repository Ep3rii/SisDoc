// Fatia 12 (T172; US4 cenas 2 e 3; FR-020, FR-022): a DTC em tela única por etapas (Dados, Períodos, Cargos no
// Comissionado ou Documentação no INSS, e Revisar), aberta pela ficha com o tipo escolhido, sem filtro escondido; a grade
// de períodos com cabeçalho agrupado (Deduções, Incorporações), legenda e coluna Ano fixa; o aviso do tipo uma vez;
// "Conferi a prévia com os documentos" e "Emitir agora" ou "Enviar para conferência" com uma gravação (sem motivo só no
// primeiro salvamento) e uma confirmação; e a edição concorrente (409) avisada, sem sobrescrever. Toda a massa é fictícia.
import path from 'node:path';
import os from 'node:os';
import {
  documentoDtcSchema,
  perfilPermiteAcao,
  ROTULOS_DTC,
  OBSERVACAO_PADRAO_INSS,
  type ConteudoDtc,
  type DocumentoDtc,
  type TipoDtc,
} from '@sisdoc/contratos';
import { chromium, type Browser, type BrowserContext, type Locator, type Page } from 'playwright';
import { preview, type PreviewServer } from 'vite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { calcularDtc } from '../apps/api/dist/calculos/calculo-dtc.js';
import { anosDoPeriodo } from '../apps/web/src/dtc/anos-dtc.js';
import { cpfSintetico } from './apoio/dados-sinteticos.js';
import { consultaReferenciaValida } from './apoio/consulta-referencia.js';
import { CSP_APLICACAO } from '../apps/api/dist/aplicacao.js';
import { simular } from './visual/fixtures';
import type { ConfiguracaoVisual } from './visual/tipos';
import { respostaDoInicio, rotaDoInicio } from './apoio/inicio-simulado';

const pessoaId = '11111111-1111-4111-8111-111111111111';
const vinculoId = '22222222-2222-4222-8222-222222222222';
const documentoId = '33333333-3333-4333-8333-333333333333';
const usuarioId = '44444444-4444-4444-8444-444444444444';
const coordenadorId = '55555555-5555-4555-8555-555555555555';
const novoId = '66666666-6666-4666-8666-666666666666';
const nome = 'Pessoa DTC fictícia';
const matricula = 'DTC-FICTICIA';
const csrf = 'a'.repeat(43);
/** A busca devolve só o CPF mascarado (D8). */
const cpfMascarado = `***.${cpfSintetico(920000011).slice(3, 6)}.${cpfSintetico(920000011).slice(6, 9)}-**`;
const TIPOS = ['DTC_IPAM', 'DTC_COMISSIONADO', 'DTC_INSS'] as const;
/** Aviso de limite de cada tipo (FR-022), uma vez por tela. */
const AVISO_TIPO: Record<TipoDtc, string | null> = {
  DTC_IPAM: null,
  DTC_COMISSIONADO: 'Totais inferidos',
  DTC_INSS: 'Modelo INSS provisório',
};
/** Etapa própria do tipo (FR-020): Cargos no Comissionado, Documentação no INSS; o IPAM não tem. */
const ETAPA_TIPO: Record<TipoDtc, { codigo: 'cargos' | 'documentacao'; rotulo: string } | null> = {
  DTC_IPAM: null,
  DTC_COMISSIONADO: { codigo: 'cargos', rotulo: 'Cargos' },
  DTC_INSS: { codigo: 'documentacao', rotulo: 'Documentação' },
};
const situacaoSincronizacao = {
  configurada: false,
  intervaloMinutos: null,
  horarios: null,
  emAndamento: false,
  ultimoSucessoEm: null,
  ultimaTentativaEm: null,
  proximoPrevistoEm: null,
  ultimoResultado: null,
  ultimaCargaId: null,
  falhasConsecutivas: 0,
  suspensoAte: null,
  avisoAtraso: false,
};

function conteudoSintetico(tipo: TipoDtc): ConteudoDtc {
  return {
    periodos: [
      {
        inicio: '2020-01-01',
        fim: '2021-12-31',
        anos: [2020, 2021].map((ano) => ({
          ano,
          abrangencia: 'ano_civil',
          faltas: 1,
          ts: 2,
          pf: 3,
          ip: 4,
          outros: 5,
          pb: 10,
          pv: 20,
          licencaPremio: 30,
        })),
        cargo: tipo === 'DTC_INSS' ? 'Cargo fictício' : null,
        categoria: tipo === 'DTC_INSS' ? 'efetivo' : null,
      },
    ],
    cargos:
      tipo === 'DTC_COMISSIONADO'
        ? [
            {
              cargo: 'Cargo fictício',
              decretoNomeacao: 'Decreto fictício',
              publicacaoNomeacao: 'DOM fictício',
              dataEntradaExercicio: '2020-01-01',
              decretoExoneracao: null,
              publicacaoExoneracao: null,
              dataEncerramento: null,
            },
          ]
        : [],
    inss:
      tipo === 'DTC_INSS'
        ? {
            licencas: { possui: false, descricao: null },
            documentacao: { nomeacao: true, ctps: false, folha: true, frequencia: true, outros: null },
            observacao: OBSERVACAO_PADRAO_INSS,
          }
        : null,
    processo: '1234/2026',
    confirmarInicioAjustado: false,
  };
}

type EncaminhamentoSintetico = {
  destinatarioId: string;
  destinatarioNome: string;
  destinatarioDisponivel: boolean;
  encaminhadoEm: string;
} | null;

function documentoSintetico(
  tipo: TipoDtc,
  conteudo: ConteudoDtc,
  revisao = 1,
  encaminhamento: EncaminhamentoSintetico = null,
  id = documentoId,
) {
  const calculo = calcularDtc(tipo, conteudo, '2020-01-01', '2026-10-31');
  if ('erro' in calculo) throw new Error(calculo.erro);
  return documentoDtcSchema.parse({
    id,
    tipo,
    pessoaId,
    vinculoId,
    nome: conteudo.ajustesCadastro?.nome ?? nome,
    matricula,
    numeroVinculo: 1,
    admissao: '2020-01-01',
    status: 'rascunho',
    revisao,
    criadoEm: '2026-10-31T12:00:00.000Z',
    atualizadoEm: '2026-10-31T12:00:00.000Z',
    autorNome: 'Autor fictício',
    conferidoPorNome: null,
    conferidoEm: null,
    conteudo,
    resultado: calculo.resultado,
    mascarasProcesso: ['####/####'],
    pendencias: [],
    encaminhamento,
  });
}

type PapelTeste = 'analista' | 'coordenador' | 'admin';

/** Ações por item com a matriz real e a regra de linha da API (contracts/listas-documentos.md §1-§2). */
function acoesDtc(
  status: 'rascunho' | 'conferido',
  papel: PapelTeste,
  autor: boolean,
  encaminhada = false,
  destinatario = false,
) {
  const pode = (acao: Parameters<typeof perfilPermiteAcao>[1]) => perfilPermiteAcao(papel, acao);
  if (status === 'conferido') {
    const livre = !encaminhada || destinatario;
    return {
      editar: false,
      conferir: false,
      devolver: pode('receber_encaminhamento') && livre,
      emitir: pode('emitir') && livre,
      retirarEncaminhamento: false,
    };
  }
  if (encaminhada) {
    // Encaminhada (fatia 3): o destinatário confere, devolve ou emite; o autor só retira.
    return {
      editar: false,
      conferir: pode('conferir') && destinatario,
      devolver: pode('receber_encaminhamento') && destinatario && !autor,
      emitir: pode('emitir') && destinatario && !autor,
      retirarEncaminhamento: pode('editar_rascunho') && autor,
    };
  }
  return {
    editar: pode('editar_rascunho'),
    conferir: pode('conferir') && (autor || papel === 'coordenador'),
    devolver: false,
    emitir: pode('emitir') && autor,
    retirarEncaminhamento: false,
  };
}

type DevolucaoLista = { devolvidoPorNome: string; devolvidoEm: string };
type EmissaoLista = {
  elegivel: boolean;
  motivo: 'dados_mudaram' | 'modelo_sem_aprovacao' | 'encaminhamento_aberto' | 'pendencias' | null;
};

/**
 * Lista com os campos da fatia 5 (contracts/listas-documentos.md §1): quem devolveu e quando (sem o motivo),
 * a quem foi encaminhada, a conferência literal e a elegibilidade da emissão.
 */
function listaSintetica(
  documentos: DocumentoDtc[],
  url: URL,
  papel: PapelTeste = 'analista',
  autor = true,
  extras: { devolucoes?: Map<string, DevolucaoLista>; emissoes?: Map<string, EmissaoLista> } = {},
) {
  const todos = documentos.filter(
    (item) => !url.searchParams.get('tipo') || item.tipo === url.searchParams.get('tipo'),
  );
  const aba = url.searchParams.get('aba') ?? 'rascunhos';
  const situacao = (item: DocumentoDtc) =>
    item.status === 'conferido'
      ? 'conferidas'
      : item.encaminhamento
        ? 'encaminhadas'
        : extras.devolucoes?.has(item.id)
          ? 'devolvidas'
          : 'rascunhos';
  const itens = todos.filter((item) => situacao(item) === aba);
  return {
    itens: itens.map((item) => ({
      id: item.id,
      pessoaId: item.pessoaId,
      vinculoId: item.vinculoId,
      tipo: item.tipo,
      nome: item.nome,
      matricula: item.matricula,
      numeroVinculo: 1,
      autorNome: item.autorNome,
      situacao: situacao(item),
      revisao: item.revisao,
      atualizadoEm: item.atualizadoEm,
      somenteLeitura: papel === 'admin' || (situacao(item) === 'encaminhadas' && !autor),
      acoes: acoesDtc(
        item.status === 'conferido' ? 'conferido' : 'rascunho',
        papel,
        autor,
        Boolean(item.encaminhamento),
        item.encaminhamento?.destinatarioId === usuarioId,
      ),
      encaminhamento: item.encaminhamento
        ? { destinatarioNome: item.encaminhamento.destinatarioNome, encaminhadoEm: item.encaminhamento.encaminhadoEm }
        : null,
      devolucao: situacao(item) === 'devolvidas' ? (extras.devolucoes?.get(item.id) ?? null) : null,
      conferencia:
        item.status === 'conferido' && item.conferidoPorNome && item.conferidoEm
          ? { conferidoPorNome: item.conferidoPorNome, conferidoEm: item.conferidoEm, peloAutor: false }
          : null,
      emissao: item.status === 'conferido' ? (extras.emissoes?.get(item.id) ?? { elegivel: true, motivo: null }) : null,
    })),
    total: itens.length,
    totalPaginas: itens.length ? 1 : 0,
    pagina: 1,
    contagens: {
      rascunhos: todos.filter((item) => situacao(item) === 'rascunhos').length,
      encaminhadas: todos.filter((item) => situacao(item) === 'encaminhadas').length,
      devolvidas: todos.filter((item) => situacao(item) === 'devolvidas').length,
      conferidas: todos.filter((item) => situacao(item) === 'conferidas').length,
    },
  };
}

/** Fonte da prévia da DTC (prova da fonte fictícia), como `GET /dtc/:id/previa`. */
function fontePrevia(documento: DocumentoDtc) {
  return {
    documentoId: documento.id,
    revisao: documento.revisao,
    provaFonte: 'b'.repeat(64),
    consultadoEm: '2026-10-31T12:00:00.000Z',
    nome: documento.nome,
    matricula,
    cpf: cpfSintetico(920000011),
    nascimento: null,
    nomeMae: null,
    nomePai: null,
    rg: null,
    rgOrgao: null,
    rgExpedicao: null,
    pisPasep: null,
    tituloEleitor: null,
    endereco: null,
    regimeJuridico: null,
    cargo: null,
    referencia: null,
    orgao: null,
    admissao: '2020-01-01',
    periodosIpam: [],
    numeroVinculo: 1,
    situacao: 'ATIVO',
  };
}

/** Dados de referência do vínculo (a etapa Dados e a prévia local leem o cadastro original, sem os ajustes). */
const referencias = {
  pessoaId,
  vinculoId,
  revisaoPessoa: '1',
  revisaoVinculo: '1',
  cadastro: {
    nome,
    cpf: cpfSintetico(920000011),
    nascimento: null,
    nomeMae: null,
    nomePai: null,
    pisPasep: null,
    rgNumero: null,
    rgOrgao: null,
    rgExpedicao: null,
    tituloEleitor: null,
    endereco: null,
    matricula: '15-1',
    numeroVinculo: 1,
    situacao: 'ATIVO',
    regimeJuridico: null,
    cargo: null,
    classe: null,
    nivel: null,
    referencia: null,
    setor: null,
    orgaoCodigo: null,
    orgao: null,
    admissao: '2020-01-01',
    desligamento: null,
  },
  pessoa: { Nome: nome },
  registros: [],
  proximoCursor: null,
};

const vinculoFicha = {
  id: vinculoId,
  numeroVinculo: 1,
  situacao: 'ATIVO',
  categoria: null,
  regimeJuridico: 'Estatutário',
  tipoVinculo: null,
  cargo: 'Cargo fictício',
  classe: 'A',
  nivel: '1',
  referencia: 'PNS-A',
  setor: 'Setor fictício',
  orgao: 'Órgão fictício',
  unidadeExercicio: null,
  turno: null,
  jornadaSemanal: null,
  admissao: '2020-01-01',
  desligamento: null,
};

/** Estado da API fictícia, compartilhado entre as abas do mesmo teste (edição concorrente). */
type EstadoApi = {
  papel: PapelTeste;
  autor: boolean;
  documentos: DocumentoDtc[];
  devolucoes: Map<string, DevolucaoLista>;
  motivoDevolucao: string;
  leiturasMotivo: string[];
  /** Pedidos que não são GET, na ordem: método, caminho e corpo. */
  gravacoes: Array<{ metodo: string; caminho: string; corpo: Record<string, unknown>; chave?: string }>;
  leiturasFicha: number;
  erros: string[];
};

function novoEstado(documentos: DocumentoDtc[] = [], papel: PapelTeste = 'analista'): EstadoApi {
  return {
    papel,
    autor: true,
    documentos,
    devolucoes: new Map(),
    motivoDevolucao: 'Corrigir o período de 2021 <b>sem HTML</b>.',
    leiturasMotivo: [],
    gravacoes: [],
    leiturasFicha: 0,
    erros: [],
  };
}

/** API fictícia da DTC: listas, ficha, referências, criação, gravação única (com 409 de revisão), prévia e transições. */
async function simularApiDtc(pagina: Page, estado: EstadoApi) {
  pagina.on('pageerror', (erro) => estado.erros.push(erro.message));
  await pagina.route('**/api/v1/**', async (rota) => {
    const requisicao = rota.request();
    const url = new URL(requisicao.url());
    const caminho = url.pathname.replace('/api/v1/', '');
    const metodo = requisicao.method();
    const corpo = metodo === 'GET' ? {} : ((requisicao.postDataJSON() ?? {}) as Record<string, unknown>);
    if (metodo !== 'GET')
      estado.gravacoes.push({ metodo, caminho, corpo, chave: requisicao.headers()['idempotency-key'] });
    const acharDoc = (id: string) => estado.documentos.find((item) => item.id === id);
    const trocar = (atualizado: DocumentoDtc) => {
      estado.documentos = estado.documentos.map((item) => (item.id === atualizado.id ? atualizado : item));
    };
    const ok = (resposta: unknown, status = 200) =>
      rota.fulfill({ status, contentType: 'application/json', body: JSON.stringify(resposta) });
    const conflito = (detail: string) =>
      rota.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ detail }) });
    if (caminho === 'auth/me') {
      return ok({
        usuario: {
          id: usuarioId,
          matricula: 'OPERADOR-FICTICIO',
          nome: 'Operador fictício',
          papel: estado.papel,
          trocaSenhaObrigatoria: false,
        },
        csrf,
      });
    }
    if (caminho === 'notificacoes/declaracoes') return ok({ encaminhados: 0, retornos: 0 });
    if (rotaDoInicio(url.pathname)) return ok(respostaDoInicio(url.pathname));
    if (caminho === 'sincronizacao/situacao') return ok(situacaoSincronizacao);
    if (caminho === 'servidores') {
      return ok({
        itens: [
          {
            pessoaId,
            vinculoId,
            nome,
            matricula: '15-1',
            cpfMascarado,
            orgao: 'Órgão fictício',
            numeroVinculo: 1,
            situacao: 'ATIVO',
            cargo: 'Cargo fictício',
          },
        ],
        proximoCursor: null,
      });
    }
    if (caminho === `servidores/${pessoaId}/ficha`) {
      estado.leiturasFicha += 1;
      return ok({
        pessoa: { id: pessoaId, nome, cpf: cpfSintetico(920000011) },
        matriculas: [{ matricula: '15-1', matricula2: null, vinculos: [vinculoFicha] }],
        dependentes: [],
        totalVinculos: 1,
        totalHistoricoFuncional: 0,
      });
    }
    if (caminho === `servidores/${pessoaId}/documentos`) return ok({ itens: [], proximoCursor: null });
    if (caminho === `servidores/${pessoaId}/referencias`) {
      if (!consultaReferenciaValida(url.toString()))
        estado.erros.push(`consulta de referências inválida: ${url.search}`);
      return ok(referencias);
    }
    if (caminho === 'documentos/lista') {
      return ok(listaSintetica(estado.documentos, url, estado.papel, estado.autor, { devolucoes: estado.devolucoes }));
    }
    if (caminho === 'documentos/coordenadores') {
      return ok({
        itens: [{ id: coordenadorId, nome: 'Coordenadora Fictícia', matricula: 'COORD-FICTICIA' }],
        proximoCursor: null,
      });
    }
    if (caminho === 'dtc' && metodo === 'POST') {
      const { tipo, pessoaId: _p, vinculoId: _v, confirmacaoDados: _c, ...conteudo } = corpo;
      const criado = documentoSintetico(tipo as TipoDtc, conteudo as ConteudoDtc, 1, null, novoId);
      estado.documentos = [...estado.documentos, criado];
      return ok(criado, 201);
    }
    const [, id, acao] = /^dtc\/([0-9a-f-]{36})(?:\/([a-z-]+))?$/.exec(caminho) ?? [];
    const doc = id ? acharDoc(id) : undefined;
    if (id && !doc)
      return rota.fulfill({
        status: 404,
        contentType: 'application/json',
        body: '{"detail":"Documento não encontrado"}',
      });
    if (doc && !acao && metodo === 'PATCH') {
      // Gravação única (PATCH /dtc/:id): a revisão divergente é recusada; nada é sobrescrito.
      if (corpo.revisao !== doc.revisao)
        return conflito('O rascunho foi alterado ou atingiu o limite de revisões; reabra-o antes de continuar.');
      const { revisao, motivo: _motivo, ...conteudo } = corpo;
      const atualizado = documentoSintetico(doc.tipo, conteudo as ConteudoDtc, Number(revisao) + 1, null, doc.id);
      trocar(atualizado);
      estado.devolucoes.delete(doc.id);
      return ok(atualizado);
    }
    if (doc && acao === 'previa')
      return ok({ documento: doc, fonte: fontePrevia(doc), fonteSelecionadaAlterada: null });
    if (doc && acao === 'ultima-devolucao') {
      estado.leiturasMotivo.push(estado.papel);
      return ok({
        documentoId: doc.id,
        revisao: doc.revisao,
        devolucao: {
          devolvidoPorNome: 'Coordenador fictício',
          devolvidoEm: '2026-10-30T15:00:00.000Z',
          origem: 'conferida',
          motivo: estado.motivoDevolucao,
        },
      });
    }
    if (doc && acao === 'encaminhar') {
      if (corpo.revisao !== doc.revisao)
        return conflito('O rascunho foi alterado ou atingiu o limite de revisões; reabra-o antes de continuar.');
      const atualizado = documentoSintetico(
        doc.tipo,
        doc.conteudo,
        doc.revisao + 1,
        {
          destinatarioId: coordenadorId,
          destinatarioNome: 'Coordenadora Fictícia',
          destinatarioDisponivel: true,
          encaminhadoEm: '2026-10-31T13:00:00.000Z',
        },
        doc.id,
      );
      trocar(atualizado);
      return ok(atualizado);
    }
    if (doc && acao === 'recolher') {
      const atualizado = documentoSintetico(doc.tipo, doc.conteudo, doc.revisao + 1, null, doc.id);
      trocar(atualizado);
      return ok(atualizado);
    }
    if (doc && acao === 'conferir') {
      if (corpo.revisao !== doc.revisao)
        return conflito('A revisão do rascunho mudou ou atingiu o limite. Reabra a prévia antes de conferir.');
      trocar({
        ...doc,
        status: 'conferido',
        revisao: doc.revisao + 1,
        conferidoPorNome: 'Operador fictício',
        conferidoEm: '2026-10-31T14:00:00.000Z',
      });
      return ok({ documentoId: doc.id, revisao: doc.revisao + 1, status: 'conferido' });
    }
    if (doc && acao === 'emitir') {
      return ok({
        emissaoId: '99999999-9999-4999-8999-999999999999',
        documentoId: doc.id,
        tipo: doc.tipo,
        numero: 'N° 1/2026',
        emitidoEm: '2026-10-31T12:00:00.000Z',
        emitidoPorNome: 'Operador fictício',
        status: 'emitido',
        canceladoEm: null,
        pdf: { status: 'concluido', tentativas: 1, erro: null, disponivel: true },
        autorNome: 'Operador fictício',
        conferencia: 'sem_conferencia',
        conferidoPorNome: null,
        conferidoEm: null,
      });
    }
    estado.erros.push(`${metodo} ${url.pathname}`);
    return rota.fulfill({ status: 404, contentType: 'application/json', body: '{"detail":"Rota inesperada"}' });
  });
}

const gravacoesDe = (estado: EstadoApi) => estado.gravacoes.map((item) => `${item.metodo} ${item.caminho}`);

describe('DTC em tela única por etapas (fatia 12)', () => {
  let navegador: Browser;
  let servidor: PreviewServer;
  let endereco: string;

  beforeAll(async () => {
    servidor = await preview({
      configFile: false,
      root: path.join(process.cwd(), 'apps', 'web'),
      logLevel: 'silent',
      preview: { host: '127.0.0.1', port: 0, strictPort: true, headers: { 'Content-Security-Policy': CSP_APLICACAO } },
    });
    const porta = servidor.httpServer.address();
    if (!porta || typeof porta === 'string') throw new Error('Prévia isolada não iniciou.');
    endereco = `http://127.0.0.1:${porta.port}/`;
    navegador = await chromium.launch({ headless: true });
  });

  afterAll(async () => {
    if (navegador) await navegador.close();
    if (servidor)
      await new Promise<void>((resolve, reject) =>
        servidor.httpServer.close((erro) => (erro ? reject(erro) : resolve())),
      );
  });

  const etapas = (pagina: Page) => pagina.getByRole('tablist', { name: 'Etapas da DTC', exact: true });
  const etapa = (pagina: Page, rotulo: RegExp | string) => etapas(pagina).getByRole('tab', { name: rotulo });
  const hash = (pagina: Page) => new URL(pagina.url()).hash;

  it('regenera anos sem zerar lançamentos e conserva anos parciais', () => {
    const anteriores = conteudoSintetico('DTC_IPAM').periodos[0].anos;
    expect(anosDoPeriodo('2020-02-01', '2022-12-31', anteriores)).toEqual([
      { ...anteriores[0], abrangencia: 'intervalo_declarado' },
      anteriores[1],
      {
        ano: 2022,
        abrangencia: 'ano_civil',
        faltas: 0,
        ts: 0,
        pf: 0,
        ip: 0,
        outros: 0,
        pb: 0,
        pv: 0,
        licencaPremio: 0,
      },
    ]);
  });

  it('a nova DTC começa pela ficha: sem "Selecionar servidor", a lista leva à busca e avisa quando o servidor não tem vínculo', async () => {
    const pagina = await navegador.newPage();
    const estado = novoEstado();
    await simularApiDtc(pagina, estado);
    let semVinculo = false;
    await pagina.route(`**/api/v1/servidores/${pessoaId}/ficha`, (rota) =>
      rota.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          pessoa: { id: pessoaId, nome, cpf: cpfSintetico(920000011) },
          matriculas: [{ matricula: '15-1', matricula2: null, vinculos: semVinculo ? [] : [vinculoFicha] }],
          dependentes: [],
          totalVinculos: semVinculo ? 0 : 1,
          totalHistoricoFuncional: 0,
        }),
      }),
    );
    try {
      await pagina.goto(`${endereco}#/dtcs/rascunhos`);
      const situacoes = pagina.getByRole('navigation', { name: 'Situações de DTCs' });
      await situacoes.getByRole('button', { name: /^Rascunhos/ }).waitFor();
      // Fatia 3: a DTC tem encaminhamento ao coordenador, e a aba Encaminhadas existe.
      expect(await situacoes.getByRole('button', { name: /^Encaminhadas/ }).count()).toBe(1);
      // Fatia 12 (T175): o tipo é escolhido na ficha ("Nova DTC ▾"). Na lista, "Nova DTC" leva direto à busca de servidor,
      // como "Nova DOF", sem pedir um tipo que se perderia no caminho até a ficha.
      await pagina.getByLabel('Tipo de DTC').selectOption('DTC_INSS');
      await pagina.getByRole('button', { name: 'Nova DTC', exact: true }).click();
      const central = pagina.getByRole('textbox', { name: 'Buscar servidor no Início', exact: true });
      await central.waitFor();
      expect(await pagina.getByRole('group', { name: 'Tipo da nova DTC' }).count()).toBe(0);
      expect(hash(pagina)).toBe('#/inicio');
      expect(await central.evaluate((campo) => campo === document.activeElement)).toBe(true);
      // Endereço da DTC nova sem vínculo (colado ou antigo): a tela pede a ficha, sem "Selecionar servidor".
      await pagina.goto(`${endereco}#/dtcs/nova?tipo=DTC_COMISSIONADO`);
      await pagina.getByText('Abra a ficha do servidor para preparar a DTC Comissionado.', { exact: false }).waitFor();
      expect(await pagina.getByRole('heading', { name: 'Selecionar servidor', exact: true }).count()).toBe(0);
      expect(await pagina.locator('main').getByRole('textbox').count()).toBe(0);
      await pagina.getByRole('button', { name: 'Buscar servidor', exact: true }).click();
      await central.waitFor();
      expect(await central.evaluate((campo) => campo === document.activeElement)).toBe(true);
      await central.fill('15-1');
      await central.press('Enter');
      await pagina.getByRole('heading', { name: 'Ficha do servidor', exact: true }).waitFor();
      await pagina.locator('.faixa-ficha').getByRole('button', { name: 'Nova DTC', exact: true }).click();
      await pagina.getByRole('button', { name: 'Nova DTC Comissionado', exact: true }).click();
      await pagina.getByRole('heading', { name: `DTC Comissionado — ${nome}`, exact: true }).waitFor();
      // Servidor sem vínculo: mensagem própria na ficha, sem botões de novo documento.
      semVinculo = true;
      await pagina.getByRole('button', { name: 'Início', exact: true }).click();
      await central.fill('15-1');
      await central.press('Enter');
      await pagina.getByRole('heading', { name: 'Ficha do servidor', exact: true }).waitFor();
      await pagina.getByText('Este servidor não tem vínculo cadastrado', { exact: false }).first().waitFor();
      expect(await pagina.getByText('Este servidor não tem vínculo cadastrado', { exact: false }).count()).toBe(1);
      expect(await pagina.getByRole('button', { name: /^(Nova DTC|DTC Comissionado|DTC INSS)/ }).count()).toBe(0);
      expect(estado.gravacoes).toEqual([]);
      expect(estado.erros).toEqual([]);
    } finally {
      await pagina.close({ runBeforeUnload: false });
    }
  });

  // Restaurado da fatia 7 (a reescrita da fatia 12 o tinha tirado): a busca com próxima página não abre a ficha direto,
  // "Trocar servidor" devolve o foco à busca, a ficha não lê históricos nem documentos antes de a aba abrir e a faixa
  // pré-seleciona o vínculo da busca entre dois vínculos.
  it('abre a ficha em três interações, pré-seleciona o vínculo e só lê os documentos quando a aba abre', async () => {
    const pagina = await navegador.newPage();
    const erros: string[] = [];
    const leituras: string[] = [];
    let papel: 'analista' | 'admin' = 'analista';
    let paginaExtra = false;
    pagina.on('pageerror', (erro) => erros.push(erro.message));
    const segundo = {
      ...vinculoFicha,
      id: '77777777-7777-4777-8777-777777777777',
      numeroVinculo: 2,
      admissao: '2021-01-01',
    };
    await pagina.route('**/api/v1/**', async (rota) => {
      const url = new URL(rota.request().url());
      leituras.push(url.pathname);
      let resposta: unknown;
      if (url.pathname === '/api/v1/auth/me') {
        resposta = {
          usuario: {
            id: usuarioId,
            matricula: 'ANALISTA-FICTICIO',
            nome: 'Analista fictício',
            papel,
            trocaSenhaObrigatoria: false,
          },
          csrf,
        };
      } else if (url.pathname === '/api/v1/notificacoes/declaracoes') {
        resposta = { encaminhados: 0, retornos: 0 };
      } else if (rotaDoInicio(url.pathname)) {
        resposta = respostaDoInicio(url.pathname);
      } else if (url.pathname === '/api/v1/sincronizacao/situacao') {
        resposta = situacaoSincronizacao;
      } else if (url.pathname === '/api/v1/servidores') {
        // Uma pessoa na primeira página, mas com próxima página: a busca mostra os resultados em vez de abrir a ficha.
        resposta = {
          itens: [
            {
              pessoaId,
              vinculoId,
              nome,
              matricula: '15-1',
              cpfMascarado,
              orgao: 'Órgão fictício',
              numeroVinculo: 1,
              situacao: 'ATIVO',
              cargo: 'Cargo fictício',
            },
          ],
          proximoCursor: paginaExtra && !url.searchParams.has('cursor') ? segundo.id : null,
        };
      } else if (url.pathname === `/api/v1/servidores/${pessoaId}/ficha`) {
        resposta = {
          pessoa: { id: pessoaId, nome, cpf: cpfSintetico(920000011) },
          matriculas: [{ matricula: '15', matricula2: null, vinculos: [vinculoFicha, segundo] }],
          dependentes: [],
          totalVinculos: 2,
          totalHistoricoFuncional: 73,
        };
      } else if (url.pathname === `/api/v1/servidores/${pessoaId}`) {
        resposta = {
          pessoa: { id: pessoaId, nome, cpf: cpfSintetico(920000011) },
          matriculas: [{ matricula: '15', matricula2: null, vinculos: [vinculoFicha, segundo] }],
        };
      } else if (url.pathname === `/api/v1/servidores/${pessoaId}/documentos`) {
        resposta = {
          itens: ['rascunho', 'emitido'].map((situacao, i) => ({
            id: i ? segundo.id : documentoId,
            vinculoId,
            matricula: '15-1',
            numeroVinculo: 1,
            tipo: 'DOF',
            situacao,
            atualizadoEm: '2026-10-31T12:00:00.000Z',
            numero: i ? 'DOF/2026/1' : null,
            emissaoId: i ? segundo.id : null,
            abrivel: true,
            falhaPdf: null,
          })),
          proximoCursor: null,
        };
      } else if (url.pathname === `/api/v1/servidores/${pessoaId}/referencias`) {
        if (!consultaReferenciaValida(url.toString())) erros.push(`consulta de referências inválida: ${url.search}`);
        resposta = referencias;
      } else {
        erros.push(`${rota.request().method()} ${url.pathname}`);
        return rota.fulfill({ status: 404, body: '{"detail":"Rota inesperada"}', contentType: 'application/json' });
      }
      return rota.fulfill({ status: 200, body: JSON.stringify(resposta), contentType: 'application/json' });
    });
    try {
      for (const largura of [1366, 768, 390]) {
        await pagina.setViewportSize({ width: largura, height: 900 });
        await pagina.goto(endereco);
        const busca = pagina.getByRole('textbox', { name: 'Buscar servidor no Início', exact: true });
        await busca.waitFor();
        expect(await busca.evaluate((campo) => campo === document.activeElement)).toBe(true);
        // As únicas três interações após o login: digitar, Enter e "Nova DOF" na faixa da ficha (fatia 7).
        await busca.fill('15-1');
        await busca.press('Enter');
        const calcular = pagina.locator('.faixa-ficha').getByRole('button', { name: 'Nova DOF', exact: true });
        await calcular.waitFor();
        // O vínculo da busca vem escolhido na faixa; o outro vínculo da pessoa continua no seletor.
        const seletor = pagina.locator('.faixa-ficha').getByRole('combobox', { name: 'Vínculo', exact: true });
        expect(await seletor.inputValue()).toBe(vinculoId);
        expect(await seletor.locator('option').allInnerTexts()).toEqual([
          'Escolha o vínculo',
          'Matrícula 15 — vínculo 1 — Cargo fictício',
          'Matrícula 15 — vínculo 2 — Cargo fictício',
        ]);
        await pagina.getByText('73 registro(s) funcional(is)', { exact: false }).waitFor();
        expect(await pagina.locator('body').evaluate((el) => el.scrollWidth <= window.innerWidth)).toBe(true);
        await calcular.click();
        await pagina.getByRole('heading', { name: `DOF — ${nome}`, exact: true }).waitFor();
        expect(await pagina.getByLabel('Início do período', { exact: true }).inputValue()).toBe('2020-01-01');
      }
      await pagina.setViewportSize({ width: 1366, height: 900 });
      await pagina.getByRole('button', { name: 'Início', exact: true }).click();
      const busca = pagina.getByRole('textbox', { name: 'Buscar servidor no Início', exact: true });
      await busca.fill('15-1');
      await busca.press('Enter');
      await pagina.getByText('73 registro(s) funcional(is)', { exact: false }).waitFor();
      // Fatia 7: os documentos ficam na aba Documentos, lida só quando aberta.
      expect(leituras.filter((rota) => rota.endsWith('/documentos'))).toHaveLength(0);
      await pagina.getByRole('tab', { name: 'Documentos', exact: true }).click();
      await pagina.getByRole('cell', { name: 'DOF/2026/1', exact: true }).waitFor();
      expect(leituras.filter((rota) => rota.endsWith('/documentos'))).toHaveLength(1);
      paginaExtra = true;
      await pagina.getByRole('button', { name: 'Início', exact: true }).click();
      await busca.fill('15-1');
      // Resultado com mais de uma página: mostra a lista em vez de abrir uma ficha direto.
      await busca.press('Enter');
      await pagina.getByRole('heading', { name: 'Resultados', exact: true }).waitFor();
      expect(await pagina.getByRole('heading', { name: 'Ficha do servidor' }).count()).toBe(0);
      paginaExtra = false;
      await pagina.getByRole('button', { name: 'Início', exact: true }).click();
      await busca.fill('15-1');
      await busca.press('Enter');
      await pagina.getByRole('heading', { name: 'Ficha do servidor' }).waitFor();
      await pagina.getByRole('button', { name: 'Trocar servidor', exact: true }).click();
      await busca.waitFor();
      expect(await busca.evaluate((campo) => campo === document.activeElement)).toBe(true);
      papel = 'admin';
      await pagina.reload();
      await busca.waitFor();
      await busca.fill('15-1');
      await busca.press('Enter');
      await pagina.getByRole('heading', { name: 'Ficha do servidor' }).waitFor();
      expect(await pagina.getByRole('button', { name: /^Nova DTC/ }).count()).toBe(0);
      expect(erros).toEqual([]);
    } finally {
      await pagina.close({ runBeforeUnload: false });
    }
  });

  it('a DTC nova aberta pela ficha não relê a ficha; o F5 em #/dtcs/nova lê a ficha e reabre a etapa Dados', async () => {
    const pagina = await navegador.newPage({ viewport: { width: 1366, height: 768 } });
    const estado = novoEstado();
    await simularApiDtc(pagina, estado);
    try {
      await pagina.goto(`${endereco}#/servidor/${pessoaId}?vinculo=${vinculoId}`);
      await pagina.getByRole('heading', { name: 'Ficha do servidor', exact: true }).waitFor();
      await expect.poll(() => estado.leiturasFicha).toBe(1);
      await pagina.locator('.faixa-ficha').getByRole('button', { name: 'Nova DTC', exact: true }).click();
      await pagina.getByRole('button', { name: 'Nova DTC INSS', exact: true }).click();
      await pagina.getByRole('heading', { name: `DTC INSS — ${nome}`, exact: true }).waitFor();
      await pagina.getByLabel('Nome completo', { exact: true }).waitFor();
      // O servidor vem da memória da ficha: nenhuma leitura a mais.
      expect(estado.leiturasFicha).toBe(1);
      expect(hash(pagina)).toBe(`#/dtcs/nova?vinculo=${vinculoId}&tipo=DTC_INSS`);
      // F5: só o UUID da pessoa fica no history.state; a ficha é lida uma vez para achar o vínculo.
      await pagina.reload();
      await pagina.getByRole('heading', { name: `DTC INSS — ${nome}`, exact: true }).waitFor();
      expect(await etapa(pagina, '1. Dados').getAttribute('aria-selected')).toBe('true');
      expect(await pagina.getByText('Abra a ficha do servidor', { exact: false }).count()).toBe(0);
      expect(await pagina.locator('main').innerText()).toContain('vínculo 1');
      expect(estado.leiturasFicha).toBe(2);
      expect(estado.gravacoes).toEqual([]);
      expect(estado.erros).toEqual([]);
    } finally {
      await pagina.close({ runBeforeUnload: false });
    }
  });

  it('"Nova DTC ▾ › tipo" na ficha abre a etapa Dados com o tipo e o vínculo definidos, sem filtro escondido (US4 cena 2)', async () => {
    const pagina = await navegador.newPage();
    const estado = novoEstado();
    await simularApiDtc(pagina, estado);
    try {
      for (const largura of [1366, 768, 390]) {
        await pagina.setViewportSize({ width: largura, height: 900 });
        for (const tipo of TIPOS) {
          await pagina.goto(`${endereco}#/servidor/${pessoaId}?vinculo=${vinculoId}`);
          await pagina.getByRole('heading', { name: 'Ficha do servidor', exact: true }).waitFor();
          await pagina.locator('.faixa-ficha').getByRole('button', { name: 'Nova DTC', exact: true }).click();
          await pagina.getByRole('button', { name: `Nova ${ROTULOS_DTC[tipo]}`, exact: true }).click();
          await pagina.getByRole('heading', { name: `${ROTULOS_DTC[tipo]} — ${nome}`, exact: true }).waitFor();
          expect(hash(pagina)).toBe(`#/dtcs/nova?vinculo=${vinculoId}&tipo=${tipo}`);
          // Etapas da DTC (FR-020): Dados, Períodos, a do tipo (se houver) e Revisar; abre em Dados.
          expect(await etapas(pagina).getByRole('tab').allInnerTexts()).toEqual([
            '1. Dados',
            '2. Períodos',
            ...(ETAPA_TIPO[tipo] ? [`3. ${ETAPA_TIPO[tipo].rotulo}`, '4. Revisar'] : ['3. Revisar']),
          ]);
          expect(await etapa(pagina, '1. Dados').getAttribute('aria-selected')).toBe('true');
          // Sem filtro escondido: nem o seletor de tipo da lista nem a busca de servidor.
          expect(await pagina.getByLabel('Tipo de DTC').count()).toBe(0);
          expect(await pagina.getByRole('heading', { name: 'Selecionar servidor', exact: true }).count()).toBe(0);
          expect(await pagina.getByLabel('Matrícula', { exact: true }).inputValue()).toBe('15-1');
          expect(await pagina.locator('main').innerText()).toContain('vínculo 1');
          expect(await pagina.locator('body').evaluate((el) => el.scrollWidth <= window.innerWidth)).toBe(true);
          if (tipo === 'DTC_COMISSIONADO') {
            const captura = path.join(
              process.env.SISDOC_TEST_TEMP ?? os.tmpdir(),
              `sisdoc-dtc-dados-${largura}-${process.pid}.png`,
            );
            await pagina.screenshot({ path: captura, fullPage: true });
            process.stdout.write(`DTC fictícia (Dados) em ${largura}px: ${captura}\n`);
          }
        }
      }
      // Nada é gravado só por abrir a DTC nova.
      expect(estado.gravacoes).toEqual([]);
      // O admin não cria DTC: a ficha não mostra "Nova DTC".
      estado.papel = 'admin';
      await pagina.goto(`${endereco}#/servidor/${pessoaId}?vinculo=${vinculoId}`);
      await pagina.reload();
      await pagina.getByRole('heading', { name: 'Ficha do servidor', exact: true }).waitFor();
      expect(await pagina.getByRole('button', { name: /^Nova DTC/ }).count()).toBe(0);
      expect(estado.erros).toEqual([]);
    } finally {
      await pagina.close({ runBeforeUnload: false });
    }
  });

  it.each(TIPOS)(
    'cria a %s pela ficha e conclui na etapa Revisar com uma gravação, sem motivo, e uma confirmação (US4 cena 3)',
    async (tipo) => {
      const pagina = await navegador.newPage({ viewport: { width: 1366, height: 768 } });
      const estado = novoEstado();
      const nativos: string[] = [];
      pagina.on('dialog', (dialogo) => {
        nativos.push(dialogo.message());
        void dialogo.dismiss();
      });
      await simularApiDtc(pagina, estado);
      try {
        await pagina.goto(`${endereco}#/servidor/${pessoaId}?vinculo=${vinculoId}`);
        await pagina.locator('.faixa-ficha').getByRole('button', { name: 'Nova DTC', exact: true }).click();
        await pagina.getByRole('button', { name: `Nova ${ROTULOS_DTC[tipo]}`, exact: true }).click();
        await pagina.getByRole('heading', { name: `${ROTULOS_DTC[tipo]} — ${nome}`, exact: true }).waitFor();
        // Aviso do tipo uma vez na tela (FR-022), em qualquer etapa.
        const aviso = AVISO_TIPO[tipo];
        const contar = async (texto: string) => (await pagina.locator('main').innerText()).split(texto).length - 1;
        if (aviso) expect(await contar(aviso)).toBe(1);
        else for (const outro of ['Totais inferidos', 'Modelo INSS provisório']) expect(await contar(outro)).toBe(0);
        await pagina.getByRole('button', { name: 'Próximo: Períodos', exact: true }).click();
        await pagina.getByLabel('Início do 1º período', { exact: true }).fill('2021-01-01');
        await pagina.getByLabel('Fim do 1º período', { exact: true }).fill('2021-12-31');
        await pagina.getByLabel('Faltas em 2021', { exact: true }).fill('3');
        if (tipo === 'DTC_INSS')
          await pagina.getByLabel('Cargo/função do 1º período', { exact: true }).fill('Cargo fictício');
        if (aviso) expect(await contar(aviso)).toBe(1);
        const propria = ETAPA_TIPO[tipo];
        if (propria) {
          await pagina.getByRole('button', { name: `Próximo: ${propria.rotulo}`, exact: true }).click();
          if (tipo === 'DTC_COMISSIONADO') {
            await pagina.getByLabel('Cargo em comissão', { exact: true }).fill('Cargo em comissão fictício');
            await pagina.getByLabel('Decreto de nomeação', { exact: true }).fill('Decreto fictício 1/2021');
            await pagina.getByLabel('Publicação da nomeação', { exact: true }).fill('DOM fictício');
            await pagina.getByLabel('Entrada em exercício', { exact: true }).fill('2021-01-01');
          } else {
            await pagina.getByRole('checkbox', { name: 'Registros de frequência', exact: true }).waitFor();
          }
        }
        await pagina.getByRole('button', { name: 'Próximo: Revisar', exact: true }).click();
        if (aviso) expect(await contar(aviso)).toBe(1);
        // Primeiro salvamento: sem motivo (D4). A gravação de uma DTC nova exige a conferência da prévia.
        expect(await pagina.getByLabel('Motivo da alteração').count()).toBe(0);
        const conferi = pagina.getByRole('checkbox', { name: 'Conferi a prévia com os documentos', exact: true });
        await conferi.waitFor();
        await pagina.locator('.painel-previa iframe').waitFor();
        let resposta: string;
        if (tipo === 'DTC_COMISSIONADO') {
          // Enviar para conferência: o coordenador escolhido, a marcação e um clique (uma gravação + o encaminhamento).
          const enviar = pagina.getByRole('button', { name: 'Salvar e encaminhar', exact: true });
          // Marcada a prévia, o botão ainda espera o coordenador, com o motivo ao lado.
          await conferi.check();
          expect(await enviar.isDisabled()).toBe(true);
          expect(await pagina.locator(`[id="${await enviar.getAttribute('aria-describedby')}"]`).innerText()).toBe(
            'Escolha o coordenador que vai conferir.',
          );
          await pagina.getByLabel('Coordenador destinatário').selectOption(coordenadorId);
          await enviar.click();
          await pagina
            .getByText('DTC encaminhada a Coordenadora Fictícia para conferência.', { exact: false })
            .waitFor();
          resposta = `POST dtc/${novoId}/encaminhar`;
          expect(estado.gravacoes.at(-1)?.corpo).toEqual({ revisao: 1, destinatarioId: coordenadorId });
          // Encaminhada: só a retirada; as edições ficam bloqueadas.
          await pagina.getByRole('button', { name: 'Retirar encaminhamento', exact: true }).waitFor();
          expect(await pagina.getByRole('button', { name: /^Salvar/ }).count()).toBe(0);
        } else if (tipo === 'DTC_INSS') {
          // Emitir agora: a única confirmação é o diálogo com o resumo; Cancelar não grava nada.
          await conferi.check();
          await pagina.getByRole('button', { name: 'Emitir agora', exact: true }).click();
          const dialogo = pagina.getByRole('dialog', { name: 'Emitir agora' });
          await dialogo.waitFor();
          for (const trecho of [ROTULOS_DTC[tipo], nome, 'vínculo 1'])
            expect(await dialogo.innerText()).toContain(trecho);
          await dialogo.getByRole('button', { name: 'Cancelar', exact: true }).click();
          await expect.poll(() => dialogo.count()).toBe(0);
          expect(estado.gravacoes).toEqual([]);
          await pagina.getByRole('button', { name: 'Emitir agora', exact: true }).click();
          await dialogo.getByRole('button', { name: 'Emitir agora', exact: true }).click();
          await pagina.getByRole('heading', { name: `${ROTULOS_DTC[tipo]} emitida`, exact: true }).waitFor();
          resposta = `POST dtc/${novoId}/emitir`;
          expect(estado.gravacoes.at(-1)?.corpo).toEqual({
            revisao: 1,
            provaFonte: 'b'.repeat(64),
            revisaoConfirmada: true,
          });
        } else {
          // Conferir (o autor confere a própria): a marcação é a confirmação; volta à lista com o aviso.
          await conferi.check();
          await pagina.getByRole('button', { name: 'Salvar e conferir', exact: true }).click();
          await pagina
            .getByText('DTC IPAM conferida. Ela segue para emissão em Conferidas.', { exact: false })
            .waitFor();
          resposta = `POST dtc/${novoId}/conferir`;
          expect(estado.gravacoes.at(-1)?.corpo).toEqual({ revisao: 1, provaFonte: 'b'.repeat(64), confirmar: true });
        }
        // Uma gravação (POST /dtc, sem motivo) e o gesto final.
        expect(gravacoesDe(estado)).toEqual(['POST dtc', resposta]);
        const criacao = estado.gravacoes[0].corpo;
        expect(criacao).toMatchObject({ tipo, pessoaId, vinculoId, confirmacaoDados: true });
        expect(criacao).not.toHaveProperty('motivo');
        expect((criacao.periodos as Array<{ inicio: string; anos: Array<{ faltas: number }> }>)[0]).toMatchObject({
          inicio: '2021-01-01',
          anos: [{ faltas: 3 }],
        });
        if (tipo === 'DTC_COMISSIONADO') {
          // Depois do primeiro salvamento, o endereço é o do documento, na etapa aberta.
          expect(hash(pagina)).toBe(`#/dtcs/${novoId}?etapa=revisar`);
        }
        expect(nativos).toEqual([]);
        expect(estado.erros).toEqual([]);
      } finally {
        await pagina.close({ runBeforeUnload: false });
      }
    },
  );

  it.each(TIPOS)(
    'admin abre a %s só para leitura; o analista percorre as etapas com rota, grade agrupada e uma gravação com motivo',
    async (tipo) => {
      const pagina: Page = await navegador.newPage({ viewport: { width: 1366, height: 768 } });
      const estado = novoEstado([documentoSintetico(tipo, conteudoSintetico(tipo))], 'admin');
      await simularApiDtc(pagina, estado);
      try {
        await pagina.goto(endereco);
        await pagina.getByRole('button', { name: 'DTCs', exact: true }).click();
        await pagina.getByLabel('Tipo de DTC').selectOption(tipo);
        await pagina.getByRole('button', { name: `Abrir ${tipo} de ${nome}` }).click();
        const quadro = pagina.frameLocator(`iframe[title="Prévia da ${ROTULOS_DTC[tipo]}"]`);
        await quadro.locator('body').waitFor();
        expect(await quadro.locator('body').evaluate((elemento) => getComputedStyle(elemento).fontFamily)).toBe(
          'Arial, sans-serif',
        );
        expect(
          await quadro.locator('body').evaluate((elemento) => {
            const estilo = document.createElement('style');
            estilo.textContent = 'body{font-family:monospace!important}';
            document.head.append(estilo);
            const script = document.createElement('script');
            script.textContent = 'document.body.dataset.executou = "sim"';
            document.body.append(script);
            return { fonte: getComputedStyle(elemento).fontFamily, executou: elemento.dataset.executou ?? null };
          }),
        ).toEqual({ fonte: 'Arial, sans-serif', executou: null });
        await pagina.getByRole('heading', { name: `${ROTULOS_DTC[tipo]} — ${nome}`, exact: true }).waitFor();
        // Fatia 2 (D1, FR-015a, SC-007): o admin consulta a DTC, sem gravar, conferir, emitir, enviar nem devolver.
        await etapa(pagina, /Revisar$/).click();
        await pagina.getByText('Consulta somente leitura', { exact: false }).waitFor();
        for (const acao of [
          'Salvar alterações',
          'Salvar rascunho',
          'Conferir',
          'Emitir agora',
          'Enviar para conferência',
          'Devolver ao autor',
        ]) {
          expect(await pagina.getByRole('button', { name: acao, exact: true }).count(), acao).toBe(0);
        }
        expect(await pagina.getByRole('checkbox', { name: /Conferi a prévia/ }).count()).toBe(0);
        // Quem só consulta vê os dados da prévia, sem campos e sem ler o cadastro de referência.
        await etapa(pagina, '1. Dados').click();
        expect(await pagina.getByLabel('Nome completo', { exact: true }).count()).toBe(0);
        expect(await pagina.getByLabel('Número do processo').isDisabled()).toBe(true);
        expect(await pagina.locator('main').innerText()).toContain(nome);
        expect(estado.gravacoes).toEqual([]);

        estado.papel = 'analista';
        await pagina.goto(`${endereco}#/dtcs/rascunhos?tipo=${tipo}`);
        await pagina.reload();
        await pagina.getByRole('button', { name: `Abrir ${tipo} de ${nome}` }).click();
        await pagina.getByRole('heading', { name: `${ROTULOS_DTC[tipo]} — ${nome}`, exact: true }).waitFor();
        expect(hash(pagina)).toBe(`#/dtcs/${documentoId}`);
        expect(await etapa(pagina, '1. Dados').getAttribute('aria-selected')).toBe('true');
        // Aviso do tipo uma vez (FR-022).
        const textoTela = await pagina.locator('main').innerText();
        for (const [codigo, texto] of Object.entries(AVISO_TIPO)) {
          if (texto) expect(textoTela.split(texto).length - 1, texto).toBe(codigo === tipo ? 1 : 0);
        }
        // Rascunho salvo sem alteração: "Tudo salvo", sem motivo; alterar mostra o motivo único no rodapé.
        expect(await pagina.getByLabel('Motivo da alteração').count()).toBe(0);
        await quadro.locator('body').waitFor();
        await pagina.getByLabel('Nome completo', { exact: true }).fill('Nome ajustado na DTC fictícia');
        await quadro.getByText('Nome ajustado na DTC fictícia', { exact: true }).waitFor();
        await pagina.getByLabel('Motivo da alteração').waitFor();
        await pagina.getByText('Alterações não salvas', { exact: true }).waitFor();
        // Etapa no endereço (replaceState): Períodos.
        await pagina.getByRole('button', { name: 'Próximo: Períodos', exact: true }).click();
        await expect.poll(() => hash(pagina)).toBe(`#/dtcs/${documentoId}?etapa=periodos`);
        expect(await etapa(pagina, '2. Períodos').getAttribute('aria-selected')).toBe('true');
        // Grade: cabeçalho agrupado (Deduções, Incorporações), legenda e coluna Ano fixa.
        const grade = pagina.getByRole('region', { name: 'Grade do 1º período', exact: true });
        const linhasCabecalho = grade.locator('thead tr');
        expect(await linhasCabecalho.count()).toBe(2);
        expect(await linhasCabecalho.nth(0).locator('th').allInnerTexts()).toEqual([
          'Ano',
          'Deduções',
          'Incorporações',
        ]);
        expect(await linhasCabecalho.nth(1).locator('th').allInnerTexts()).toEqual([
          'Faltas',
          'T/S',
          'P/F',
          'I/P',
          'Outros',
          'PB',
          'PV',
          'Licença-prêmio',
        ]);
        expect(await linhasCabecalho.nth(0).locator('th[scope="colgroup"]').count()).toBe(2);
        expect(
          await grade
            .locator('tbody th')
            .first()
            .evaluate((celula) => getComputedStyle(celula).position),
        ).toBe('sticky');
        expect(
          await grade
            .locator('thead th')
            .first()
            .evaluate((celula) => getComputedStyle(celula).position),
        ).toBe('sticky');
        // A coluna Ano fixa segue as cores da tabela: o cabeçalho "Ano" como os demais e a célula do ano no zebrado da linha.
        const fundo = (celula: Locator) => celula.evaluate((elemento) => getComputedStyle(elemento).backgroundColor);
        expect(await fundo(grade.locator('thead th.coluna-ano'))).toBe(
          await fundo(grade.locator('thead th[scope="colgroup"]').first()),
        );
        const linhaPar = grade.locator('tbody tr').nth(1);
        expect(await fundo(linhaPar.locator('th.coluna-ano'))).toBe(await fundo(linhaPar));
        await pagina.getByRole('region', { name: 'Legenda das siglas' }).filter({ visible: true }).first().waitFor();
        await pagina.getByLabel('PB em 2020', { exact: true }).fill('40');
        await pagina.getByLabel('PV em 2020', { exact: true }).fill('50');
        await pagina.getByLabel('Licença-prêmio em 2020', { exact: true }).fill('60');
        await pagina.getByLabel('Fim do 1º período', { exact: true }).fill('2022-12-31');
        expect(await pagina.getByLabel('PB em 2020', { exact: true }).inputValue()).toBe('40');
        expect(await pagina.getByLabel('PV em 2020', { exact: true }).inputValue()).toBe('50');
        expect(await pagina.getByLabel('Licença-prêmio em 2020', { exact: true }).inputValue()).toBe('60');
        expect(await pagina.getByLabel('PB em 2021', { exact: true }).inputValue()).toBe('10');
        expect(await pagina.getByLabel('PB em 2022', { exact: true }).inputValue()).toBe('0');
        const propria = ETAPA_TIPO[tipo];
        if (propria) {
          await pagina.getByRole('button', { name: `Próximo: ${propria.rotulo}`, exact: true }).click();
          await expect.poll(() => hash(pagina)).toBe(`#/dtcs/${documentoId}?etapa=${propria.codigo}`);
          if (tipo === 'DTC_COMISSIONADO')
            expect(await pagina.getByLabel('Decreto de nomeação', { exact: true }).inputValue()).toBe(
              'Decreto fictício',
            );
          else
            expect(
              await pagina.getByRole('checkbox', { name: 'Registros de frequência', exact: true }).isChecked(),
            ).toBe(true);
        }
        await pagina.getByRole('button', { name: 'Próximo: Revisar', exact: true }).click();
        await expect.poll(() => hash(pagina)).toBe(`#/dtcs/${documentoId}?etapa=revisar`);
        // Trocar de etapa não grava nada.
        expect(estado.gravacoes).toEqual([]);
        // Segunda gravação: exige o motivo, uma vez, no rodapé; Ctrl+S grava.
        const salvar = pagina.getByRole('button', { name: 'Salvar alterações', exact: true });
        expect(await salvar.isDisabled()).toBe(true);
        await pagina.getByLabel('Motivo da alteração').fill('Conferência fictícia das incorporações');
        await pagina.keyboard.press('Control+s');
        await pagina.getByText('Tudo salvo', { exact: true }).waitFor();
        expect(gravacoesDe(estado)).toEqual([`PATCH dtc/${documentoId}`]);
        expect(estado.gravacoes[0].corpo).toMatchObject({
          revisao: 1,
          motivo: 'Conferência fictícia das incorporações',
          ajustesCadastro: { nome: 'Nome ajustado na DTC fictícia' },
          periodos: [
            {
              fim: '2022-12-31',
              anos: [
                { ano: 2020, faltas: 1, ts: 2, pf: 3, ip: 4, outros: 5, pb: 40, pv: 50, licencaPremio: 60 },
                { ano: 2021, pb: 10, pv: 20, licencaPremio: 30 },
                { ano: 2022, pb: 0, pv: 0, licencaPremio: 0 },
              ],
            },
          ],
        });
        expect(estado.documentos[0].resultado.totais).toMatchObject({ pb: 50, pv: 70, licencaPremio: 90 });
        expect(await pagina.getByLabel('Motivo da alteração').count()).toBe(0);
        // Alterar e desfazer não pede motivo.
        await etapa(pagina, '1. Dados').click();
        await pagina.getByLabel('Nome completo', { exact: true }).fill('Nome temporário na DTC fictícia');
        await pagina.getByLabel('Motivo da alteração').waitFor();
        await pagina.getByLabel('Nome completo', { exact: true }).fill('Nome ajustado na DTC fictícia');
        await expect.poll(() => pagina.getByLabel('Motivo da alteração').count()).toBe(0);
        // F5 com a etapa no endereço reabre a mesma etapa.
        await pagina.goto(`${endereco}#/dtcs/${documentoId}?etapa=periodos`);
        await pagina.reload();
        await etapa(pagina, '2. Períodos').waitFor();
        await expect.poll(() => etapa(pagina, '2. Períodos').getAttribute('aria-selected')).toBe('true');
        expect(await pagina.getByLabel('PB em 2020', { exact: true }).inputValue()).toBe('40');
        expect(estado.erros).toEqual([]);
      } finally {
        await pagina.close({ runBeforeUnload: false });
      }
    },
  );

  // Fatia 11 (T165, T169): o bloco "Emitir em lote" virou a fila de emissão (#/dtcs/lote), uma autorização por documento.
  it('emite DTCs na fila somente com fonte validada e autorização individual, preservando a chave no retry', async () => {
    const pagina = await navegador.newPage();
    const ids = [documentoId, '77777777-7777-4777-8777-777777777777', '88888888-8888-4888-8888-888888888888'];
    const documentos = ids.map((id, indice) => ({
      ...documentoSintetico('DTC_IPAM', conteudoSintetico('DTC_IPAM')),
      id,
      nome: `Pessoa DTC fictícia ${indice + 1}`,
      matricula: `DTC-FICTICIA-${indice + 1}`,
      status: 'conferido' as const,
      conferidoPorNome: 'Coordenador fictício',
      conferidoEm: '2026-10-31T12:00:00.000Z',
    }));
    const fontePorDocumento = new Map(ids.map((id, indice) => [id, indice === 2 ? null : false]));
    const tentativas = new Map<string, number>();
    const chamadas: Array<{ id: string; chave: string; corpo: Record<string, unknown> }> = [];
    const erros: string[] = [];
    pagina.on('pageerror', (erro) => erros.push(erro.message));
    const nativos: string[] = [];
    pagina.on('dialog', (dialogo) => {
      nativos.push(dialogo.message());
      void dialogo.dismiss();
    });
    await pagina.route('**/api/v1/**', async (rota) => {
      const requisicao = rota.request();
      const url = new URL(requisicao.url());
      let resposta: unknown;
      if (url.pathname === '/api/v1/auth/me') {
        resposta = {
          usuario: {
            id: usuarioId,
            matricula: 'COORD-FICTICIO',
            nome: 'Coordenador fictício',
            papel: 'coordenador',
            trocaSenhaObrigatoria: false,
          },
          csrf,
        };
      } else if (url.pathname === '/api/v1/notificacoes/declaracoes') {
        resposta = { encaminhados: 0, retornos: 0 };
      } else if (rotaDoInicio(url.pathname)) {
        resposta = respostaDoInicio(url.pathname);
      } else if (url.pathname === '/api/v1/sincronizacao/situacao') {
        resposta = situacaoSincronizacao;
      } else if (url.pathname === '/api/v1/servidores') {
        resposta = { itens: [], proximoCursor: null };
      } else if (url.pathname === '/api/v1/documentos/lista') {
        resposta = listaSintetica(documentos, url, 'coordenador');
      } else {
        const previa = /^\/api\/v1\/dtc\/([^/]+)\/previa$/.exec(url.pathname);
        const emissao = /^\/api\/v1\/dtc\/([^/]+)\/emitir$/.exec(url.pathname);
        if (previa) {
          const documento = documentos.find((item) => item.id === previa[1]);
          if (!documento)
            return rota.fulfill({
              status: 404,
              contentType: 'application/json',
              body: '{"detail":"Documento não encontrado"}',
            });
          resposta = {
            documento,
            fonte: { ...fontePrevia(documento), matricula: documento.matricula },
            fonteSelecionadaAlterada: fontePorDocumento.get(documento.id),
          };
        } else if (emissao) {
          const documento = documentos.find((item) => item.id === emissao[1]);
          if (!documento)
            return rota.fulfill({
              status: 404,
              contentType: 'application/json',
              body: '{"detail":"Documento não encontrado"}',
            });
          const numeroTentativa = (tentativas.get(documento.id) ?? 0) + 1;
          tentativas.set(documento.id, numeroTentativa);
          chamadas.push({
            id: documento.id,
            chave: requisicao.headers()['idempotency-key'] ?? '',
            corpo: requisicao.postDataJSON() as Record<string, unknown>,
          });
          if (documento.id === ids[1] && numeroTentativa === 1) return rota.abort('failed');
          // Segunda tentativa: recusa por modelo sem aprovação, com a mensagem técnica do serviço.
          if (documento.id === ids[1] && numeroTentativa === 2) {
            return rota.fulfill({
              status: 409,
              contentType: 'application/json',
              body: JSON.stringify({
                detail:
                  'Emissão operacional bloqueada: regra/template provisórios ainda não aprovados. Registre a aprovação com npm run aprovar-modelo.',
              }),
            });
          }
          resposta = {
            emissaoId: '99999999-9999-4999-8999-999999999999',
            documentoId: documento.id,
            tipo: documento.tipo,
            numero: `N° ${numeroTentativa}/2026`,
            emitidoEm: '2026-10-31T12:00:00.000Z',
            emitidoPorNome: 'Coordenador fictício',
            autorNome: 'Autor fictício',
            conferencia: 'coordenador',
            conferidoPorNome: 'Conferente fictício',
            conferidoEm: '2026-01-02T11:00:00.000Z',
            status: 'emitido',
            canceladoEm: null,
            pdf: { status: 'pendente', tentativas: 0, erro: null, disponivel: false },
          };
        } else {
          erros.push(`${requisicao.method()} ${url.pathname}`);
          return rota.fulfill({ status: 404, contentType: 'application/json', body: '{"detail":"Rota inesperada"}' });
        }
      }
      return rota.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(resposta) });
    });

    try {
      await pagina.goto(endereco);
      await pagina.getByRole('button', { name: 'DTCs', exact: true }).click();
      await pagina.getByRole('button', { name: /^Conferidas/ }).click();
      await pagina.getByRole('checkbox', { name: 'Selecionar todas as elegíveis (3)', exact: true }).check();
      await pagina.getByRole('button', { name: 'Revisar e emitir selecionadas (3)', exact: true }).click();
      await pagina.getByRole('heading', { name: 'Emissão em fila', exact: true }).waitFor();
      const autorizar = pagina.getByRole('button', { name: 'Revisei e autorizo: emitir', exact: true });
      await pagina.getByRole('heading', { name: 'DTC IPAM — Pessoa DTC fictícia 1', exact: true }).waitFor();
      await pagina.locator('.fila-emissao iframe').waitFor();
      await autorizar.click();
      await pagina.getByRole('heading', { name: 'DTC IPAM — Pessoa DTC fictícia 2', exact: true }).waitFor();
      await pagina.locator('.fila-emissao iframe').waitFor();
      await autorizar.click();
      await pagina.getByRole('alert').getByText('Não foi possível confirmar a emissão.', { exact: false }).waitFor();
      await autorizar.click();
      await pagina.getByRole('heading', { name: 'DTC IPAM — Pessoa DTC fictícia 3', exact: true }).waitFor();
      await expect
        .poll(
          async () => {
            const descricao = await autorizar.getAttribute('aria-describedby');
            return descricao ? pagina.locator(`[id="${descricao}"]`).innerText() : null;
          },
          { timeout: 10000 },
        )
        .toBe('Dados mudaram: devolver.');
      expect(await autorizar.isDisabled()).toBe(true);
      await pagina.getByRole('button', { name: 'Pular', exact: true }).click();
      const resumo = pagina.getByRole('region', { name: 'Resumo da fila', exact: true });
      await resumo.getByText('Emitidas: 1 · Puladas: 1 · Devolvidas: 0 · Não emitidas: 1', { exact: true }).waitFor();
      expect(await resumo.innerText()).toContain('Emissão indisponível: modelo aguardando aprovação');
      expect(await pagina.locator('main').innerText()).not.toMatch(/npm run|template/);
      expect(nativos).toEqual([]);
      expect(chamadas).toHaveLength(3);
      expect(chamadas.map((chamada) => chamada.corpo)).toEqual(
        Array.from({ length: 3 }, () => ({ revisao: 1, provaFonte: 'b'.repeat(64) })),
      );
      expect(chamadas.every((chamada) => /^[A-Za-z0-9._:-]{16,200}$/.test(chamada.chave))).toBe(true);
      expect(chamadas[1].id).toBe(chamadas[2].id);
      expect(chamadas[1].chave).toBe(chamadas[2].chave);
      expect(chamadas[0].chave).not.toBe(chamadas[1].chave);
      expect(erros).toEqual([]);
    } finally {
      await pagina.close({ runBeforeUnload: false });
    }
  });

  it('na etapa Revisar, Conferir e "Emitir agora" só ao autor, pela matriz e pelas flags, com o diálogo único', async () => {
    const pagina = await navegador.newPage({ viewport: { width: 1366, height: 768 } });
    const estado = novoEstado([documentoSintetico('DTC_IPAM', conteudoSintetico('DTC_IPAM'))]);
    const nativos: string[] = [];
    pagina.on('dialog', (dialogo) => {
      nativos.push(dialogo.message());
      void dialogo.dismiss();
    });
    await simularApiDtc(pagina, estado);
    const abrir = async () => {
      await pagina.goto(`${endereco}#/dtcs/rascunhos`);
      await pagina.reload();
      await pagina.getByRole('button', { name: `Abrir DTC_IPAM de ${nome}` }).click();
      await pagina.getByRole('heading', { name: `${ROTULOS_DTC.DTC_IPAM} — ${nome}`, exact: true }).waitFor();
      await etapa(pagina, '3. Revisar').click();
      await pagina.getByRole('heading', { name: '3. Revisar', exact: true }).waitFor();
    };
    try {
      // Analista autor: confere, emite (matriz da fatia 3) e envia para conferência.
      await abrir();
      // "Enviar para conferência" depende da leitura assíncrona dos coordenadores: espera cada botão antes de contar.
      for (const rotulo of ['Conferir', 'Emitir agora', 'Enviar para conferência']) {
        const botao = pagina.getByRole('button', { name: rotulo, exact: true });
        await botao.first().waitFor();
        expect(await botao.count(), rotulo).toBe(1);
      }
      // Analista que não é o autor: edita o rascunho compartilhado, mas não confere, não emite nem encaminha.
      estado.autor = false;
      await abrir();
      expect(await pagina.getByRole('button', { name: 'Salvar alterações', exact: true }).count()).toBe(1);
      const gestos = async () =>
        Object.fromEntries(
          await Promise.all(
            ['Conferir', 'Emitir agora', 'Enviar para conferência', 'Salvar e conferir', 'Salvar e encaminhar'].map(
              async (rotulo) => [rotulo, await pagina.getByRole('button', { name: rotulo, exact: true }).count()],
            ),
          ),
        );
      const nenhum = {
        Conferir: 0,
        'Emitir agora': 0,
        'Enviar para conferência': 0,
        'Salvar e conferir': 0,
        'Salvar e encaminhar': 0,
      };
      expect(await gestos()).toEqual(nenhum);
      // Depois de salvar uma alteração no rascunho compartilhado, a autoria continua a da lista: os gestos não aparecem.
      const salvarAlteracao = async (motivo: string) => {
        await etapa(pagina, '1. Dados').click();
        await pagina
          .getByLabel('Nome completo', { exact: true })
          .fill(`Nome ajustado por quem não é o autor ${motivo}`);
        await pagina.getByLabel('Motivo da alteração').fill(motivo);
        await pagina.getByRole('button', { name: 'Salvar alterações', exact: true }).click();
        await pagina.getByText('Tudo salvo', { exact: true }).waitFor();
        await etapa(pagina, '3. Revisar').click();
        await pagina.getByRole('heading', { name: '3. Revisar', exact: true }).waitFor();
      };
      await salvarAlteracao('Ajuste fictício 1');
      expect(await gestos()).toEqual(nenhum);
      // Endereço direto (F5 ou link colado): as flags vêm da lista consultada; sem gestos para quem não é o autor.
      await pagina.goto(`${endereco}#/dtcs/${documentoId}?etapa=revisar`);
      await pagina.reload();
      await pagina.getByRole('heading', { name: '3. Revisar', exact: true }).waitFor();
      await pagina.getByRole('button', { name: 'Salvar alterações', exact: true }).waitFor();
      expect(await gestos()).toEqual(nenhum);
      await salvarAlteracao('Ajuste fictício 2');
      expect(await gestos()).toEqual(nenhum);
      // Coordenador que não é o autor: confere (regra de linha), mas não emite nem encaminha, nem depois de salvar.
      estado.documentos = [documentoSintetico('DTC_IPAM', conteudoSintetico('DTC_IPAM'), estado.documentos[0].revisao)];
      estado.papel = 'coordenador';
      await abrir();
      expect(await gestos()).toEqual({ ...nenhum, Conferir: 1 });
      await salvarAlteracao('Ajuste fictício 3');
      expect(await gestos()).toEqual({ ...nenhum, Conferir: 1 });
      expect(gravacoesDe(estado)).toEqual([
        `PATCH dtc/${documentoId}`,
        `PATCH dtc/${documentoId}`,
        `PATCH dtc/${documentoId}`,
      ]);
      estado.gravacoes = [];
      estado.documentos = [documentoSintetico('DTC_IPAM', conteudoSintetico('DTC_IPAM'))];
      // Coordenador no próprio rascunho: "Emitir agora" pede a marcação e confirma no diálogo único, com o resumo.
      estado.papel = 'coordenador';
      estado.autor = true;
      await abrir();
      const emitirAgora = pagina.getByRole('button', { name: 'Emitir agora', exact: true });
      expect(await emitirAgora.isDisabled()).toBe(true);
      const descricao = await emitirAgora.getAttribute('aria-describedby');
      expect(await pagina.locator(`[id="${descricao}"]`).innerText()).toContain('Conferi a prévia com os documentos');
      await pagina.getByRole('checkbox', { name: 'Conferi a prévia com os documentos', exact: true }).check();
      await emitirAgora.click();
      const dialogo = pagina.getByRole('dialog', { name: 'Emitir agora' });
      await dialogo.waitFor();
      const resumo = await dialogo.innerText();
      for (const trecho of [ROTULOS_DTC.DTC_IPAM, nome, matricula, 'vínculo 1', 'Rascunho'])
        expect(resumo).toContain(trecho);
      // O foco inicial nunca fica na ação irreversível (FR-031/FR-034).
      expect(
        await dialogo
          .getByRole('button', { name: 'Cancelar', exact: true })
          .evaluate((botao) => botao === document.activeElement),
      ).toBe(true);
      await pagina.keyboard.press('Escape');
      await expect.poll(() => dialogo.count()).toBe(0);
      expect(estado.gravacoes).toEqual([]);
      expect(await emitirAgora.evaluate((botao) => botao === document.activeElement)).toBe(true);
      await emitirAgora.click();
      await dialogo.getByRole('button', { name: 'Emitir agora', exact: true }).click();
      await pagina.getByText('Emitida sem conferência', { exact: true }).waitFor();
      const tituloEmitida = pagina.getByRole('heading', { name: `${ROTULOS_DTC.DTC_IPAM} emitida`, exact: true });
      await expect.poll(() => tituloEmitida.evaluate((titulo) => titulo === document.activeElement)).toBe(true);
      // Sem alteração local: nenhuma gravação antes da emissão; uma só confirmação.
      expect(gravacoesDe(estado)).toEqual([`POST dtc/${documentoId}/emitir`]);
      expect(estado.gravacoes[0].corpo).toEqual({ revisao: 1, provaFonte: 'b'.repeat(64), revisaoConfirmada: true });
      expect(nativos).toEqual([]);
      expect(estado.erros).toEqual([]);
    } finally {
      await pagina.close({ runBeforeUnload: false });
    }
  });

  it('o autor envia a DTC salva para conferência e retira o encaminhamento, com o motivo no diálogo (fatia 3)', async () => {
    const pagina = await navegador.newPage({ viewport: { width: 1366, height: 768 } });
    const estado = novoEstado([documentoSintetico('DTC_COMISSIONADO', conteudoSintetico('DTC_COMISSIONADO'))]);
    await simularApiDtc(pagina, estado);
    const titulo = pagina.getByRole('heading', { name: `${ROTULOS_DTC.DTC_COMISSIONADO} — ${nome}`, exact: true });
    try {
      await pagina.goto(`${endereco}#/dtcs/${documentoId}?etapa=revisar`);
      await titulo.waitFor();
      await expect.poll(() => etapa(pagina, '4. Revisar').getAttribute('aria-selected')).toBe('true');
      const enviar = pagina.getByRole('button', { name: 'Enviar para conferência', exact: true });
      await pagina.getByLabel('Coordenador destinatário').waitFor();
      await pagina.locator('.painel-previa iframe').waitFor();
      await pagina.getByRole('checkbox', { name: 'Conferi a prévia com os documentos', exact: true }).check();
      expect(await enviar.isDisabled()).toBe(true);
      await pagina.getByLabel('Coordenador destinatário').selectOption(coordenadorId);
      await enviar.click();
      await pagina.getByText('DTC encaminhada a Coordenadora Fictícia para conferência.', { exact: false }).waitFor();
      // O botão some com o encaminhamento: o foco vai ao título da seção que o substitui, não ao <body>.
      const focado = () => pagina.evaluate(() => document.activeElement?.textContent ?? '');
      await expect.poll(focado).toBe('Encaminhada para conferência');
      expect(gravacoesDe(estado)).toEqual([`POST dtc/${documentoId}/encaminhar`]);
      expect(estado.gravacoes[0].corpo).toEqual({ revisao: 1, destinatarioId: coordenadorId });
      // Encaminhada: o autor não edita, não confere nem emite; só retira o encaminhamento, com o motivo no diálogo.
      for (const rotulo of ['Salvar alterações', 'Conferir', 'Emitir agora', 'Enviar para conferência']) {
        expect(await pagina.getByRole('button', { name: rotulo, exact: true }).count(), rotulo).toBe(0);
      }
      await pagina.getByRole('button', { name: 'Retirar encaminhamento', exact: true }).click();
      const dialogo = pagina.getByRole('dialog', { name: 'Retirar encaminhamento' });
      await dialogo.getByLabel('Motivo da retirada').fill('Ajuste fictício no cargo');
      await dialogo.getByRole('button', { name: 'Retirar encaminhamento', exact: true }).click();
      await pagina.getByRole('button', { name: 'Enviar para conferência', exact: true }).waitFor();
      await expect.poll(focado).toBe('4. Revisar');
      expect(estado.gravacoes.at(-1)).toMatchObject({
        caminho: `dtc/${documentoId}/recolher`,
        corpo: { revisao: 2, motivo: 'Ajuste fictício no cargo' },
      });
      // Na aba Encaminhadas, a DTC encaminhada abre ao autor no assistente, com a retirada.
      estado.documentos = [
        documentoSintetico('DTC_COMISSIONADO', conteudoSintetico('DTC_COMISSIONADO'), 4, {
          destinatarioId: coordenadorId,
          destinatarioNome: 'Coordenadora Fictícia',
          destinatarioDisponivel: true,
          encaminhadoEm: '2026-10-31T13:00:00.000Z',
        }),
      ];
      await pagina.goto(`${endereco}#/dtcs/encaminhadas`);
      await pagina.reload();
      await pagina.getByRole('button', { name: `Abrir DTC_COMISSIONADO de ${nome}` }).click();
      await titulo.waitFor();
      await etapa(pagina, '4. Revisar').click();
      await pagina.getByRole('button', { name: 'Retirar encaminhamento', exact: true }).waitFor();
      expect(estado.erros).toEqual([]);
    } finally {
      await pagina.close({ runBeforeUnload: false });
    }
  });

  it('DTC aberta em duas abas: a segunda gravação recebe 409, avisa e não sobrescreve a primeira', async () => {
    const contexto: BrowserContext = await navegador.newContext({ viewport: { width: 1366, height: 768 } });
    const estado = novoEstado([documentoSintetico('DTC_IPAM', conteudoSintetico('DTC_IPAM'))]);
    const [aba1, aba2] = [await contexto.newPage(), await contexto.newPage()];
    try {
      for (const pagina of [aba1, aba2]) {
        await simularApiDtc(pagina, estado);
        await pagina.goto(`${endereco}#/dtcs/${documentoId}`);
        await pagina.getByLabel('Nome completo', { exact: true }).waitFor();
      }
      await aba1.getByLabel('Nome completo', { exact: true }).fill('Nome gravado na primeira aba');
      await aba1.getByLabel('Motivo da alteração').fill('Primeira aba fictícia');
      await aba1.getByRole('button', { name: 'Salvar alterações', exact: true }).click();
      await aba1.getByText('Tudo salvo', { exact: true }).waitFor();
      await aba2.getByLabel('Nome completo', { exact: true }).fill('Nome da segunda aba');
      await aba2.getByLabel('Motivo da alteração').fill('Segunda aba fictícia');
      await aba2.getByRole('button', { name: 'Salvar alterações', exact: true }).click();
      const alerta = aba2.getByRole('alert').filter({ hasText: 'alterada em outra aba' });
      await alerta.waitFor();
      // Nada sobrescrito: a gravação da primeira aba continua; a segunda tela mantém o que foi digitado, sem nova tentativa.
      expect(gravacoesDe(estado)).toEqual([`PATCH dtc/${documentoId}`, `PATCH dtc/${documentoId}`]);
      expect(estado.gravacoes.map((item) => item.corpo.revisao)).toEqual([1, 1]);
      expect(estado.documentos[0].revisao).toBe(2);
      expect(estado.documentos[0].nome).toBe('Nome gravado na primeira aba');
      expect(await aba2.getByLabel('Nome completo', { exact: true }).inputValue()).toBe('Nome da segunda aba');
      expect(await aba2.getByText('Alterações não salvas', { exact: true }).count()).toBe(1);
      // "Recarregar a DTC" descarta o que não foi salvo nesta aba e mostra a revisão atual.
      aba2.once('dialog', (dialogo) => void dialogo.accept());
      await alerta.getByRole('button', { name: 'Recarregar a DTC', exact: true }).click();
      await expect
        .poll(() => aba2.getByLabel('Nome completo', { exact: true }).inputValue())
        .toBe('Nome gravado na primeira aba');
      expect(await aba2.getByRole('alert').filter({ hasText: 'alterada em outra aba' }).count()).toBe(0);
      // O botão some com a recarga: o foco vai ao título da DTC, não ao <body>.
      await expect
        .poll(() => aba2.evaluate(() => document.activeElement?.textContent ?? ''))
        .toBe(`${ROTULOS_DTC.DTC_IPAM} — Nome gravado na primeira aba`);
      expect(estado.gravacoes).toHaveLength(2);
      expect(estado.erros).toEqual([]);
    } finally {
      await contexto.close();
    }
  });

  // Fatia 4 (T079; FR-031, FR-033): rótulos de ROTULOS_DTC pelo glossário; emissão no diálogo único.
  it('usa os rótulos do glossário na DTC e a mesma grafia de siglas, com a saída protegida', async () => {
    expect(ROTULOS_DTC).toEqual({ DTC_IPAM: 'DTC IPAM', DTC_COMISSIONADO: 'DTC Comissionado', DTC_INSS: 'DTC INSS' });
    const abrir = async (config: ConfiguracaoVisual, opcoes: Parameters<typeof simular>[2], rota: string) => {
      const pagina = await navegador.newPage({ viewport: config.viewport });
      const nativos: string[] = [];
      const erros: string[] = [];
      pagina.on('dialog', (dialogo) => {
        nativos.push(dialogo.message());
        void dialogo.dismiss();
      });
      pagina.on('pageerror', (erro) => erros.push(erro.message));
      const mock = await simular(pagina, config, opcoes);
      await pagina.goto(`${endereco}${rota}`);
      return { pagina, nativos, erros, mock };
    };
    const base = { estado: 'dados', viewport: { width: 1366, height: 768 }, zoom: 100 } as const;

    // Ficha: "Nova DTC IPAM, Comissionado ou INSS" (glossário, Ações).
    let sessao = await abrir({ ...base, perfil: 'analista' }, {}, '#/inicio');
    try {
      const campo = sessao.pagina.getByRole('textbox', { name: 'Buscar servidor no Início', exact: true });
      await campo.fill('Servidor fictício');
      await campo.press('Enter');
      await sessao.pagina
        .getByRole('button', { name: /^Abrir ficha de / })
        .first()
        .click();
      await sessao.pagina.getByRole('heading', { name: 'Ficha do servidor', exact: true }).waitFor();
      await sessao.pagina.locator('.faixa-ficha').getByRole('button', { name: 'Nova DTC', exact: true }).click();
      await sessao.pagina.getByRole('button', { name: 'Nova DTC IPAM', exact: true }).waitFor();
      for (const tipo of TIPOS) {
        expect(
          await sessao.pagina.getByRole('button', { name: `Nova ${ROTULOS_DTC[tipo]}`, exact: true }).count(),
          tipo,
        ).toBe(1);
      }
      expect(sessao.mock.inesperadas).toEqual([]);
    } finally {
      await sessao.pagina.close({ runBeforeUnload: false });
      sessao.mock.liberar();
    }

    // Emissão da DTC conferida, na tela de revisão (fatia 11): diálogo único com o resumo, Esc fecha sem emitir.
    sessao = await abrir(
      { ...base, perfil: 'coordenador' },
      { tipo: 'DTC_IPAM', conferida: true },
      '#/dtcs/conferidas?tipo=DTC_IPAM',
    );
    try {
      await sessao.pagina.locator('.linha-documento').first().click();
      const emitir = sessao.pagina.getByRole('button', { name: 'Emitir DTC IPAM', exact: true });
      await emitir.waitFor();
      const selo = sessao.pagina.locator('.revisao .identificador-documento');
      expect(await selo.innerText()).toMatch(/Conferida — aguardando emissão/i);
      expect(await sessao.pagina.locator('.revisao').innerText()).not.toMatch(/Comissionado|INSS/);
      await sessao.pagina.locator('.painel-previa iframe').waitFor();
      await sessao.pagina.getByRole('checkbox', { name: 'Revisei a prévia', exact: true }).check();
      await emitir.click();
      const dialogo = sessao.pagina.locator('dialog[data-dialogo="confirmacao"]');
      await dialogo.waitFor();
      expect(await sessao.pagina.getByRole('dialog', { name: 'Emitir DTC IPAM', exact: true }).count()).toBe(1);
      await sessao.pagina.keyboard.press('Escape');
      await expect.poll(() => dialogo.count()).toBe(0);
      expect(sessao.nativos).toEqual([]);
      expect(sessao.mock.inesperadas).toEqual([]);
    } finally {
      await sessao.pagina.close({ runBeforeUnload: false });
      sessao.mock.liberar();
    }

    // Assistente: uma grafia de siglas com legenda (T/S, P/F, I/P) e a saída com alteração não salva protegida.
    sessao = await abrir({ ...base, perfil: 'analista' }, { tipo: 'DTC_IPAM' }, '#/dtcs/rascunhos?tipo=DTC_IPAM');
    try {
      await sessao.pagina.locator('.linha-documento').first().click();
      await etapa(sessao.pagina, '2. Períodos').click();
      const cabecalhos = await sessao.pagina.locator('[role="tabpanel"]:not([hidden]) thead th').allTextContents();
      for (const sigla of ['T/S', 'P/F', 'I/P', 'Deduções', 'Incorporações']) expect(cabecalhos).toContain(sigla);
      expect(
        await sessao.pagina
          .locator('label')
          .filter({ hasText: /FALTAS|OUTROS/ })
          .count(),
      ).toBe(0);
      expect(
        await sessao.pagina
          .locator('label')
          .filter({ hasText: /Faltas em \d{4}/ })
          .count(),
      ).toBeGreaterThan(0);
      await sessao.pagina
        .getByRole('region', { name: 'Legenda das siglas' })
        .filter({ visible: true })
        .first()
        .waitFor();
      await etapa(sessao.pagina, '1. Dados').click();
      await sessao.pagina.getByLabel('Nome completo', { exact: true }).fill('Nome alterado e não salvo');
      // Saída com alteração não salva: a confirmação nativa (R12); recusada, a tela e o valor ficam.
      await sessao.pagina.getByRole('button', { name: 'Voltar à lista', exact: true }).click();
      await expect.poll(() => sessao.nativos.length).toBe(1);
      expect(await sessao.pagina.getByLabel('Nome completo', { exact: true }).inputValue()).toBe(
        'Nome alterado e não salvo',
      );
      expect(sessao.mock.inesperadas).toEqual([]);
      expect(sessao.erros).toEqual([]);
    } finally {
      await sessao.pagina.close({ runBeforeUnload: false });
      sessao.mock.liberar();
    }
  });

  // Fatia 5 (T096; US4 cena 1; FR-021): a aba Devolvidas mostra quem devolveu e quando; a DTC abre com a faixa
  // da devolução e "Ir para a etapa". O motivo só é lido ao abrir o documento, pela rota auditada.
  it('mostra "Devolvida por · em" na aba Devolvidas e abre a DTC com o motivo visível e "Ir para a etapa"', async () => {
    const pagina = await navegador.newPage({ viewport: { width: 1366, height: 768 } });
    const estado = novoEstado([documentoSintetico('DTC_IPAM', conteudoSintetico('DTC_IPAM'), 3)]);
    estado.devolucoes.set(documentoId, {
      devolvidoPorNome: 'Coordenador fictício',
      devolvidoEm: '2026-10-30T15:00:00.000Z',
    });
    await simularApiDtc(pagina, estado);
    const titulo = pagina.getByRole('heading', { name: `${ROTULOS_DTC.DTC_IPAM} — ${nome}`, exact: true });
    try {
      await pagina.goto(`${endereco}#/dtcs/devolvidas`);
      const abrir = pagina.getByRole('button', { name: `Abrir DTC_IPAM de ${nome}` });
      await abrir.waitFor();
      expect(await pagina.locator('thead th').allTextContents()).toContain('Devolvida por · em');
      const linha = pagina.locator('tbody tr').first();
      expect(await linha.innerText()).toContain('Coordenador fictício · 30/10/2026');
      expect(await linha.innerText()).not.toContain('Corrigir o período');
      expect(estado.leiturasMotivo).toEqual([]);
      await abrir.click();
      await titulo.waitFor();
      const faixa = pagina.locator('.faixa-devolucao');
      await faixa.waitFor();
      expect((await faixa.innerText()).replace(/\s+/g, ' ')).toContain(
        `Devolvida por Coordenador fictício em 30/10: ${estado.motivoDevolucao}`,
      );
      expect(await faixa.locator('b').count()).toBe(0);
      expect(estado.leiturasMotivo).toEqual(['analista']);
      await faixa.getByRole('button', { name: 'Ir para a etapa', exact: true }).click();
      await expect.poll(() => etapa(pagina, '2. Períodos').getAttribute('aria-selected')).toBe('true');
      // O motivo continua à vista em todas as etapas, sem nova leitura auditada.
      for (const rotulo of ['3. Revisar', '1. Dados', '2. Períodos']) {
        await etapa(pagina, rotulo).click();
        expect((await faixa.innerText()).replace(/\s+/g, ' ')).toContain(estado.motivoDevolucao);
      }
      expect(estado.leiturasMotivo).toEqual(['analista']);
      await pagina.getByLabel('Faltas em 2021', { exact: true }).fill('7');
      await pagina.getByLabel('Motivo da alteração').fill('Correção fictícia pedida na devolução');
      await pagina.getByRole('button', { name: 'Salvar alterações', exact: true }).click();
      await pagina.getByText('Tudo salvo', { exact: true }).waitFor();
      // Corrigida: a DTC deixa de ser devolvida, a faixa sai e o motivo não é lido de novo.
      await expect.poll(() => pagina.locator('.faixa-devolucao').count()).toBe(0);
      expect(gravacoesDe(estado)).toEqual([`PATCH dtc/${documentoId}`]);
      expect(estado.gravacoes[0].corpo).toMatchObject({ revisao: 3, motivo: 'Correção fictícia pedida na devolução' });
      expect(estado.leiturasMotivo).toEqual(['analista']);

      // Fora da aba Devolvidas (rascunho sem devolução) ou para quem não é o autor, a tela não pede o motivo.
      estado.papel = 'coordenador';
      await pagina.goto(`${endereco}#/dtcs/rascunhos`);
      await pagina.reload();
      await pagina.getByRole('button', { name: `Abrir DTC_IPAM de ${nome}` }).click();
      await titulo.waitFor();
      await pagina.locator('.painel-previa iframe').first().waitFor();
      expect(await pagina.locator('.faixa-devolucao').count()).toBe(0);
      expect(estado.leiturasMotivo).toEqual(['analista']);
      expect(estado.erros).toEqual([]);
    } finally {
      await pagina.close({ runBeforeUnload: false });
    }
  });

  it('só a divergência de revisão vira "alterada em outra aba"; os demais 409 da gravação mostram a mensagem da API', async () => {
    const pagina = await navegador.newPage({ viewport: { width: 1366, height: 768 } });
    const estado = novoEstado([documentoSintetico('DTC_IPAM', conteudoSintetico('DTC_IPAM'))]);
    await simularApiDtc(pagina, estado);
    const recusas: string[] = [];
    await pagina.route(/\/api\/v1\/dtc(\/[0-9a-f-]{36})?$/, async (rota) => {
      const metodo = rota.request().method();
      const recusa = recusas.shift();
      if ((metodo !== 'POST' && metodo !== 'PATCH') || !recusa) return rota.fallback();
      return rota.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ detail: recusa }) });
    });
    const alertaConflito = pagina.getByRole('alert').filter({ hasText: 'alterada em outra aba' });
    const ocupada = 'A fonte está sendo atualizada. Aguarde e tente salvar novamente.';
    try {
      // DTC nova: o POST recusado porque a fonte está ocupada. A DTC ainda não existe; basta tentar de novo.
      await pagina.goto(`${endereco}#/servidor/${pessoaId}?vinculo=${vinculoId}`);
      await pagina.locator('.faixa-ficha').getByRole('button', { name: 'Nova DTC', exact: true }).click();
      await pagina.getByRole('button', { name: 'Nova DTC IPAM', exact: true }).click();
      await pagina.getByRole('button', { name: 'Próximo: Períodos', exact: true }).click();
      await pagina.getByLabel('Início do 1º período', { exact: true }).fill('2021-01-01');
      await pagina.getByLabel('Fim do 1º período', { exact: true }).fill('2021-12-31');
      await pagina.getByRole('button', { name: 'Próximo: Revisar', exact: true }).click();
      await pagina.locator('.painel-previa iframe').waitFor();
      await pagina.getByRole('checkbox', { name: 'Conferi a prévia com os documentos', exact: true }).check();
      recusas.push(ocupada);
      await pagina.getByRole('button', { name: 'Salvar rascunho', exact: true }).click();
      await pagina.getByRole('alert').filter({ hasText: ocupada }).waitFor();
      expect(await alertaConflito.count()).toBe(0);
      expect(await pagina.getByRole('button', { name: 'Recarregar a DTC', exact: true }).count()).toBe(0);
      await pagina.getByRole('button', { name: 'Salvar rascunho', exact: true }).click();
      await pagina.getByText('Tudo salvo', { exact: true }).waitFor();
      expect(gravacoesDe(estado)).toEqual(['POST dtc']);

      // DTC salva: regra antiga ("Crie uma cópia") e fonte ocupada não são edição concorrente; nada manda recarregar.
      await pagina.goto(`${endereco}#/dtcs/${documentoId}`);
      await pagina.reload();
      await pagina.getByLabel('Nome completo', { exact: true }).fill('Nome com recusa fictícia');
      await pagina.getByLabel('Motivo da alteração').fill('Motivo fictício');
      for (const recusa of ['A versão de regra deste rascunho não é a vigente. Crie uma cópia.', ocupada]) {
        recusas.push(recusa);
        await pagina.getByRole('button', { name: 'Salvar alterações', exact: true }).click();
        await pagina.getByRole('alert').filter({ hasText: recusa }).waitFor();
        expect(await alertaConflito.count()).toBe(0);
        expect(await pagina.getByRole('button', { name: 'Recarregar a DTC', exact: true }).count()).toBe(0);
        expect(await pagina.getByLabel('Nome completo', { exact: true }).inputValue()).toBe('Nome com recusa fictícia');
      }
      // A divergência de revisão continua avisada como edição concorrente, com "Recarregar a DTC".
      recusas.push('O rascunho foi alterado ou atingiu o limite de revisões; reabra-o antes de continuar.');
      await pagina.getByRole('button', { name: 'Salvar alterações', exact: true }).click();
      await alertaConflito.waitFor();
      await alertaConflito.getByRole('button', { name: 'Recarregar a DTC', exact: true }).waitFor();
      expect(estado.erros).toEqual([]);
    } finally {
      await pagina.close({ runBeforeUnload: false });
    }
  });

  it('na DTC nova salva, a edição concorrente também oferece "Recarregar a DTC", que abre a revisão atual', async () => {
    const pagina = await navegador.newPage({ viewport: { width: 1366, height: 768 } });
    const estado = novoEstado();
    await simularApiDtc(pagina, estado);
    try {
      await pagina.goto(`${endereco}#/servidor/${pessoaId}?vinculo=${vinculoId}`);
      await pagina.locator('.faixa-ficha').getByRole('button', { name: 'Nova DTC', exact: true }).click();
      await pagina.getByRole('button', { name: 'Nova DTC IPAM', exact: true }).click();
      await pagina.getByRole('button', { name: 'Próximo: Períodos', exact: true }).click();
      await pagina.getByLabel('Início do 1º período', { exact: true }).fill('2021-01-01');
      await pagina.getByLabel('Fim do 1º período', { exact: true }).fill('2021-12-31');
      await pagina.getByRole('button', { name: 'Próximo: Revisar', exact: true }).click();
      await pagina.locator('.painel-previa iframe').waitFor();
      await pagina.getByRole('checkbox', { name: 'Conferi a prévia com os documentos', exact: true }).check();
      await pagina.getByRole('button', { name: 'Salvar rascunho', exact: true }).click();
      await pagina.getByText('Tudo salvo', { exact: true }).waitFor();
      expect(hash(pagina)).toBe(`#/dtcs/${novoId}?etapa=revisar`);
      // Outra aba grava antes: a revisão gravada passa a 2.
      estado.documentos = estado.documentos.map((item) =>
        documentoSintetico(
          item.tipo,
          { ...item.conteudo, ajustesCadastro: { nome: 'Nome gravado em outra aba' } },
          2,
          null,
          item.id,
        ),
      );
      await etapa(pagina, '2. Períodos').click();
      await pagina.getByLabel('Faltas em 2021', { exact: true }).fill('4');
      await pagina.getByLabel('Motivo da alteração').fill('Motivo fictício');
      await pagina.getByRole('button', { name: 'Salvar alterações', exact: true }).click();
      const alerta = pagina.getByRole('alert').filter({ hasText: 'alterada em outra aba' });
      await alerta.waitFor();
      pagina.once('dialog', (dialogo) => void dialogo.accept());
      await alerta.getByRole('button', { name: 'Recarregar a DTC', exact: true }).click();
      const titulo = pagina.getByRole('heading', {
        name: `${ROTULOS_DTC.DTC_IPAM} — Nome gravado em outra aba`,
        exact: true,
      });
      await titulo.waitFor();
      await expect.poll(() => titulo.evaluate((elemento) => elemento === document.activeElement)).toBe(true);
      expect(await pagina.getByLabel('Faltas em 2021', { exact: true }).inputValue()).toBe('0');
      expect(estado.erros).toEqual([]);
    } finally {
      await pagina.close({ runBeforeUnload: false });
    }
  });

  it('o 409 de revisão nos gestos da etapa Revisar avisa a edição concorrente e não segue para a ação', async () => {
    const pagina = await navegador.newPage({ viewport: { width: 1366, height: 768 } });
    const estado = novoEstado([documentoSintetico('DTC_IPAM', conteudoSintetico('DTC_IPAM'))]);
    await simularApiDtc(pagina, estado);
    const alerta = pagina.getByRole('alert').filter({ hasText: 'alterada em outra aba' });
    const conferi = pagina.getByRole('checkbox', { name: 'Conferi a prévia com os documentos', exact: true });
    /** Outra aba grava uma revisão nova, sem esta tela saber. */
    const outraAbaGrava = () => {
      estado.documentos = estado.documentos.map((item) =>
        documentoSintetico(item.tipo, item.conteudo, item.revisao + 1, null, item.id),
      );
    };
    const abrirRevisar = async () => {
      await pagina.goto(`${endereco}#/dtcs/${documentoId}?etapa=revisar`);
      await pagina.reload();
      await pagina.getByRole('heading', { name: '3. Revisar', exact: true }).waitFor();
      await pagina.locator('.painel-previa iframe').waitFor();
    };
    try {
      // (1) Gesto com alteração e revisão vencida: a gravação recebe 409 e a conferência não é pedida.
      await abrirRevisar();
      outraAbaGrava();
      await etapa(pagina, '2. Períodos').click();
      await pagina.getByLabel('Faltas em 2021', { exact: true }).fill('9');
      await pagina.getByLabel('Motivo da alteração').fill('Motivo fictício');
      await etapa(pagina, '3. Revisar').click();
      await conferi.check();
      await pagina.getByRole('button', { name: 'Salvar e conferir', exact: true }).click();
      await alerta.waitFor();
      await alerta.getByRole('button', { name: 'Recarregar a DTC', exact: true }).waitFor();
      expect(gravacoesDe(estado)).toEqual([`PATCH dtc/${documentoId}`]);

      // (2) Sem alteração nesta aba: a revisão mudou em outra aba antes de "Conferir" (verificação da prévia).
      estado.gravacoes = [];
      await abrirRevisar();
      outraAbaGrava();
      await conferi.check();
      await pagina.getByRole('button', { name: 'Conferir', exact: true }).click();
      await alerta.waitFor();
      await alerta.getByRole('button', { name: 'Recarregar a DTC', exact: true }).waitFor();
      expect(estado.gravacoes).toEqual([]);

      // (3) Sem alteração nesta aba: o encaminhamento recebe o 409 de revisão da API.
      await abrirRevisar();
      outraAbaGrava();
      await pagina.getByLabel('Coordenador destinatário').selectOption(coordenadorId);
      await conferi.check();
      await pagina.getByRole('button', { name: 'Enviar para conferência', exact: true }).click();
      await alerta.waitFor();
      await alerta.getByRole('button', { name: 'Recarregar a DTC', exact: true }).waitFor();
      expect(gravacoesDe(estado)).toEqual([`POST dtc/${documentoId}/encaminhar`]);
      expect(estado.documentos[0].encaminhamento).toBeNull();
      expect(estado.erros).toEqual([]);
    } finally {
      await pagina.close({ runBeforeUnload: false });
    }
  });

  it('"Enviar para conferência" exige o coordenador mesmo com a prévia conferida', async () => {
    const pagina = await navegador.newPage({ viewport: { width: 1366, height: 768 } });
    const estado = novoEstado([documentoSintetico('DTC_IPAM', conteudoSintetico('DTC_IPAM'))]);
    await simularApiDtc(pagina, estado);
    try {
      await pagina.goto(`${endereco}#/dtcs/${documentoId}?etapa=revisar`);
      await pagina.getByLabel('Coordenador destinatário').waitFor();
      await pagina.locator('.painel-previa iframe').waitFor();
      const enviar = pagina.getByRole('button', { name: 'Enviar para conferência', exact: true });
      // Marcada a prévia e sem coordenador: o botão continua bloqueado, com o motivo ao lado.
      await pagina.getByRole('checkbox', { name: 'Conferi a prévia com os documentos', exact: true }).check();
      expect(await enviar.isDisabled()).toBe(true);
      const descricao = await enviar.getAttribute('aria-describedby');
      expect(await pagina.locator(`[id="${descricao}"]`).innerText()).toBe('Escolha o coordenador que vai conferir.');
      await pagina.getByLabel('Coordenador destinatário').selectOption(coordenadorId);
      await expect.poll(() => enviar.isDisabled()).toBe(false);
      expect(estado.gravacoes).toEqual([]);
      expect(estado.erros).toEqual([]);
    } finally {
      await pagina.close({ runBeforeUnload: false });
    }
  });

  it('a etapa Dados mantém os campos durante a gravação e, depois de encaminhar, mostra os ajustes gravados', async () => {
    const pagina = await navegador.newPage({ viewport: { width: 1366, height: 768 } });
    const estado = novoEstado([documentoSintetico('DTC_COMISSIONADO', conteudoSintetico('DTC_COMISSIONADO'))]);
    await simularApiDtc(pagina, estado);
    let liberar: () => void = () => {};
    let segurar = false;
    await pagina.route(/\/api\/v1\/dtc\/[0-9a-f-]{36}$/, async (rota) => {
      if (rota.request().method() === 'PATCH' && segurar)
        await new Promise<void>((resolve) => {
          liberar = resolve;
        });
      return rota.fallback();
    });
    try {
      await pagina.goto(`${endereco}#/dtcs/${documentoId}`);
      const campo = pagina.getByLabel('Nome completo', { exact: true });
      await campo.fill('Nome ajustado antes do encaminhamento');
      await pagina.getByLabel('Motivo da alteração').fill('Motivo fictício');
      segurar = true;
      await campo.focus();
      await pagina.keyboard.press('Control+s');
      await pagina.getByRole('button', { name: 'Salvando...', exact: true }).waitFor();
      // Durante a gravação, o formulário fica (bloqueado), sem trocar pela lista somente leitura.
      expect(await campo.count()).toBe(1);
      expect(await pagina.locator('[role="tabpanel"]:not([hidden]) dl.dados-servidor').count()).toBe(0);
      segurar = false;
      liberar();
      await pagina.getByText('Tudo salvo', { exact: true }).waitFor();
      expect(await campo.count()).toBe(1);
      // Encaminhar com um novo ajuste: a etapa Dados, agora só leitura, mostra o nome gravado, como a prévia.
      await campo.fill('Nome ajustado e encaminhado');
      await pagina.getByLabel('Motivo da alteração').fill('Outro motivo fictício');
      await etapa(pagina, '4. Revisar').click();
      await pagina.getByLabel('Coordenador destinatário').selectOption(coordenadorId);
      await pagina.getByRole('checkbox', { name: 'Conferi a prévia com os documentos', exact: true }).check();
      await pagina.getByRole('button', { name: 'Salvar e encaminhar', exact: true }).click();
      await pagina.getByText('DTC encaminhada a Coordenadora Fictícia para conferência.', { exact: false }).waitFor();
      await etapa(pagina, '1. Dados').click();
      const dados = pagina.locator('[role="tabpanel"]:not([hidden]) dl.dados-servidor');
      await dados.waitFor();
      expect(await dados.innerText()).toContain('Nome ajustado e encaminhado');
      expect(await pagina.getByText('Carregando dados do servidor', { exact: false }).count()).toBe(0);
      expect(estado.erros).toEqual([]);
    } finally {
      await pagina.close({ runBeforeUnload: false });
    }
  });

  it('na etapa Revisar e na grade, o mesmo limite aparece uma vez (FR-022)', async () => {
    const pagina = await navegador.newPage({ viewport: { width: 1366, height: 768 } });
    const conteudo = conteudoSintetico('DTC_COMISSIONADO');
    const segundo = {
      ...conteudo.periodos[0],
      inicio: '2022-01-01',
      fim: '2023-12-31',
      anos: [2022, 2023].map((ano) => ({ ...conteudo.periodos[0].anos[0], ano })),
    };
    const estado = novoEstado([
      documentoSintetico('DTC_COMISSIONADO', { ...conteudo, periodos: [conteudo.periodos[0], segundo] }),
    ]);
    await simularApiDtc(pagina, estado);
    const contar = async (texto: string) => (await pagina.locator('main').innerText()).split(texto).length - 1;
    try {
      await pagina.goto(`${endereco}#/dtcs/${documentoId}?etapa=revisar`);
      await pagina.getByRole('heading', { name: '4. Revisar', exact: true }).waitFor();
      await pagina.locator('.dados-servidor.totais-dtc').waitFor();
      // O cabeçalho já diz "Totais inferidos": a lista do cálculo não repete o perfil inferido.
      expect(await contar('Totais inferidos')).toBe(1);
      expect(await contar('O perfil de cálculo deste documento é inferido')).toBe(0);
      // Quatro anos com incorporação: o aviso das incorporações provisórias aparece uma vez.
      expect(await contar('Incorporações anuais informadas na DTC são provisórias')).toBe(1);
      await etapa(pagina, '2. Períodos').click();
      await pagina.getByRole('region', { name: 'Grade do 2º período', exact: true }).waitFor();
      expect(await contar('Incorporações (PB, PV e Licença-prêmio) provisórias')).toBe(1);
      expect(estado.erros).toEqual([]);
    } finally {
      await pagina.close({ runBeforeUnload: false });
    }
  });
});
