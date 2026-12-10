// Preparação da tela de revisão e da fila de emissão (interface-revisao-*.test.ts): página nova por teste, ouvintes
// de diálogo nativo e de erro, e os atalhos ligados à página corrente. Liberações adiadas da simulação são soltas no
// fim de cada teste, antes de fechar a página.
import type { Page } from 'playwright';
import { afterEach, beforeEach, expect } from 'vitest';
import type { Papel } from '@sisdoc/contratos';
import type { PreviaWeb } from './previa-web.js';
import { simularRevisao, type DocSimulado, type SimulacaoRevisao } from './revisao-simulada';

export type TelaRevisao = {
  pagina: Page;
  estado: SimulacaoRevisao | null;
  /** Confirmações nativas do navegador (window.confirm): nenhuma emissão pode usá-las (FR-031). */
  nativos: string[];
  errosPagina: string[];
};

/** Registra beforeEach/afterEach da tela de revisão e devolve o estado do teste corrente e os atalhos. */
export function prepararTelaRevisao(previa: PreviaWeb) {
  const tela = { estado: null, nativos: [], errosPagina: [] } as unknown as TelaRevisao;
  beforeEach(async () => {
    tela.pagina = await previa.navegador.newPage({ viewport: { width: 1366, height: 768 } });
    tela.estado = null;
    tela.nativos = [];
    tela.errosPagina = [];
    tela.pagina.on('dialog', (dialogo) => {
      tela.nativos.push(dialogo.message());
      void dialogo.dismiss();
    });
    tela.pagina.on('pageerror', (erro) => tela.errosPagina.push(erro.message));
  });
  afterEach(async () => {
    const estado = tela.estado;
    for (const liberar of estado?.liberarPrevia.values() ?? []) liberar();
    if (estado) {
      estado.segurarListas = false;
      for (const liberar of estado.liberarListas.splice(0)) liberar();
    }
    await tela.pagina.close({ runBeforeUnload: false });
    expect(estado?.erros ?? []).toEqual([]);
    expect(tela.errosPagina).toEqual([]);
  });

  async function abrir(papel: Papel, docs: DocSimulado[], hash: string, extra: Partial<SimulacaoRevisao> = {}) {
    const estado = await simularRevisao(tela.pagina, { papel, docs, ...extra });
    tela.estado = estado;
    await tela.pagina.goto(`${previa.endereco}${hash}`);
    return estado;
  }
  const painel = () => tela.pagina.getByRole('complementary', { name: 'Decisão', exact: true });
  const botao = (nome: string) => tela.pagina.getByRole('button', { name: nome, exact: true });
  const titulo = (texto: string | RegExp) => tela.pagina.getByRole('heading', { name: texto, level: 2 });
  /** Texto do motivo ligado ao botão por aria-describedby (FR-032). */
  async function motivoDe(nome: string) {
    const id = await botao(nome).getAttribute('aria-describedby');
    return id ? tela.pagina.locator(`[id="${id}"]`).innerText() : null;
  }
  return { tela, abrir, painel, botao, titulo, motivoDe };
}
