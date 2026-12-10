// API fictícia da DTC para as telas (page.route): estado compartilhado entre as abas do mesmo teste, as gravações
// na ordem e os seletores das etapas da DTC.
import type { ConteudoDtc, DocumentoDtc, TipoDtc } from '@sisdoc/contratos';
import type { Page } from 'playwright';
import { consultaReferenciaValida } from './consulta-referencia.js';
import { cpfSintetico } from './dados-sinteticos.js';
import { listaSintetica, type DevolucaoLista, type PapelTeste } from './dtc-lista-sintetica';
import {
  coordenadorId,
  cpfMascarado,
  csrf,
  documentoSintetico,
  fontePrevia,
  nome,
  novoId,
  pessoaId,
  referencias,
  situacaoSincronizacao,
  usuarioId,
  vinculoFicha,
  vinculoId,
} from './dtc-sintetica';
import { respostaDoInicio, rotaDoInicio } from './inicio-simulado';
import { semCampos } from './objetos';

/** Estado da API fictícia, compartilhado entre as abas do mesmo teste (edição concorrente). */
export type EstadoApi = {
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

export function novoEstado(documentos: DocumentoDtc[] = [], papel: PapelTeste = 'analista'): EstadoApi {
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
export async function simularApiDtc(pagina: Page, estado: EstadoApi) {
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
      const conteudo = semCampos(corpo, ['tipo', 'pessoaId', 'vinculoId', 'confirmacaoDados']);
      const criado = documentoSintetico(corpo.tipo as TipoDtc, conteudo as ConteudoDtc, 1, null, novoId);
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
      const conteudo = semCampos(corpo, ['revisao', 'motivo']);
      const atualizado = documentoSintetico(doc.tipo, conteudo as ConteudoDtc, Number(corpo.revisao) + 1, null, doc.id);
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

export const gravacoesDe = (estado: EstadoApi) => estado.gravacoes.map((item) => `${item.metodo} ${item.caminho}`);

export const etapas = (pagina: Page) => pagina.getByRole('tablist', { name: 'Etapas da DTC', exact: true });
export const etapa = (pagina: Page, rotulo: RegExp | string) => etapas(pagina).getByRole('tab', { name: rotulo });
export const hash = (pagina: Page) => new URL(pagina.url()).hash;
