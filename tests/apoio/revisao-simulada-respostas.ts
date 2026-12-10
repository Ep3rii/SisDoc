// Montadores das respostas da revisão simulada (fatia 11). Recebem o objeto `estado` vivo, nunca uma cópia: os
// testes trocam papel e documentos no meio do teste e cada requisição precisa ver a mudança.
import { perfilPermiteAcao, type Papel, type TipoDtc } from '@sisdoc/contratos';
import type { Route } from 'playwright';
import { dof as dofVisual, fonte as fonteVisual, previaDtc as previaDtcVisual } from '../visual/fixtures';
import type { ConfiguracaoVisual } from '../visual/tipos';

export const csrfRevisao = 'a'.repeat(43);
export const analistaId = '3aaaaaaa-3333-4333-8333-333333333333';
export const coordenadorId = '5aaaaaaa-5555-4555-8555-555555555555';
export const adminId = '6aaaaaaa-6666-4666-8666-666666666666';
export const NOMES_USUARIO: Record<Papel, string> = {
  analista: 'Analista Fictícia',
  coordenador: 'Coordenadora Fictícia',
  admin: 'Administrador Fictício',
};
const ID_USUARIO: Record<Papel, string> = { analista: analistaId, coordenador: coordenadorId, admin: adminId };
const configVisual: ConfiguracaoVisual = {
  perfil: 'analista',
  estado: 'dados',
  viewport: { width: 1366, height: 768 },
  zoom: 100,
};
export const agora = '2026-12-02T12:00:00.000Z';

/** Identificador fictício do documento `n` (1, 2, 3...). */
export const docId = (n: number) => `dddddddd-dddd-4ddd-8ddd-${String(n).padStart(12, '0')}`;
export const emissaoId = (n: number) => `eeeeeeee-eeee-4eee-8eee-${String(n).padStart(12, '0')}`;

export type SituacaoSimulada = 'rascunhos' | 'encaminhadas' | 'devolvidas' | 'conferidas' | 'emitida';
export type DocSimulado = {
  id: string;
  n: number;
  tipo: 'DOF' | TipoDtc;
  nome: string;
  matricula: string;
  revisao: number;
  situacao: SituacaoSimulada;
  autorId: string;
  destinatarioId: string | null;
  conferidoPorNome: string | null;
  dadosMudaram: boolean;
  modeloSemAprovacao: boolean;
  pdf: 'concluido' | 'falhou' | 'pendente';
};

export type EmissaoRegistrada = { id: string; chave: string; corpo: Record<string, unknown> };
export type SimulacaoRevisao = {
  papel: Papel;
  docs: DocSimulado[];
  erros: string[];
  emissoes: EmissaoRegistrada[];
  conferencias: Array<{ id: string; corpo: Record<string, unknown> }>;
  devolucoes: Array<{ id: string; rota: string; motivo: string }>;
  /** Pendências do Início além dos zeros (cartões da fatia 8). */
  pendencias: Record<string, unknown>;
  /** Respostas atrasadas de prévia: id → promessa liberada pelo teste. */
  segurarPrevia: Set<string>;
  liberarPrevia: Map<string, () => void>;
  /** Prévias seguradas já entregues ao navegador depois de liberadas (sinal determinístico para o teste). */
  previasEntregues: Set<string>;
  /** Enquanto `true`, as consultas de documentos/lista esperam `liberarListas` (procura pelo endereço em andamento). */
  segurarListas: boolean;
  liberarListas: Array<() => void>;
  /** Próxima emissão do documento recebe a recusa temporária "A fonte está sendo atualizada" (409). */
  fonteOcupada: Set<string>;
  /** Próxima devolução do documento cai a conexão. */
  falharRedeDevolucao: Set<string>;
  /** Próxima emissão do documento responde 409 (outro operador emitiu antes). */
  emitidoPorOutro: Set<string>;
  /** Próxima emissão do documento cai a conexão (a chave deve ser repetida na nova tentativa). */
  falharRede: Set<string>;
  /** Chamadas GET por caminho, para provar o que foi consultado. */
  leituras: string[];
};

export async function responder(rota: Route, status: number, corpo: unknown) {
  await rota.fulfill({ status, contentType: 'application/json', body: JSON.stringify(corpo) });
}

export const grupoDe = (doc: DocSimulado) => (doc.tipo === 'DOF' ? 'DOF' : 'DTC');
export const prova = (doc: DocSimulado) => (doc.n * 1000 + doc.revisao).toString(16).padStart(64, '0');
export const provaRelatorio = (doc: DocSimulado) => (doc.n * 7000 + doc.revisao).toString(16).padStart(64, '0');

/** Identificador do usuário do papel atual, lido do estado a cada chamada. */
export const eu = (estado: SimulacaoRevisao) => ID_USUARIO[estado.papel];
const pode = (estado: SimulacaoRevisao, acao: Parameters<typeof perfilPermiteAcao>[1]) =>
  perfilPermiteAcao(estado.papel, acao);
export const visivel = (estado: SimulacaoRevisao, doc: DocSimulado) =>
  doc.situacao !== 'emitida' &&
  (estado.papel === 'admin' ||
    doc.autorId === eu(estado) ||
    doc.destinatarioId === eu(estado) ||
    (estado.papel === 'coordenador' && (doc.situacao === 'conferidas' || doc.situacao === 'rascunhos')));

const acoes = (estado: SimulacaoRevisao, doc: DocSimulado) => {
  const autor = doc.autorId === eu(estado);
  const destinatario = doc.destinatarioId === eu(estado);
  const s = doc.situacao;
  return {
    editar: pode(estado, 'editar_rascunho') && (s === 'rascunhos' || s === 'devolvidas'),
    conferir: pode(estado, 'conferir') && s !== 'conferidas' && (s === 'encaminhadas' ? destinatario : autor),
    devolver:
      pode(estado, 'receber_encaminhamento') &&
      ((s === 'encaminhadas' && destinatario && !autor) ||
        (s === 'conferidas' && (autor || destinatario || estado.papel === 'coordenador'))),
    emitir:
      pode(estado, 'emitir') &&
      (s === 'conferidas'
        ? autor || destinatario || estado.papel === 'coordenador'
        : s === 'encaminhadas'
          ? destinatario && !autor
          : autor),
    retirarEncaminhamento: pode(estado, 'editar_rascunho') && s === 'encaminhadas' && autor,
  };
};
export const item = (estado: SimulacaoRevisao, doc: DocSimulado) => ({
  id: doc.id,
  pessoaId: '11111111-1111-4111-8111-111111111111',
  vinculoId: '22222222-2222-4222-8222-222222222222',
  tipo: doc.tipo,
  nome: doc.nome,
  matricula: doc.matricula,
  numeroVinculo: 1,
  autorNome: NOMES_USUARIO[doc.autorId === coordenadorId ? 'coordenador' : 'analista'],
  situacao: doc.situacao,
  revisao: doc.revisao,
  atualizadoEm: new Date(Date.UTC(2026, 11, 2, 12, doc.n)).toISOString(),
  somenteLeitura: estado.papel === 'admin' || (doc.situacao === 'encaminhadas' && doc.autorId !== eu(estado)),
  acoes: acoes(estado, doc),
  encaminhamento:
    doc.destinatarioId && doc.situacao === 'encaminhadas'
      ? { destinatarioNome: NOMES_USUARIO.coordenador, encaminhadoEm: '2026-12-01T13:00:00.000Z' }
      : null,
  devolucao: null,
  conferencia:
    doc.situacao === 'conferidas' && doc.conferidoPorNome
      ? { conferidoPorNome: doc.conferidoPorNome, conferidoEm: '2026-12-01T15:00:00.000Z', peloAutor: false }
      : null,
  emissao:
    doc.situacao !== 'conferidas'
      ? null
      : doc.dadosMudaram
        ? { elegivel: false, motivo: 'dados_mudaram' }
        : doc.modeloSemAprovacao
          ? { elegivel: false, motivo: 'modelo_sem_aprovacao' }
          : { elegivel: true, motivo: null },
});
export const rascunho = (doc: DocSimulado) => {
  const base = dofVisual(configVisual);
  return {
    ...base,
    id: doc.id,
    nome: doc.nome,
    matricula: doc.matricula,
    revisao: doc.revisao,
    encaminhamento:
      doc.destinatarioId && doc.situacao === 'encaminhadas'
        ? {
            destinatarioId: doc.destinatarioId,
            destinatarioNome: NOMES_USUARIO.coordenador,
            destinatarioDisponivel: true,
            encaminhadoEm: '2026-12-01T13:00:00.000Z',
          }
        : null,
  };
};
export const fonte = (doc: DocSimulado) => ({
  ...fonteVisual(configVisual),
  documentoId: doc.id,
  revisao: doc.revisao,
  nome: doc.nome,
  matricula: doc.matricula,
  provaFonte: prova(doc),
  consultadoEm: agora,
});
export const previaDtc = (doc: DocSimulado) => {
  const base = previaDtcVisual(
    configVisual,
    doc.tipo as TipoDtc,
    doc.situacao === 'conferidas',
    doc.situacao === 'encaminhadas',
  );
  return {
    documento: {
      ...base.documento,
      id: doc.id,
      nome: doc.nome,
      matricula: doc.matricula,
      revisao: doc.revisao,
      autorNome: NOMES_USUARIO.analista,
      conferidoPorNome: doc.situacao === 'conferidas' ? doc.conferidoPorNome : null,
      encaminhamento:
        doc.situacao === 'encaminhadas' && doc.destinatarioId
          ? {
              destinatarioId: doc.destinatarioId,
              destinatarioNome: NOMES_USUARIO.coordenador,
              destinatarioDisponivel: true,
              encaminhadoEm: '2026-12-01T13:00:00.000Z',
            }
          : null,
    },
    fonte: {
      ...base.fonte,
      documentoId: doc.id,
      revisao: doc.revisao,
      nome: doc.nome,
      matricula: doc.matricula,
      provaFonte: prova(doc),
    },
    fonteSelecionadaAlterada: doc.situacao === 'conferidas' ? doc.dadosMudaram : null,
  };
};
export const situacaoEmissao = (
  estado: SimulacaoRevisao,
  doc: DocSimulado,
  conferencia: 'coordenador' | 'sem_conferencia' = 'coordenador',
) => ({
  emissaoId: emissaoId(doc.n),
  documentoId: doc.id,
  tipo: doc.tipo,
  numero: `N° ${doc.n}P/2026`,
  emitidoEm: agora,
  emitidoPorNome: NOMES_USUARIO[estado.papel],
  status: 'emitido',
  canceladoEm: null,
  pdf: {
    status: doc.pdf,
    tentativas: doc.pdf === 'falhou' ? 1 : doc.pdf === 'concluido' ? 1 : 0,
    erro: doc.pdf === 'falhou' ? 'Falha fictícia na geração.' : null,
    disponivel: doc.pdf === 'concluido',
  },
  autorNome: NOMES_USUARIO.analista,
  conferencia,
  conferidoPorNome: conferencia === 'coordenador' ? (doc.conferidoPorNome ?? NOMES_USUARIO.coordenador) : null,
  conferidoEm: conferencia === 'coordenador' ? '2026-12-01T15:00:00.000Z' : null,
});
export const achar = (estado: SimulacaoRevisao, id: string) => estado.docs.find((doc) => doc.id === id);
