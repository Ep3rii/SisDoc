// API sintética de rascunhos montada sobre page.route: os tratadores são consultados na ordem da cadeia original
// (guardas de CSRF e de perfil no meio dela); a primeira que assume a rota responde.
import type { Page } from 'playwright';
import { afterEach, beforeEach, expect } from 'vitest';
import type { PreviaWeb } from './previa-web.js';
import { estadoInicial, PROXIMA, responder, type ContextoRota, type Simulacao } from './rascunhos-dados.js';
import {
  responderBuscaServidores,
  responderDocumentosServidor,
  responderEmissoes,
  responderFicha,
  responderHistorico,
  responderInicio,
  responderNotificacoes,
  responderReferencias,
  responderSessao,
  responderSincronizacao,
  responderUsuariosAdmin,
} from './rascunhos-rotas-consulta.js';
import {
  recusarPerfilSemRascunhos,
  recusarSemCsrf,
  responderCalculo,
  responderConferidos,
  responderCoordenadores,
  responderEncaminhados,
  responderListaDocumentos,
  responderRascunhosProprios,
} from './rascunhos-rotas-listas.js';
import {
  responderDadosPrevia,
  responderDadosPreviaConferida,
  responderDocumento,
  responderPreconferencia,
  responderUltimaDevolucao,
} from './rascunhos-rotas-previa.js';
import {
  conferirRascunho,
  confirmarInicio,
  devolverConferido,
  devolverRascunho,
  emitirDocumento,
  encaminharRascunho,
  recolherRascunho,
  responderEmissao,
} from './rascunhos-rotas-decisao.js';
import {
  copiarEmissao,
  criarRascunho,
  salvarBlocos,
  salvarCalculoLegado,
  salvarCompleto,
  salvarProcesso,
} from './rascunhos-rotas-gravacao.js';

const tratadores: Array<(contexto: ContextoRota) => Promise<unknown>> = [
  responderSessao,
  responderUsuariosAdmin,
  responderNotificacoes,
  responderHistorico,
  responderInicio,
  responderSincronizacao,
  responderBuscaServidores,
  responderEmissoes,
  responderDocumentosServidor,
  responderFicha,
  responderReferencias,
  recusarSemCsrf,
  responderCalculo,
  recusarPerfilSemRascunhos,
  responderCoordenadores,
  responderListaDocumentos,
  responderEncaminhados,
  responderConferidos,
  responderRascunhosProprios,
  criarRascunho,
  responderDocumento,
  responderUltimaDevolucao,
  responderDadosPrevia,
  responderDadosPreviaConferida,
  responderPreconferencia,
  conferirRascunho,
  devolverConferido,
  emitirDocumento,
  responderEmissao,
  confirmarInicio,
  encaminharRascunho,
  recolherRascunho,
  devolverRascunho,
  salvarBlocos,
  salvarProcesso,
  salvarCompleto,
  salvarCalculoLegado,
  copiarEmissao,
];

async function despachar(contexto: ContextoRota) {
  for (const tratar of tratadores) {
    if ((await tratar(contexto)) !== PROXIMA) return;
  }
  contexto.estado.erros.push(`Rota sintética não prevista: ${contexto.metodo} ${contexto.caminho}`);
  return responder(contexto.rota, 500, { detail: 'Rota sintética não prevista.' });
}

export async function simularApi(pagina: Page): Promise<Simulacao> {
  const estado = estadoInicial();
  await pagina.route('**/api/v1/**', async (rota) => {
    try {
      const requisicao = rota.request();
      const endereco = new URL(requisicao.url());
      return await despachar({
        rota,
        requisicao,
        endereco,
        metodo: requisicao.method(),
        caminho: endereco.pathname,
        estado,
      });
    } catch (erro) {
      estado.erros.push(erro instanceof Error ? erro.message : 'Erro inesperado na fixture.');
      return responder(rota, 500, { detail: 'Falha na fixture de teste.' });
    }
  });
  return estado;
}

export type TelaRascunhos = { pagina: Page; estado: Simulacao };

/**
 * Registra o beforeEach (página 1366x768 com a API sintética e o registro de erros da página) e o afterEach (solta as
 * respostas adiadas, fecha a página e exige nenhum erro). O objeto devolvido aponta para a página do teste corrente.
 */
export function prepararRascunhos(previa: PreviaWeb): TelaRascunhos {
  const tela = {} as TelaRascunhos;
  beforeEach(async () => {
    tela.pagina = await previa.navegador.newPage({ viewport: { width: 1366, height: 768 } });
    tela.estado = await simularApi(tela.pagina);
    tela.pagina.on('pageerror', (erro) => tela.estado.erros.push(erro.message));
  });
  afterEach(async () => {
    tela.estado.liberarPrevia?.();
    tela.estado.liberarPreconferencia?.();
    tela.estado.liberarEmissao?.();
    await tela.pagina.close({ runBeforeUnload: false });
    expect(tela.estado.erros).toEqual([]);
  });
  return tela;
}
