// Lista de DTCs simulada por aba, com as ações por item pela matriz real e a regra de linha da API
// (contracts/listas-documentos.md §1-§2).
import { perfilPermiteAcao, type DocumentoDtc } from '@sisdoc/contratos';
import { usuarioId } from './dtc-sintetica';

export type PapelTeste = 'analista' | 'coordenador' | 'admin';

/** Ações por item com a matriz real e a regra de linha da API (contracts/listas-documentos.md §1-§2). */
export function acoesDtc(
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

export type DevolucaoLista = { devolvidoPorNome: string; devolvidoEm: string };
export type EmissaoLista = {
  elegivel: boolean;
  motivo: 'dados_mudaram' | 'modelo_sem_aprovacao' | 'encaminhamento_aberto' | 'pendencias' | null;
};

type ExtrasLista = { devolucoes?: Map<string, DevolucaoLista>; emissoes?: Map<string, EmissaoLista> };
type SituacaoLista = 'conferidas' | 'encaminhadas' | 'devolvidas' | 'rascunhos';

/** Item da lista com as ações da matriz real, o encaminhamento, a devolução, a conferência e a emissão. */
function itemDaLista(
  item: DocumentoDtc,
  situacao: (item: DocumentoDtc) => SituacaoLista,
  { papel, autor, extras }: { papel: PapelTeste; autor: boolean; extras: ExtrasLista },
) {
  return {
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
  };
}

/**
 * Lista com os campos da fatia 5 (contracts/listas-documentos.md §1): quem devolveu e quando (sem o motivo),
 * a quem foi encaminhada, a conferência literal e a elegibilidade da emissão.
 */
export function listaSintetica(
  documentos: DocumentoDtc[],
  url: URL,
  papel: PapelTeste = 'analista',
  autor = true,
  extras: ExtrasLista = {},
) {
  const todos = documentos.filter(
    (item) => !url.searchParams.get('tipo') || item.tipo === url.searchParams.get('tipo'),
  );
  const aba = url.searchParams.get('aba') ?? 'rascunhos';
  const situacao = (item: DocumentoDtc): SituacaoLista =>
    item.status === 'conferido'
      ? 'conferidas'
      : item.encaminhamento
        ? 'encaminhadas'
        : extras.devolucoes?.has(item.id)
          ? 'devolvidas'
          : 'rascunhos';
  const itens = todos.filter((item) => situacao(item) === aba);
  return {
    itens: itens.map((item) => itemDaLista(item, situacao, { papel, autor, extras })),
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
