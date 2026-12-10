// Abertura do Início com a API fictícia da auditoria visual (interface-inicio-*.test.ts): cada página registra as
// chamadas de cada rota, para os testes contarem releituras.
import type { BrowserContext, Page } from 'playwright';
import { simular, usuarioId } from '../visual/fixtures';
import type { PerfilVisual } from '../visual/tipos';
import type { PreviaWeb } from './previa-web.js';

export const viewport = { width: 1366, height: 768 };
export const CHAVE_RECENTES = `sisdoc:recentes:${usuarioId}`;

export const pendencias = (pagina: Page) => pagina.getByRole('region', { name: 'Minhas pendências', exact: true });
export const menu = (pagina: Page) => pagina.getByRole('navigation', { name: 'Navegação', exact: true });

/** Atalhos ligados ao navegador da prévia: abrir uma página e rodar um trecho num contexto próprio, fechado ao fim. */
export function prepararInicio(previa: PreviaWeb) {
  /** Abre uma página com a API fictícia e registra as chamadas de cada rota de interesse. */
  async function abrir(perfil: PerfilVisual, contexto?: BrowserContext) {
    const pagina = contexto ? await contexto.newPage() : await previa.navegador.newPage({ viewport });
    const mock = await simular(pagina, { perfil, estado: 'dados', viewport, zoom: 100 });
    const chamadas: string[] = [];
    pagina.on('request', (pedido) => {
      const url = new URL(pedido.url());
      if (url.pathname.startsWith('/api/v1/')) chamadas.push(`${url.pathname.replace('/api/v1/', '')}${url.search}`);
    });
    return {
      pagina,
      mock,
      chamadas,
      contar: (rota: string) => chamadas.filter((chamada) => chamada.split('?')[0] === rota).length,
    };
  }

  /** Contexto novo (armazenamento próprio) com a viewport do Início; fechado mesmo se o trecho falhar. */
  async function comContexto(trecho: (contexto: BrowserContext) => Promise<void>) {
    const contexto = await previa.navegador.newContext({ viewport });
    try {
      await trecho(contexto);
    } finally {
      await contexto.close();
    }
  }
  return { abrir, comContexto };
}
