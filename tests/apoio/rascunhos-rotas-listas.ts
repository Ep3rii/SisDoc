// Guardas de CSRF e de perfil, cálculo, coordenadores e listas de documentos da API sintética de rascunhos.
// Cada tratador devolve PROXIMA quando a rota não é dele; a ordem da cadeia está em rascunhos-simulacao.ts.
import {
  pessoaId,
  vinculoId,
  coordenadorId,
  csrf,
  matricula,
  resultadoSintetico,
  resumo,
  responder,
  usuarioAtual,
  PROXIMA,
  type ContextoRota,
  type Simulacao,
} from './rascunhos-dados.js';
import { perfilPermiteAcao, solicitarCalculoDofSchema } from '@sisdoc/contratos';
/** Ações por item com a matriz real e a regra de linha da API (contracts/listas-documentos.md §1). */
export function acoesItem(estado: Simulacao, situacao: string) {
  const pode = (acao: Parameters<typeof perfilPermiteAcao>[1]) => perfilPermiteAcao(estado.papel, acao);
  const autor = estado.autorId === usuarioAtual(estado);
  const destinatario = estado.rascunho?.encaminhamento?.destinatarioId === usuarioAtual(estado);
  const coordenador = estado.papel === 'coordenador';
  return {
    editar: pode('editar_rascunho') && (situacao === 'rascunhos' || situacao === 'devolvidas'),
    conferir: pode('conferir') && situacao !== 'conferidas' && (autor || (coordenador && destinatario)),
    devolver:
      pode('receber_encaminhamento') &&
      ((situacao === 'encaminhadas' && destinatario && !autor) ||
        (situacao === 'conferidas' && (autor || destinatario))),
    emitir:
      pode('emitir') &&
      (situacao === 'conferidas'
        ? autor || destinatario
        : situacao === 'encaminhadas'
          ? destinatario && !autor
          : autor),
    retirarEncaminhamento: pode('editar_rascunho') && situacao === 'encaminhadas' && autor,
  };
}
/** Escrita sem o token CSRF é recusada antes das rotas de escrita. */
export async function recusarSemCsrf(contexto: ContextoRota) {
  const { rota, requisicao, metodo } = contexto;
  if (!(metodo !== 'GET' && requisicao.headers()['x-csrf-token'] !== csrf)) return PROXIMA;
  return responder(rota, 403, { detail: 'CSRF inválido na fixture.' });
}

export async function responderCalculo(contexto: ContextoRota) {
  const { rota, requisicao, metodo, caminho, estado } = contexto;
  if (!(caminho === '/api/v1/calculos' && metodo === 'POST')) return PROXIMA;
  if (!estado.admissao) return responder(rota, 400, { detail: 'Admissão ausente na fixture.' });
  return responder(
    rota,
    200,
    resultadoSintetico(solicitarCalculoDofSchema.parse(requisicao.postDataJSON()), estado.admissao),
  );
}

/** Perfil fora da matriz não chega às rotas de /documentos. */
export async function recusarPerfilSemRascunhos(contexto: ContextoRota) {
  const { rota, caminho, estado } = contexto;
  if (!(caminho.startsWith('/api/v1/documentos') && !['analista', 'coordenador', 'admin'].includes(estado.papel)))
    return PROXIMA;
  return responder(rota, 403, { detail: 'Perfil sem permissão para rascunhos.' });
}

export async function responderCoordenadores(contexto: ContextoRota) {
  const { rota, metodo, caminho } = contexto;
  if (!(caminho === '/api/v1/documentos/coordenadores' && metodo === 'GET')) return PROXIMA;
  return responder(rota, 200, {
    itens: [{ id: coordenadorId, nome: 'Coordenador Ficticio', matricula: 'COORD-FICTICIO' }],
    proximoCursor: null,
  });
}

/** Aba em que o rascunho simulado está: conferido, encaminhado, devolvido ou em rascunho. */
function situacaoDoRascunho(estado: Simulacao): string {
  if (estado.conferido) return 'conferidas';
  if (estado.rascunho?.encaminhamento) return 'encaminhadas';
  return estado.devolucao ? 'devolvidas' : 'rascunhos';
}

/** Rascunhos fictícios extras (estado.extras) para a paginação, sempre na aba de rascunhos. */
function extrasDaLista(estado: Simulacao) {
  return Array.from({ length: estado.extras }, (_, indice) => ({
    id: `aaaaaaaa-aaaa-4aaa-8aaa-${String(indice + 1).padStart(12, '0')}`,
    pessoaId,
    vinculoId,
    nome: `Pessoa fictícia ${String(indice + 1).padStart(2, '0')}`,
    matricula,
    revisao: 1,
    atualizadoEm: new Date(Date.UTC(2026, 0, 1, 12, indice)).toISOString(),
    tipo: 'DOF',
    numeroVinculo: 1,
    autorNome: 'Analista Ficticio',
    situacao: 'rascunhos',
    somenteLeitura: estado.papel === 'admin',
    acoes: {
      editar: perfilPermiteAcao(estado.papel, 'editar_rascunho'),
      conferir: false,
      devolver: false,
      emitir: false,
      retirarEncaminhamento: false,
    },
    encaminhamento: null,
    devolucao: null,
    conferencia: null,
    emissao: null,
  }));
}

// Campos da fatia 5 (contracts/listas-documentos.md §1): quem devolveu e quando, sem o motivo; destinatário;
// conferência literal; elegibilidade da emissão calculada na leitura.
function camposFatia5(estado: Simulacao, situacao: string) {
  const rascunho = estado.rascunho;
  return {
    encaminhamento: rascunho?.encaminhamento
      ? {
          destinatarioNome: rascunho.encaminhamento.destinatarioNome,
          encaminhadoEm: rascunho.encaminhamento.encaminhadoEm,
        }
      : null,
    devolucao:
      situacao === 'devolvidas' && estado.devolucao
        ? { devolvidoPorNome: estado.devolucao.coordenadorNome, devolvidoEm: estado.devolucao.devolvidoEm }
        : null,
    conferencia: estado.conferido
      ? {
          conferidoPorNome: estado.conferido.conferidoPorNome,
          conferidoEm: estado.conferido.conferidoEm,
          peloAutor:
            estado.conferido.conferidoPorNome === 'Operador Ficticio' && estado.autorId === usuarioAtual(estado),
        }
      : null,
    emissao:
      situacao !== 'conferidas' || !estado.conferido
        ? null
        : estado.conferido.revisaoFonte !== estado.revisaoFonte
          ? { elegivel: false, motivo: 'dados_mudaram' }
          : estado.modeloSemAprovacao
            ? { elegivel: false, motivo: 'modelo_sem_aprovacao' }
            : { elegivel: true, motivo: null },
  };
}

/** O rascunho simulado (quando visível ao usuário atual) e os extras, só no grupo DOF. */
function itensDoGrupoDof(endereco: URL, estado: Simulacao) {
  const rascunho = estado.rascunho;
  const situacao = situacaoDoRascunho(estado);
  const visivel =
    estado.papel === 'admin' ||
    estado.autorId === usuarioAtual(estado) ||
    (estado.papel === 'coordenador' &&
      (situacao === 'rascunhos' || rascunho?.encaminhamento?.destinatarioId === usuarioAtual(estado)));
  const extras = extrasDaLista(estado);
  if (endereco.searchParams.get('grupo') !== 'DOF') return [];
  return [
    ...(rascunho && visivel
      ? [
          {
            ...resumo(rascunho),
            tipo: 'DOF',
            numeroVinculo: 1,
            autorNome: 'Analista Ficticio',
            situacao,
            somenteLeitura:
              estado.papel === 'admin' || (situacao === 'encaminhadas' && estado.autorId !== usuarioAtual(estado)),
            acoes: acoesItem(estado, situacao),
            ...camposFatia5(estado, situacao),
          },
        ]
      : []),
    ...extras,
  ];
}

type ItemOrdenavel = {
  id: string;
  nome: string;
  matricula: string;
  autorNome: string;
  situacao: string;
  atualizadoEm: string;
};

/** Itens da aba pedida, na ordem e direção pedidas (atualização mais recente primeiro por padrão), com o id de desempate. */
function ordenarAba<T extends ItemOrdenavel>(todos: T[], endereco: URL): T[] {
  const aba = endereco.searchParams.get('aba') ?? 'rascunhos';
  const campos = {
    nome: 'nome',
    matricula: 'matricula',
    autor: 'autorNome',
    situacao: 'situacao',
    atualizadoEm: 'atualizadoEm',
  } as const;
  const criterio = endereco.searchParams.get('ordem');
  const campo =
    criterio === 'nome' || criterio === 'matricula' || criterio === 'autor' || criterio === 'situacao'
      ? campos[criterio]
      : 'atualizadoEm';
  return todos
    .filter((item) => item.situacao === aba)
    .sort(
      (a, b) =>
        (endereco.searchParams.get('direcao') === 'asc' ? 1 : -1) * a[campo].localeCompare(b[campo]) ||
        a.id.localeCompare(b.id),
    );
}

/** Lista paginada das abas de DOFs, com as ações por item da matriz real. */
export async function responderListaDocumentos(contexto: ContextoRota) {
  const { rota, endereco, metodo, caminho, estado } = contexto;
  if (!(caminho === '/api/v1/documentos/lista' && metodo === 'GET')) return PROXIMA;
  if (estado.falhaListagem) return responder(rota, 503, { detail: 'Falha sintética de listagem.' });
  const todos = itensDoGrupoDof(endereco, estado);
  const ordenados = ordenarAba(todos, endereco);
  const paginaAtual = Number(endereco.searchParams.get('pagina') ?? 1);
  return responder(rota, 200, {
    itens: ordenados.slice((paginaAtual - 1) * 50, paginaAtual * 50),
    contagens: Object.fromEntries(
      ['rascunhos', 'encaminhadas', 'devolvidas', 'conferidas'].map((aba) => [
        aba,
        todos.filter((item) => item.situacao === aba).length,
      ]),
    ),
    total: ordenados.length,
    totalPaginas: Math.ceil(ordenados.length / 50),
    pagina: paginaAtual,
  });
}

export async function responderEncaminhados(contexto: ContextoRota) {
  const { rota, metodo, caminho, estado } = contexto;
  if (!(caminho === '/api/v1/documentos/encaminhados' && metodo === 'GET')) return PROXIMA;
  if (estado.papel !== 'coordenador') return responder(rota, 403, { detail: 'Perfil sem permissão.' });
  const encaminhamento = estado.rascunho?.encaminhamento;
  const itens =
    estado.rascunho && !estado.conferido && encaminhamento?.destinatarioId === coordenadorId
      ? [
          {
            ...resumo(estado.rascunho),
            autorNome: 'Analista Ficticio',
            encaminhadoEm: encaminhamento.encaminhadoEm,
          },
        ]
      : [];
  return responder(rota, 200, { itens, proximoCursor: null });
}

export async function responderConferidos(contexto: ContextoRota) {
  const { rota, metodo, caminho, estado } = contexto;
  if (!(caminho === '/api/v1/documentos/conferidos' && metodo === 'GET')) return PROXIMA;
  const itens =
    estado.rascunho &&
    estado.conferido &&
    (estado.autorId === usuarioAtual(estado) || estado.rascunho.encaminhamento?.destinatarioId === usuarioAtual(estado))
      ? [
          {
            ...resumo(estado.rascunho),
            autorNome: 'Analista Ficticio',
            conferidoPorNome: estado.conferido.conferidoPorNome,
            conferidoEm: estado.conferido.conferidoEm,
            fonteSelecionadaAlterada: estado.conferido.revisaoFonte !== estado.revisaoFonte,
          },
        ]
      : [];
  return responder(rota, 200, { itens, proximoCursor: null });
}

export async function responderRascunhosProprios(contexto: ContextoRota) {
  const { rota, endereco, metodo, caminho, estado } = contexto;
  if (!(caminho === '/api/v1/documentos' && metodo === 'GET')) return PROXIMA;
  if (estado.falhaListagem) return responder(rota, 503, { detail: 'Falha sintética de listagem.' });
  const extras = Array.from({ length: estado.extras }, (_, indice) => ({
    id: `aaaaaaaa-aaaa-4aaa-8aaa-${String(indice + 1).padStart(12, '0')}`,
    pessoaId,
    vinculoId,
    nome: `Pessoa fictícia ${indice + 1}`,
    matricula,
    revisao: 1,
    atualizadoEm: '2026-01-01T12:00:00.000Z',
  }));
  const itens = [
    ...(estado.rascunho && !estado.conferido && estado.autorId === usuarioAtual(estado)
      ? [resumo(estado.rascunho)]
      : []),
    ...extras,
  ].sort((a, b) => a.id.localeCompare(b.id));
  const cursor = endereco.searchParams.get('cursor');
  const seguintes = itens.filter((item) => !cursor || item.id > cursor);
  const paginaAtual = seguintes.slice(0, 25);
  return responder(rota, 200, {
    itens: paginaAtual,
    proximoCursor: seguintes.length > 25 ? paginaAtual[24].id : null,
  });
}
