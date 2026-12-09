// Fatia 11 (T164-T166): API fictícia de vários documentos para a tela de revisão e a fila de emissão. Só dados
// fictícios; as ações por item seguem a matriz real (`perfilPermiteAcao`) e a mesma regra de linha da API
// (contracts/listas-documentos.md §1; contracts/permissoes-e-emissao.md §2).
import { perfilPermiteAcao, type Papel, type TipoDtc } from '@sisdoc/contratos';
import type { Page, Route } from 'playwright';
import { dof as dofVisual, fonte as fonteVisual, previaDtc as previaDtcVisual } from '../visual/fixtures';
import type { ConfiguracaoVisual } from '../visual/tipos';
import { respostaDoInicio, rotaDoInicio } from './inicio-simulado';
import { cpfSintetico } from './dados-sinteticos';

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
const agora = '2026-12-02T12:00:00.000Z';

/** Identificador fictício do documento `n` (1, 2, 3...). */
export const docId = (n: number) => `dddddddd-dddd-4ddd-8ddd-${String(n).padStart(12, '0')}`;
const emissaoId = (n: number) => `eeeeeeee-eeee-4eee-8eee-${String(n).padStart(12, '0')}`;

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

/** Documento fictício com padrões de uma DOF conferida pelo coordenador. */
export function documento(n: number, dados: Partial<DocSimulado> = {}): DocSimulado {
  return {
    id: docId(n),
    n,
    tipo: 'DOF',
    nome: `Servidora Fictícia ${String(n).padStart(2, '0')}`,
    matricula: `MT-${n}`,
    revisao: 3,
    situacao: 'conferidas',
    autorId: analistaId,
    destinatarioId: null,
    conferidoPorNome: 'Coordenadora Fictícia',
    dadosMudaram: false,
    modeloSemAprovacao: false,
    pdf: 'concluido',
    ...dados,
  };
}

async function responder(rota: Route, status: number, corpo: unknown) {
  await rota.fulfill({ status, contentType: 'application/json', body: JSON.stringify(corpo) });
}

const grupoDe = (doc: DocSimulado) => (doc.tipo === 'DOF' ? 'DOF' : 'DTC');
const prova = (doc: DocSimulado) => (doc.n * 1000 + doc.revisao).toString(16).padStart(64, '0');
const provaRelatorio = (doc: DocSimulado) => (doc.n * 7000 + doc.revisao).toString(16).padStart(64, '0');

export async function simularRevisao(
  pagina: Page,
  inicial: Partial<SimulacaoRevisao> & { docs: DocSimulado[] },
): Promise<SimulacaoRevisao> {
  const estado: SimulacaoRevisao = {
    papel: 'coordenador',
    erros: [],
    emissoes: [],
    conferencias: [],
    devolucoes: [],
    pendencias: {},
    segurarPrevia: new Set(),
    liberarPrevia: new Map(),
    emitidoPorOutro: new Set(),
    falharRede: new Set(),
    leituras: [],
    previasEntregues: new Set(),
    segurarListas: false,
    liberarListas: [],
    fonteOcupada: new Set(),
    falharRedeDevolucao: new Set(),
    ...inicial,
  };
  const eu = () => ID_USUARIO[estado.papel];
  const pode = (acao: Parameters<typeof perfilPermiteAcao>[1]) => perfilPermiteAcao(estado.papel, acao);
  const visivel = (doc: DocSimulado) =>
    doc.situacao !== 'emitida' &&
    (estado.papel === 'admin' ||
      doc.autorId === eu() ||
      doc.destinatarioId === eu() ||
      (estado.papel === 'coordenador' && (doc.situacao === 'conferidas' || doc.situacao === 'rascunhos')));
  const acoes = (doc: DocSimulado) => {
    const autor = doc.autorId === eu();
    const destinatario = doc.destinatarioId === eu();
    const s = doc.situacao;
    return {
      editar: pode('editar_rascunho') && (s === 'rascunhos' || s === 'devolvidas'),
      conferir: pode('conferir') && s !== 'conferidas' && (s === 'encaminhadas' ? destinatario : autor),
      devolver:
        pode('receber_encaminhamento') &&
        ((s === 'encaminhadas' && destinatario && !autor) ||
          (s === 'conferidas' && (autor || destinatario || estado.papel === 'coordenador'))),
      emitir:
        pode('emitir') &&
        (s === 'conferidas'
          ? autor || destinatario || estado.papel === 'coordenador'
          : s === 'encaminhadas'
            ? destinatario && !autor
            : autor),
      retirarEncaminhamento: pode('editar_rascunho') && s === 'encaminhadas' && autor,
    };
  };
  const item = (doc: DocSimulado) => ({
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
    somenteLeitura: estado.papel === 'admin' || (doc.situacao === 'encaminhadas' && doc.autorId !== eu()),
    acoes: acoes(doc),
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
  const rascunho = (doc: DocSimulado) => {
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
  const fonte = (doc: DocSimulado) => ({
    ...fonteVisual(configVisual),
    documentoId: doc.id,
    revisao: doc.revisao,
    nome: doc.nome,
    matricula: doc.matricula,
    provaFonte: prova(doc),
    consultadoEm: agora,
  });
  const previaDtc = (doc: DocSimulado) => {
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
  const situacaoEmissao = (doc: DocSimulado, conferencia: 'coordenador' | 'sem_conferencia' = 'coordenador') => ({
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
  const achar = (id: string) => estado.docs.find((doc) => doc.id === id);

  await pagina.route('**/api/v1/**', async (rota) => {
    try {
      const requisicao = rota.request();
      const endereco = new URL(requisicao.url());
      const metodo = requisicao.method();
      const caminho = endereco.pathname.replace('/api/v1/', '');
      if (metodo === 'GET') estado.leituras.push(caminho);
      if (caminho === 'auth/me') {
        return responder(rota, 200, {
          usuario: {
            id: eu(),
            matricula: 'OPERADOR-FICTICIO',
            nome: NOMES_USUARIO[estado.papel],
            papel: estado.papel,
            trocaSenhaObrigatoria: false,
          },
          csrf: csrfRevisao,
        });
      }
      if (rotaDoInicio(`/api/v1/${caminho}`)) {
        const base = respostaDoInicio(`/api/v1/${caminho}`) as Record<string, unknown>;
        if (caminho !== 'pendencias') return responder(rota, 200, base);
        return responder(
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
        );
      }
      if (caminho === 'notificacoes/declaracoes') return responder(rota, 200, { encaminhados: 0, retornos: 0 });
      if (caminho === 'sincronizacao/situacao') {
        return responder(rota, 200, {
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
        });
      }
      if (metodo !== 'GET' && requisicao.headers()['x-csrf-token'] !== csrfRevisao)
        return responder(rota, 403, { detail: 'CSRF inválido.' });
      // Fatia 12: o assistente da DTC lê o cadastro de referência do vínculo (etapa Dados e prévia local) e, na etapa
      // Revisar, os coordenadores ativos para "Enviar para conferência".
      if (caminho === 'servidores/11111111-1111-4111-8111-111111111111/referencias') {
        return responder(rota, 200, {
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
        });
      }
      if (caminho === 'documentos/coordenadores') {
        return responder(rota, 200, {
          itens: [{ id: coordenadorId, nome: 'Coordenadora Fictícia', matricula: 'COORD-FICTICIA' }],
          proximoCursor: null,
        });
      }
      if (caminho === 'documentos/lista') {
        if (estado.segurarListas) await new Promise<void>((resolve) => estado.liberarListas.push(resolve));
        const grupo = endereco.searchParams.get('grupo');
        const aba = endereco.searchParams.get('aba') ?? 'rascunhos';
        const tipo = endereco.searchParams.get('tipo');
        const todos = estado.docs.filter(
          (doc) => grupoDe(doc) === grupo && (!tipo || doc.tipo === tipo) && visivel(doc),
        );
        const daAba = todos.filter((doc) => doc.situacao === aba).sort((a, b) => b.n - a.n);
        const paginaAtual = Number(endereco.searchParams.get('pagina') ?? 1);
        return responder(rota, 200, {
          itens: daAba.slice((paginaAtual - 1) * 50, paginaAtual * 50).map(item),
          contagens: Object.fromEntries(
            ['rascunhos', 'encaminhadas', 'devolvidas', 'conferidas'].map((s) => [
              s,
              todos.filter((doc) => doc.situacao === s).length,
            ]),
          ),
          total: daAba.length,
          totalPaginas: Math.ceil(daAba.length / 50),
          pagina: paginaAtual,
        });
      }
      const [, base, id, acao] = /^(documentos|dtc)\/([0-9a-f-]{36})(?:\/(.+))?$/.exec(caminho) ?? [];
      const doc = id ? achar(id) : undefined;
      if (base && doc && metodo === 'GET') {
        if (!visivel(doc)) return responder(rota, 404, { detail: 'Documento não encontrado.' });
        const segurada = estado.segurarPrevia.has(doc.id);
        const segurar = async () => {
          if (!segurada) return;
          await new Promise<void>((resolve) => estado.liberarPrevia.set(doc.id, resolve));
        };
        /** Responde a prévia; a segurada fica marcada como entregue depois de chegar ao navegador. */
        const entregar = async (corpo: () => unknown) => {
          await segurar();
          await responder(rota, 200, corpo());
          if (segurada) estado.previasEntregues.add(doc.id);
        };
        if (base === 'documentos' && !acao && doc.situacao !== 'conferidas') return responder(rota, 200, rascunho(doc));
        if (base === 'documentos' && acao === 'dados-previa' && doc.situacao !== 'conferidas')
          return entregar(() => fonte(doc));
        if (base === 'documentos' && acao === 'preconferencia' && doc.situacao !== 'conferidas') {
          const validada = requisicao.headers()['x-sisdoc-fonte-dof'] === prova(doc);
          return responder(rota, 200, {
            documentoId: doc.id,
            revisao: doc.revisao,
            verificadoEm: agora,
            status: 'nao_conferido',
            conferenciaDisponivel: true,
            fontePreviaValidada: validada,
            provaRelatorio: validada ? provaRelatorio(doc) : null,
            bloqueios: [],
            avisos: [{ codigo: 'regra_provisoria', mensagem: 'A regra de cálculo ainda é provisória.' }],
          });
        }
        if (base === 'documentos' && acao === 'dados-previa-conferida' && doc.situacao === 'conferidas') {
          const r = rascunho(doc);
          return entregar(() => ({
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
          }));
        }
        if (base === 'dtc' && acao === 'previa') return entregar(() => previaDtc(doc));
      }
      if (base && doc && metodo === 'POST') {
        const corpo = (requisicao.postDataJSON() ?? {}) as Record<string, unknown>;
        if (estado.papel === 'admin') return responder(rota, 403, { detail: 'Seu perfil não permite esta ação.' });
        if (acao === 'emitir') {
          if (estado.falharRede.has(doc.id)) {
            estado.falharRede.delete(doc.id);
            estado.emissoes.push({ id: doc.id, chave: requisicao.headers()['idempotency-key'] ?? '', corpo });
            return rota.abort('failed');
          }
          estado.emissoes.push({ id: doc.id, chave: requisicao.headers()['idempotency-key'] ?? '', corpo });
          if (estado.fonteOcupada.has(doc.id)) {
            estado.fonteOcupada.delete(doc.id);
            return responder(rota, 409, { detail: 'A fonte está sendo atualizada. Aguarde e tente emitir novamente.' });
          }
          if (estado.emitidoPorOutro.has(doc.id)) {
            doc.situacao = 'emitida';
            return responder(rota, 409, { detail: 'O documento já foi emitido ou mudou de situação.' });
          }
          if (doc.modeloSemAprovacao) {
            return responder(rota, 409, {
              detail: 'Emissão operacional bloqueada: regra/template provisórios ainda não aprovados.',
            });
          }
          if (corpo.revisao !== doc.revisao || corpo.provaFonte !== prova(doc))
            return responder(rota, 409, { detail: 'A revisão mudou.' });
          if (
            doc.situacao !== 'conferidas' &&
            (corpo.revisaoConfirmada !== true || (doc.tipo === 'DOF' && corpo.provaRelatorio !== provaRelatorio(doc)))
          ) {
            return responder(rota, 400, { detail: 'Revise a prévia e confirme antes de emitir.' });
          }
          const direta = doc.situacao !== 'conferidas';
          doc.situacao = 'emitida';
          return responder(rota, 200, situacaoEmissao(doc, direta ? 'sem_conferencia' : 'coordenador'));
        }
        if (acao === 'conferir') {
          estado.conferencias.push({ id: doc.id, corpo });
          if (
            corpo.revisao !== doc.revisao ||
            corpo.provaFonte !== prova(doc) ||
            (doc.tipo === 'DOF' && corpo.provaRelatorio !== provaRelatorio(doc))
          )
            return responder(rota, 409, { detail: 'A fonte mudou.' });
          doc.revisao += 1;
          doc.situacao = 'conferidas';
          doc.conferidoPorNome = NOMES_USUARIO[estado.papel];
          return responder(
            rota,
            base === 'dtc' ? 200 : 201,
            base === 'dtc'
              ? { documentoId: doc.id, revisao: doc.revisao, status: 'conferido' }
              : { documentoId: doc.id, revisao: doc.revisao, status: 'conferido', conferidoEm: agora },
          );
        }
        if (acao === 'devolver' || acao === 'devolver-conferido' || acao === 'devolver-encaminhamento') {
          if (corpo.revisao !== doc.revisao) return responder(rota, 409, { detail: 'A revisão mudou.' });
          if (estado.falharRedeDevolucao.has(doc.id)) {
            estado.falharRedeDevolucao.delete(doc.id);
            return rota.abort('failed');
          }
          estado.devolucoes.push({ id: doc.id, rota: acao, motivo: String(corpo.motivo) });
          doc.revisao += 1;
          doc.situacao = 'devolvidas';
          doc.destinatarioId = null;
          doc.conferidoPorNome = null;
          if (base === 'dtc' && acao === 'devolver-encaminhamento')
            return responder(rota, 200, { ...previaDtc(doc).documento, status: 'rascunho' });
          if (base === 'dtc')
            return responder(rota, 200, { documentoId: doc.id, revisao: doc.revisao, status: 'rascunho' });
          return responder(
            rota,
            201,
            acao === 'devolver'
              ? { documentoId: doc.id, revisao: doc.revisao, devolvidoEm: agora }
              : { documentoId: doc.id, revisao: doc.revisao, status: 'rascunho', devolvidoEm: agora },
          );
        }
      }
      const emissao = /^emissoes\/(eeeeeeee-[0-9a-f-]+)$/.exec(caminho);
      if (emissao && metodo === 'GET') {
        const emitido = estado.docs.find((doc) => emissaoId(doc.n) === emissao[1]);
        if (emitido) return responder(rota, 200, situacaoEmissao(emitido));
      }
      estado.erros.push(`Rota fictícia ausente: ${metodo} ${caminho}`);
      return responder(rota, 404, { detail: 'Rota fictícia ausente.' });
    } catch (erro) {
      estado.erros.push(erro instanceof Error ? erro.message : String(erro));
      return responder(rota, 500, { detail: 'Falha na simulação.' });
    }
  });
  return estado;
}
