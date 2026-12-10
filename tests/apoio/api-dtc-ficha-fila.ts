// Rotas simuladas de dois testes da DTC em tela única: a ficha com dois vínculos (busca, faixa e aba Documentos) e a
// fila de emissão das DTCs conferidas, com a falha de rede, a recusa por modelo sem aprovação e a fonte alterada.
import type { DocumentoDtc } from '@sisdoc/contratos';
import type { Page, Request, Route } from 'playwright';
import { consultaReferenciaValida } from './consulta-referencia.js';
import { cpfSintetico } from './dados-sinteticos.js';
import { listaSintetica } from './dtc-lista-sintetica';
import {
  conteudoSintetico,
  cpfMascarado,
  csrf,
  documentoId,
  documentoSintetico,
  fontePrevia,
  nome,
  pessoaId,
  referencias,
  situacaoSincronizacao,
  usuarioId,
  vinculoFicha,
  vinculoId,
} from './dtc-sintetica';
import { respostaDoInicio, rotaDoInicio } from './inicio-simulado';

export type OpcoesFicha = { papel: 'analista' | 'admin'; paginaExtra: boolean };

/** Ficha com dois vínculos; a busca pode ter próxima página (opcoes.paginaExtra) e o papel muda no teste. */
export async function simularApiFichaDoisVinculos(
  pagina: Page,
  { erros, leituras, opcoes }: { erros: string[]; leituras: string[]; opcoes: OpcoesFicha },
): Promise<void> {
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
          papel: opcoes.papel,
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
        proximoCursor: opcoes.paginaExtra && !url.searchParams.has('cursor') ? segundo.id : null,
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
}

type EstadoFila = {
  documentos: DocumentoDtc[];
  ids: string[];
  fontePorDocumento: Map<string, boolean | null>;
  tentativas: Map<string, number>;
  chamadas: Array<{ id: string; chave: string; corpo: Record<string, unknown> }>;
};

const naoEncontrado = (rota: Route) =>
  rota.fulfill({
    status: 404,
    contentType: 'application/json',
    body: '{"detail":"Documento não encontrado"}',
  });

/** Respostas da fila que não dependem do documento; null quando a rota é de um documento ou inesperada. */
function respostaComumDaFila(url: URL, documentos: DocumentoDtc[]): { resposta: unknown } | null {
  if (url.pathname === '/api/v1/auth/me') {
    return {
      resposta: {
        usuario: {
          id: usuarioId,
          matricula: 'COORD-FICTICIO',
          nome: 'Coordenador fictício',
          papel: 'coordenador',
          trocaSenhaObrigatoria: false,
        },
        csrf,
      },
    };
  }
  if (url.pathname === '/api/v1/notificacoes/declaracoes') return { resposta: { encaminhados: 0, retornos: 0 } };
  if (rotaDoInicio(url.pathname)) return { resposta: respostaDoInicio(url.pathname) };
  if (url.pathname === '/api/v1/sincronizacao/situacao') return { resposta: situacaoSincronizacao };
  if (url.pathname === '/api/v1/servidores') return { resposta: { itens: [], proximoCursor: null } };
  if (url.pathname === '/api/v1/documentos/lista') return { resposta: listaSintetica(documentos, url, 'coordenador') };
  return null;
}

/** Emissão na fila: a 2ª DTC falha na rede, depois é recusada (modelo sem aprovação); as demais emitem. */
async function responderEmissaoDaFila(rota: Route, requisicao: Request, id: string, estado: EstadoFila) {
  const { documentos, ids, tentativas, chamadas } = estado;
  const documento = documentos.find((item) => item.id === id);
  if (!documento) return naoEncontrado(rota);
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
  const resposta = {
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
  return rota.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(resposta) });
}

/** Fila de emissão com três DTCs IPAM conferidas; devolve as chamadas de emissão, na ordem. */
export async function simularApiFilaEmissao(pagina: Page, erros: string[]): Promise<EstadoFila['chamadas']> {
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
  const estado: EstadoFila = { documentos, ids, fontePorDocumento, tentativas, chamadas };
  await pagina.route('**/api/v1/**', async (rota) => {
    const requisicao = rota.request();
    const url = new URL(requisicao.url());
    const comum = respostaComumDaFila(url, documentos);
    if (comum)
      return rota.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(comum.resposta) });
    const previa = /^\/api\/v1\/dtc\/([^/]+)\/previa$/.exec(url.pathname);
    const emissao = /^\/api\/v1\/dtc\/([^/]+)\/emitir$/.exec(url.pathname);
    if (previa) {
      const documento = documentos.find((item) => item.id === previa[1]);
      if (!documento) return naoEncontrado(rota);
      const resposta = {
        documento,
        fonte: { ...fontePrevia(documento), matricula: documento.matricula },
        fonteSelecionadaAlterada: fontePorDocumento.get(documento.id),
      };
      return rota.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(resposta) });
    }
    if (emissao) return responderEmissaoDaFila(rota, requisicao, emissao[1], estado);
    erros.push(`${requisicao.method()} ${url.pathname}`);
    return rota.fulfill({ status: 404, contentType: 'application/json', body: '{"detail":"Rota inesperada"}' });
  });
  return chamadas;
}
