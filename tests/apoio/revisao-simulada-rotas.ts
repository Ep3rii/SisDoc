// Respondedores de leitura da revisão simulada, um por assunto e na ordem da cadeia de if original (a checagem de
// CSRF vem antes das referências). Cada um devolve `{ resposta }` com a promessa da resposta, sem esperá-la: a
// falha ao entregar fica fora do try/catch da simulação, como antes; `undefined` passa a vez ao próximo.
import type { Request, Route } from 'playwright';
import { cpfSintetico } from './dados-sinteticos';
import { respostaDoInicio, rotaDoInicio } from './inicio-simulado';
import {
  achar,
  agora,
  coordenadorId,
  csrfRevisao,
  eu,
  fonte,
  grupoDe,
  item,
  NOMES_USUARIO,
  previaDtc,
  prova,
  provaRelatorio,
  rascunho,
  responder,
  visivel,
  type DocSimulado,
  type SimulacaoRevisao,
} from './revisao-simulada-respostas';

export type ContextoRevisao = {
  estado: SimulacaoRevisao;
  rota: Route;
  requisicao: Request;
  endereco: URL;
  metodo: string;
  caminho: string;
};
export type Tratado = { resposta: Promise<unknown> } | undefined;
export type Respondedor = (contexto: ContextoRevisao) => Tratado | Promise<Tratado>;

/** Documento endereçado por `documentos/:id[/acao]` ou `dtc/:id[/acao]`, se existir na simulação. */
export function documentoDaRota(estado: SimulacaoRevisao, caminho: string) {
  const [, base, id, acao] = /^(documentos|dtc)\/([0-9a-f-]{36})(?:\/(.+))?$/.exec(caminho) ?? [];
  const doc = id ? achar(estado, id) : undefined;
  return { base, doc, acao };
}

export function responderSessao({ estado, rota, caminho }: ContextoRevisao): Tratado {
  if (caminho !== 'auth/me') return undefined;
  return {
    resposta: responder(rota, 200, {
      usuario: {
        id: eu(estado),
        matricula: 'OPERADOR-FICTICIO',
        nome: NOMES_USUARIO[estado.papel],
        papel: estado.papel,
        trocaSenhaObrigatoria: false,
      },
      csrf: csrfRevisao,
    }),
  };
}

export function responderInicio({ estado, rota, caminho }: ContextoRevisao): Tratado {
  if (!rotaDoInicio(`/api/v1/${caminho}`)) return undefined;
  const base = respostaDoInicio(`/api/v1/${caminho}`) as Record<string, unknown>;
  if (caminho !== 'pendencias') return { resposta: responder(rota, 200, base) };
  return {
    resposta: responder(
      rota,
      200,
      estado.papel === 'admin'
        ? {
            ...base,
            meusRascunhos: null,
            devolvidasAMim: null,
            encaminhadasPorMim: null,
            aguardandoMinhaConferencia: null,
            prontasParaEmitir: null,
            prontasComDadosAlterados: null,
          }
        : {
            ...base,
            aguardandoMinhaConferencia:
              estado.papel === 'coordenador' ? { DOF: 0, DTC: 0, unicoDocumentoId: null, tiposDtc: [] } : null,
            ...estado.pendencias,
          },
    ),
  };
}

export function responderNotificacoesESincronizacao({ rota, caminho }: ContextoRevisao): Tratado {
  if (caminho === 'notificacoes/declaracoes') {
    return { resposta: responder(rota, 200, { encaminhados: 0, retornos: 0 }) };
  }
  if (caminho !== 'sincronizacao/situacao') return undefined;
  return {
    resposta: responder(rota, 200, {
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
    }),
  };
}

export function recusarSemCsrf({ rota, requisicao, metodo }: ContextoRevisao): Tratado {
  if (metodo === 'GET' || requisicao.headers()['x-csrf-token'] === csrfRevisao) return undefined;
  return { resposta: responder(rota, 403, { detail: 'CSRF inválido.' }) };
}

// Fatia 12: o assistente da DTC lê o cadastro de referência do vínculo (etapa Dados e prévia local) e, na etapa
// Revisar, os coordenadores ativos para "Enviar para conferência".
export function responderReferenciasECoordenadores({ rota, caminho }: ContextoRevisao): Tratado {
  if (caminho === 'servidores/11111111-1111-4111-8111-111111111111/referencias') {
    return {
      resposta: responder(rota, 200, {
        pessoaId: '11111111-1111-4111-8111-111111111111',
        vinculoId: '22222222-2222-4222-8222-222222222222',
        revisaoPessoa: '1',
        revisaoVinculo: '1',
        cadastro: {
          nome: 'Servidora Fictícia',
          cpf: cpfSintetico(950000011),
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
        },
        pessoa: { Nome: 'Servidora Fictícia' },
        registros: [],
        proximoCursor: null,
      }),
    };
  }
  if (caminho !== 'documentos/coordenadores') return undefined;
  return {
    resposta: responder(rota, 200, {
      itens: [{ id: coordenadorId, nome: 'Coordenadora Fictícia', matricula: 'COORD-FICTICIA' }],
      proximoCursor: null,
    }),
  };
}

export function responderLista(contexto: ContextoRevisao): Tratado | Promise<Tratado> {
  if (contexto.caminho !== 'documentos/lista') return undefined;
  return listaDeDocumentos(contexto);
}

/** Enquanto `segurarListas` estiver ligado, a consulta espera o teste liberar antes de responder. */
async function listaDeDocumentos({ estado, rota, endereco }: ContextoRevisao): Promise<Tratado> {
  if (estado.segurarListas) await new Promise<void>((resolve) => estado.liberarListas.push(resolve));
  const grupo = endereco.searchParams.get('grupo');
  const aba = endereco.searchParams.get('aba') ?? 'rascunhos';
  const tipo = endereco.searchParams.get('tipo');
  const todos = estado.docs.filter(
    (doc) => grupoDe(doc) === grupo && (!tipo || doc.tipo === tipo) && visivel(estado, doc),
  );
  const daAba = todos.filter((doc) => doc.situacao === aba).sort((a, b) => b.n - a.n);
  const paginaAtual = Number(endereco.searchParams.get('pagina') ?? 1);
  return {
    resposta: responder(rota, 200, {
      itens: daAba.slice((paginaAtual - 1) * 50, paginaAtual * 50).map((doc) => item(estado, doc)),
      contagens: Object.fromEntries(
        ['rascunhos', 'encaminhadas', 'devolvidas', 'conferidas'].map((s) => [
          s,
          todos.filter((doc) => doc.situacao === s).length,
        ]),
      ),
      total: daAba.length,
      totalPaginas: Math.ceil(daAba.length / 50),
      pagina: paginaAtual,
    }),
  };
}

/** Responde a prévia; a segurada só sai quando o teste a libera e fica marcada como entregue depois de chegar. */
function entregador(estado: SimulacaoRevisao, rota: Route, doc: DocSimulado) {
  const segurada = estado.segurarPrevia.has(doc.id);
  const segurar = async () => {
    if (!segurada) return;
    await new Promise<void>((resolve) => estado.liberarPrevia.set(doc.id, resolve));
  };
  return async (corpo: () => unknown) => {
    await segurar();
    await responder(rota, 200, corpo());
    if (segurada) estado.previasEntregues.add(doc.id);
  };
}

function preconferencia(requisicao: Request, doc: DocSimulado) {
  const validada = requisicao.headers()['x-sisdoc-fonte-dof'] === prova(doc);
  return {
    documentoId: doc.id,
    revisao: doc.revisao,
    verificadoEm: agora,
    status: 'nao_conferido',
    conferenciaDisponivel: true,
    fontePreviaValidada: validada,
    provaRelatorio: validada ? provaRelatorio(doc) : null,
    bloqueios: [],
    avisos: [{ codigo: 'regra_provisoria', mensagem: 'A regra de cálculo ainda é provisória.' }],
  };
}

/** GET de documento: rascunho, prévias (que o teste pode segurar) e pré-conferência. */
export function responderLeituraDeDocumento({ estado, rota, requisicao, metodo, caminho }: ContextoRevisao): Tratado {
  const { base, doc, acao } = documentoDaRota(estado, caminho);
  if (!base || !doc || metodo !== 'GET') return undefined;
  if (!visivel(estado, doc)) return { resposta: responder(rota, 404, { detail: 'Documento não encontrado.' }) };
  const entregar = entregador(estado, rota, doc);
  const conferida = doc.situacao === 'conferidas';
  if (base === 'documentos' && !acao && !conferida) return { resposta: responder(rota, 200, rascunho(doc)) };
  if (base === 'documentos' && acao === 'dados-previa' && !conferida) return { resposta: entregar(() => fonte(doc)) };
  if (base === 'documentos' && acao === 'preconferencia' && !conferida) {
    return { resposta: responder(rota, 200, preconferencia(requisicao, doc)) };
  }
  if (base === 'documentos' && acao === 'dados-previa-conferida' && conferida) {
    const r = rascunho(doc);
    return {
      resposta: entregar(() => ({
        documentoId: doc.id,
        revisao: doc.revisao,
        status: 'conferido',
        nome: doc.nome,
        matricula: doc.matricula,
        resultado: r.resultado,
        blocos: [],
        processo: '1234/2026',
        fonte: fonte(doc),
        fonteSelecionadaAlterada: doc.dadosMudaram,
      })),
    };
  }
  if (base === 'dtc' && acao === 'previa') return { resposta: entregar(() => previaDtc(doc)) };
  return undefined;
}
