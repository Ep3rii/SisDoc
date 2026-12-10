import type { TipoDtc } from '@sisdoc/contratos';
import type { Page } from 'playwright';
import { pessoaId, quantidade } from './fixtures-documentos';
import {
  responderSessaoEInicio,
  responderServidores,
  type ContextoRota,
  type RespostaSimulada,
} from './fixtures-rotas';
import { responderAdministracao, responderDocumentos, responderEmissoes } from './fixtures-rotas-documentos';
import type { ConfiguracaoVisual } from './tipos';

export {
  agora,
  cadastro,
  csrf,
  documentoId,
  dof,
  dtc,
  encaminhamentoVisual,
  fonte,
  nomes,
  pessoaId,
  previaDtc,
  quantidade,
  usuarioId,
  uuid,
  vinculoId,
} from './fixtures-documentos';
export {
  acoesHistorico,
  acoesLista,
  auditoriaVisual,
  emissaoVisual,
  painelVisual,
  pendenciasVisual,
  recentesVisual,
} from './fixtures-paineis';

export type OpcoesFixture = {
  alvo?: RegExp;
  tipo?: TipoDtc;
  conferida?: boolean;
  encaminhada?: boolean;
  trocaSenha?: boolean;
  devolvida?: boolean;
  /** Fatia 9: uma emissão com exclusão pendente na lista do admin. */
  exclusaoEmAndamento?: boolean;
};

/** Na ordem da cadeia original de rotas: o primeiro respondedor que reconhece o caminho responde. */
const RESPONDEDORES = [
  responderSessaoEInicio,
  responderServidores,
  responderDocumentos,
  responderAdministracao,
  responderEmissoes,
];

function responderRota(contexto: ContextoRota): RespostaSimulada | undefined {
  for (const responder of RESPONDEDORES) {
    const resposta = responder(contexto);
    if (resposta) return resposta;
  }
  return undefined;
}

export async function simular(page: Page, config: ConfiguracaoVisual, opcoes: OpcoesFixture = {}) {
  const inesperadas: string[] = [];
  const liberar: Array<() => void> = [];
  const count = quantidade(config);
  const lista = (item: (i: number) => unknown, total = count) => Array.from({ length: total }, (_, i) => item(i));
  const quantidadeBusca = config.estado === 'vazio' && opcoes.alvo && !opcoes.alvo.test('servidores') ? 2 : count;
  const quantidadeVinculos =
    config.estado === 'vazio' && opcoes.alvo && !opcoes.alvo.test(`servidores/${pessoaId}/ficha`) ? 2 : count;
  const longo = config.estado === 'lista-longa';
  await page.route('**/api/v1/**', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const p = url.pathname.replace('/api/v1/', '');
    if (opcoes.alvo?.test(p) && (config.estado === 'carregando' || config.estado === 'erro')) {
      if (config.estado === 'carregando') await new Promise<void>((resolve) => liberar.push(resolve));
      if (page.isClosed()) return;
      return route.fulfill({
        status: 503,
        contentType: 'application/json',
        body: JSON.stringify({
          detail: 'Falha fictícia ao carregar dados. Tente novamente ou contate o administrador.',
        }),
      });
    }
    const metodo = req.method();
    const contexto = {
      p,
      url,
      metodo,
      config,
      opcoes,
      count,
      quantidadeBusca,
      quantidadeVinculos,
      longo,
      lista,
      inesperadas,
    };
    const resposta = responderRota(contexto);
    if (!resposta) {
      inesperadas.push(`${metodo} ${p}`);
      return route.fulfill({
        status: 501,
        contentType: 'application/json',
        body: JSON.stringify({ detail: `Rota não simulada: ${metodo} ${p}` }),
      });
    }
    return route.fulfill({ status: resposta.status, contentType: 'application/json', body: resposta.corpo });
  });
  return { inesperadas, liberar: () => liberar.forEach((fn) => fn()) };
}
