// API fictícia dos objetivos (d) e (e) (fluxos-cliques-dtc.test.ts): ficha, lista de DTCs, criação, alteração,
// prévia e conferência da DTC. Gravações e motivos digitados são contados no objeto da simulação.
import type { Page, Route } from 'playwright';
import type { ConteudoDtc, DocumentoDtc, TipoDtc } from '@sisdoc/contratos';
import { dtcFicticia, motivoDevolucao } from './cliques-dtc-dados.js';
import { coordenador, cpf, csrf, pessoas, situacao, vinculos } from './cliques-massa.js';
import { consultaReferenciaValida } from './consulta-referencia';
import { respostaDoInicio, rotaDoInicio } from './inicio-simulado';
import { semCampos } from './objetos.js';

export type SimulacaoDtc = { motivos: number; gravacoes: string[]; erros: string[]; nativos: string[] };

export function novaSimulacaoDtc(): SimulacaoDtc {
  return { motivos: 0, gravacoes: [], erros: [], nativos: [] };
}

/** Estado vivo da API fictícia: a DTC atual (criada ou alterada nos cliques) e se ela está devolvida. */
type EstadoCliques = { sim: SimulacaoDtc; atual: DocumentoDtc | null; devolvida: boolean };

/** Resposta da API fictícia: o status e o corpo que vai em JSON ao `rota.fulfill`. */
type Resposta = { status: number; corpo: unknown };

const ok = (corpo: unknown, status = 200): Resposta => ({ status, corpo });

/** Pendências do Início: a DTC devolvida aparece em "devolvidas a mim" enquanto não é alterada. */
function pendencias({ atual, devolvida }: EstadoCliques): unknown {
  const zero = { DOF: 0, DTC: 0, unicoDocumentoId: null, tiposDtc: [] };
  return {
    meusRascunhos: zero,
    devolvidasAMim: devolvida && atual ? { DOF: 0, DTC: 1, unicoDocumentoId: atual.id, tiposDtc: ['DTC_IPAM'] } : zero,
    encaminhadasPorMim: zero,
    aguardandoMinhaConferencia: null,
    prontasParaEmitir: zero,
    prontasComDadosAlterados: zero,
    modeloAprovado: { DOF: true, DTC_IPAM: true, DTC_COMISSIONADO: true, DTC_INSS: true },
  };
}

/** Sessão do analista fictício, notificações, pendências, Início e situação da sincronização. */
function respostaDaSessao(caminho: string, estado: EstadoCliques): Resposta | null {
  if (caminho === 'auth/me') {
    return ok({
      usuario: {
        id: '44444444-4444-4444-8444-444444444444',
        matricula: 'ANALISTA-FICTICIO',
        nome: 'Analista fictício',
        papel: 'analista',
        trocaSenhaObrigatoria: false,
      },
      csrf,
    });
  }
  if (caminho === 'notificacoes/declaracoes') return ok({ encaminhados: 0, retornos: estado.devolvida ? 1 : 0 });
  if (caminho === 'pendencias') return ok(pendencias(estado));
  if (rotaDoInicio(`/api/v1/${caminho}`)) return ok(respostaDoInicio(`/api/v1/${caminho}`));
  if (caminho === 'sincronizacao/situacao') return ok(situacao);
  return null;
}

/** Ficha da servidora fictícia 1, com um vínculo estatutário ativo. */
function fichaDaServidora(): unknown {
  const vinculo = {
    id: vinculos[0],
    numeroVinculo: 1,
    situacao: 'ATIVO',
    categoria: null,
    regimeJuridico: 'ESTATUTARIO',
    tipoVinculo: null,
    cargo: 'Cargo fictício',
    classe: null,
    nivel: null,
    referencia: 'UNICA',
    setor: 'Setor fictício',
    orgao: 'Órgão fictício',
    unidadeExercicio: null,
    turno: null,
    jornadaSemanal: 40,
    admissao: '2005-03-01',
    desligamento: null,
  };
  return {
    pessoa: { id: pessoas[0], nome: 'Servidora fictícia 1', cpf },
    matriculas: [{ matricula: '15-1', matricula2: null, vinculos: [vinculo] }],
    dependentes: [],
    totalVinculos: 1,
    totalHistoricoFuncional: 0,
  };
}

/** Referências da servidora fictícia 1: o cadastro do vínculo, sem registros. */
function referenciasDaServidora(): unknown {
  const cadastro = {
    nome: 'Servidora fictícia 1',
    cpf,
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
    admissao: '2005-03-01',
    desligamento: null,
  };
  return {
    pessoaId: pessoas[0],
    vinculoId: vinculos[0],
    revisaoPessoa: '1',
    revisaoVinculo: '1',
    cadastro,
    pessoa: { Nome: 'Servidora fictícia 1' },
    registros: [],
    proximoCursor: null,
  };
}

/** Ficha, referências (conferindo a consulta) e coordenadores para o encaminhamento. */
function respostaDaServidora(url: URL, caminho: string, sim: SimulacaoDtc): Resposta | null {
  if (caminho === `servidores/${pessoas[0]}/ficha`) return ok(fichaDaServidora());
  if (caminho === `servidores/${pessoas[0]}/referencias`) {
    if (!consultaReferenciaValida(url.toString())) sim.erros.push(`consulta inválida: ${url.search}`);
    return ok(referenciasDaServidora());
  }
  if (caminho === 'documentos/coordenadores') {
    return ok({
      itens: [{ id: coordenador, nome: 'Coordenadora fictícia', matricula: 'COORD-1' }],
      proximoCursor: null,
    });
  }
  return null;
}

/** Item da lista para a DTC atual, na aba em que ela está (rascunhos ou devolvidas). */
function itemDaLista(atual: DocumentoDtc, aba: string | null, devolvida: boolean): unknown {
  return {
    id: atual.id,
    pessoaId: atual.pessoaId,
    vinculoId: atual.vinculoId,
    tipo: atual.tipo,
    nome: atual.nome,
    matricula: atual.matricula,
    numeroVinculo: 1,
    autorNome: atual.autorNome,
    situacao: aba,
    revisao: atual.revisao,
    atualizadoEm: atual.atualizadoEm,
    somenteLeitura: false,
    acoes: { editar: true, conferir: true, devolver: false, emitir: true, retirarEncaminhamento: false },
    encaminhamento: null,
    devolucao: devolvida
      ? { devolvidoPorNome: 'Coordenadora fictícia', devolvidoEm: '2026-01-02T12:00:00.000Z' }
      : null,
    conferencia: null,
    emissao: null,
  };
}

/** Lista de DTCs: a DTC atual só aparece no grupo DTC e na aba em que está. */
function listaDeDtcs(url: URL, { atual, devolvida }: EstadoCliques): unknown {
  const aba = url.searchParams.get('aba');
  const itens =
    atual && url.searchParams.get('grupo') === 'DTC' && aba === (devolvida ? 'devolvidas' : 'rascunhos')
      ? [itemDaLista(atual, aba, devolvida)]
      : [];
  return {
    itens,
    total: itens.length,
    totalPaginas: itens.length ? 1 : 0,
    pagina: 1,
    contagens: {
      rascunhos: devolvida ? 0 : itens.length,
      encaminhadas: 0,
      devolvidas: devolvida ? itens.length : 0,
      conferidas: 0,
    },
  };
}

/** Fonte da prévia da DTC atual: a servidora fictícia 1, sem períodos IPAM. */
function fonteDaPrevia(atual: DocumentoDtc): unknown {
  return {
    documentoId: atual.id,
    revisao: atual.revisao,
    provaFonte: 'c'.repeat(64),
    consultadoEm: '2026-01-01T12:00:00.000Z',
    nome: atual.nome,
    matricula: '15-1',
    cpf,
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
    admissao: '2005-03-01',
    periodosIpam: [],
    numeroVinculo: 1,
    situacao: 'ATIVO',
  };
}

/** Criação e alteração (que tira a devolução) da DTC; null quando a rota não é de gravação da DTC atual. */
function gravacaoDaDtc(
  caminho: string,
  metodo: string,
  corpo: Record<string, unknown>,
  estado: EstadoCliques,
): Resposta | null {
  if (caminho === 'dtc' && metodo === 'POST') {
    const tipo = corpo.tipo;
    const conteudo = semCampos(corpo, ['tipo', 'pessoaId', 'vinculoId', 'confirmacaoDados']);
    estado.atual = dtcFicticia(conteudo as ConteudoDtc, 1, tipo as TipoDtc);
    return ok(estado.atual, 201);
  }
  if (estado.atual && caminho === `dtc/${estado.atual.id}` && metodo === 'PATCH') {
    const revisao = corpo.revisao;
    const conteudo = semCampos(corpo, ['revisao', 'motivo']);
    estado.atual = dtcFicticia(conteudo as ConteudoDtc, Number(revisao) + 1, estado.atual.tipo);
    estado.devolvida = false;
    return ok(estado.atual);
  }
  return null;
}

/** Prévia, último motivo de devolução e conferência da DTC atual. */
function leituraDaDtc(caminho: string, atual: DocumentoDtc | null): Resposta | null {
  if (atual && caminho === `dtc/${atual.id}/previa`) {
    return ok({ documento: atual, fonte: fonteDaPrevia(atual), fonteSelecionadaAlterada: null });
  }
  if (atual && caminho === `dtc/${atual.id}/ultima-devolucao`) {
    return ok({
      documentoId: atual.id,
      revisao: atual.revisao,
      devolucao: {
        devolvidoPorNome: 'Coordenadora fictícia',
        devolvidoEm: '2026-01-02T12:00:00.000Z',
        origem: 'encaminhada',
        motivo: motivoDevolucao,
      },
    });
  }
  if (atual && caminho === `dtc/${atual.id}/conferir`)
    return ok({ documentoId: atual.id, revisao: atual.revisao + 1, status: 'conferido' });
  return null;
}

/** Atende um pedido da API: conta gravações e motivos digitados e responde pela primeira rota que o reconhece. */
function atenderPedido(rota: Route, estado: EstadoCliques): Promise<void> {
  const req = rota.request();
  const url = new URL(req.url());
  const caminho = url.pathname.replace('/api/v1/', '');
  const corpo = req.method() === 'GET' ? {} : ((req.postDataJSON() ?? {}) as Record<string, unknown>);
  if (req.method() !== 'GET') estado.sim.gravacoes.push(`${req.method()} ${caminho}`);
  if (typeof corpo.motivo === 'string' && req.method() === 'PATCH') estado.sim.motivos += 1;
  const resposta =
    respostaDaSessao(caminho, estado) ??
    respostaDaServidora(url, caminho, estado.sim) ??
    (caminho === 'documentos/lista' ? ok(listaDeDtcs(url, estado)) : null) ??
    gravacaoDaDtc(caminho, req.method(), corpo, estado) ??
    leituraDaDtc(caminho, estado.atual);
  if (resposta)
    return rota.fulfill({
      status: resposta.status,
      contentType: 'application/json',
      body: JSON.stringify(resposta.corpo),
    });
  estado.sim.erros.push(`${req.method()} ${caminho}`);
  return rota.fulfill({ status: 404, contentType: 'application/json', body: '{"detail":"Rota fictícia ausente"}' });
}

/** Registra os ouvintes de erro e de diálogo nativo e a API fictícia; com `devolvidaInicial`, a DTC começa devolvida. */
export async function simularApiDtc(pagina: Page, sim: SimulacaoDtc, devolvidaInicial?: DocumentoDtc): Promise<void> {
  const estado: EstadoCliques = { sim, atual: devolvidaInicial ?? null, devolvida: Boolean(devolvidaInicial) };
  pagina.on('pageerror', (erro) => sim.erros.push(erro.message));
  pagina.on('dialog', (dialogo) => {
    sim.nativos.push(dialogo.message());
    void dialogo.dismiss();
  });
  await pagina.route('**/api/v1/**', async (rota) => atenderPedido(rota, estado));
}
