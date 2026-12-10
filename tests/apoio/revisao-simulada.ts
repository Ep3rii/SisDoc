// Fatia 11 (T164-T166): API fictícia de vários documentos para a tela de revisão e a fila de emissão. Só dados
// fictícios; as ações por item seguem a matriz real (`perfilPermiteAcao`) e a mesma regra de linha da API
// (contracts/listas-documentos.md §1; contracts/permissoes-e-emissao.md §2).
import type { Page } from 'playwright';
import { responderAcaoDeDocumento, responderSituacaoDaEmissao } from './revisao-simulada-acoes';
import { analistaId, docId, responder, type DocSimulado, type SimulacaoRevisao } from './revisao-simulada-respostas';
import {
  recusarSemCsrf,
  responderInicio,
  responderLeituraDeDocumento,
  responderLista,
  responderNotificacoesESincronizacao,
  responderReferenciasECoordenadores,
  responderSessao,
  type ContextoRevisao,
  type Respondedor,
  type Tratado,
} from './revisao-simulada-rotas';

export {
  adminId,
  analistaId,
  coordenadorId,
  csrfRevisao,
  docId,
  NOMES_USUARIO,
  type DocSimulado,
  type EmissaoRegistrada,
  type SimulacaoRevisao,
  type SituacaoSimulada,
} from './revisao-simulada-respostas';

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

/** Na ordem da cadeia original: o primeiro que reconhece a requisição responde; sem nenhum, a rota é ausente. */
const RESPONDEDORES: Respondedor[] = [
  responderSessao,
  responderInicio,
  responderNotificacoesESincronizacao,
  recusarSemCsrf,
  responderReferenciasECoordenadores,
  responderLista,
  responderLeituraDeDocumento,
  responderAcaoDeDocumento,
  responderSituacaoDaEmissao,
];

/** Percorre os respondedores na ordem; só a lista pode esperar o teste antes de responder. */
async function primeiroQueResponde(contexto: ContextoRevisao): Promise<Tratado> {
  for (const responderRota of RESPONDEDORES) {
    const pendente = responderRota(contexto);
    const tratado = pendente instanceof Promise ? await pendente : pendente;
    if (tratado) return tratado;
  }
  return undefined;
}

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

  await pagina.route('**/api/v1/**', async (rota) => {
    try {
      const requisicao = rota.request();
      const endereco = new URL(requisicao.url());
      const metodo = requisicao.method();
      const caminho = endereco.pathname.replace('/api/v1/', '');
      if (metodo === 'GET') estado.leituras.push(caminho);
      const contexto = { estado, rota, requisicao, endereco, metodo, caminho };
      const tratado = await primeiroQueResponde(contexto);
      // A promessa da resposta volta sem ser esperada: falha ao entregar fica fora do try/catch, como antes.
      if (tratado) return tratado.resposta;
      estado.erros.push(`Rota fictícia ausente: ${metodo} ${caminho}`);
      return responder(rota, 404, { detail: 'Rota fictícia ausente.' });
    } catch (erro) {
      estado.erros.push(erro instanceof Error ? erro.message : String(erro));
      return responder(rota, 500, { detail: 'Falha na simulação.' });
    }
  });
  return estado;
}
