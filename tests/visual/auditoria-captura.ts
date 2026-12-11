// Captura de uma configuração (perfil, resolução, estado e zoom) de um cenário da auditoria visual: abre a tela com a
// API fictícia, confere a matriz de perfis, grava a captura, o Axe e as medidas, e compara com a baseline.
import fs from 'node:fs/promises';
import path from 'node:path';
import axe, { type AxeResults } from 'axe-core';
import type { Browser, Page } from 'playwright';
import { expect } from 'vitest';
import type { Cenario } from './cenarios';
import { simular } from './fixtures';
import { focosEncobertos, medirPagina, problemasDoRegistro, type Medidas } from './auditoria-medidas';
import type { Registro } from './auditoria-relatorio';
import type { ConfiguracaoVisual } from './tipos';

declare global {
  interface Window {
    axe: typeof axe;
  }
}

export const viewports = [
  { width: 1920, height: 1080 },
  { width: 1366, height: 768 },
  { width: 1280, height: 720 },
  { width: 1024, height: 768 },
];

/** O que a captura compartilha com as demais do mesmo describe (montado no beforeAll). */
export type AmbienteAuditoria = {
  navegador: Browser;
  endereco: string;
  raiz: string;
  fase: string;
  baseline: Registro[];
  registros: Registro[];
};

export function configuracoesDoCenario(cenario: Cenario): ConfiguracaoVisual[] {
  const configs: ConfiguracaoVisual[] = cenario.perfis.flatMap((perfil) =>
    (cenario.viewports ?? viewports).flatMap((viewport) =>
      cenario.estados.map((estado) => ({ perfil, viewport, estado, zoom: 100 })),
    ),
  );
  // Zoom priorizado nas seis telas mais usadas, em dados e 1366x768.
  const comZoom: ConfiguracaoVisual[] = cenario.zoom
    ? cenario.perfis.flatMap((perfil) =>
        [125, 150].map((zoom): ConfiguracaoVisual => ({ perfil, estado: 'dados', viewport: viewports[1], zoom })),
      )
    : [];
  return [...configs, ...comZoom];
}

/** Telas que nenhuma configuração pode mostrar e as ações que a matriz de perfis proíbe ao coordenador e ao admin. */
export async function verificarMatrizDePerfis(
  page: Page,
  config: ConfiguracaoVisual,
  cenario: Cenario,
  nome: string,
  fase: string,
) {
  expect(
    await page.getByText('O servidor retornou dados inválidos. Contate o administrador.', { exact: true }).count(),
  ).toBe(0);
  if (config.estado !== 'erro') expect(await page.locator('.conteudo > p[role="alert"]').count()).toBe(0);
  if (fase !== 'baseline' && cenario.id === 'importacao-cargas' && config.estado === 'erro') {
    expect(await page.getByRole('status').filter({ hasText: 'Carregando importações' }).count()).toBe(0);
    // A falha da lista não pode esconder a nova tentativa.
    expect(
      await page
        .getByRole('tabpanel')
        .filter({ visible: true })
        .getByRole('button', { name: 'Tentar de novo', exact: true })
        .isVisible(),
    ).toBe(true);
  }
  // Matriz real (R12; FR-035, SC-007): o coordenador não cancela emissão em nenhuma tela.
  if (config.perfil === 'coordenador') {
    expect(
      await page.getByRole('button', { name: /^Cancelar emissão/ }).count(),
      `Cancelar emissão visível ao coordenador em ${cenario.id} ${nome}`,
    ).toBe(0);
  }
  // Matriz da fatia 2 (FR-015a, SC-007): o admin não confere, não emite, não devolve nem encaminha em nenhuma tela.
  if (config.perfil === 'admin') {
    // "Conferir arquivo" é a conferência da importação (glossário: validar → conferir), não de documento.
    for (const acao of [
      /^Conferir(?! arquivo)/,
      /^Emitir/,
      /^Devolver/,
      /^Encaminhar/,
      /^Escolher coordenador/,
      /^Editar rascunho/,
      /^Enviar para conferência/,
      /^Retirar encaminhamento/,
      /^Revisar e emitir/,
      /^Revisei e autorizo/,
    ]) {
      // includeHidden: também nos painéis de aba ocultos, que continuam montados.
      expect(
        await page.getByRole('button', { name: acao, includeHidden: true }).count(),
        `${acao} visível ao admin em ${cenario.id} ${nome}`,
      ).toBe(0);
    }
    // Fatia 11: a seleção para a fila de emissão não aparece ao admin.
    expect(
      await page.getByRole('checkbox', { name: /^Selecionar/ }).count(),
      `Seleção da fila visível ao admin em ${cenario.id} ${nome}`,
    ).toBe(0);
  }
}

/** Fora da fase baseline: nada pior que a baseline, nem os critérios críticos. */
export function verificarContraBaseline(
  registro: Registro,
  baseline: Registro[],
  acessibilidade: AxeResults,
  medidas: Medidas,
  cenario: Cenario,
  nome: string,
) {
  const antes = baseline.find(
    (r) =>
      r.tela === registro.tela &&
      r.perfil === registro.perfil &&
      r.estado === registro.estado &&
      r.viewport === registro.viewport &&
      r.zoom === registro.zoom,
  );
  if (antes && !antes.erro)
    expect(
      registro.problemas.filter((p) => !antes.problemas.includes(p)),
      `Regressão em ${cenario.id} ${nome}`,
    ).toEqual([]);
  expect(registro.problemas, `Critérios críticos em ${cenario.id} ${nome}`).not.toContain('teclado:foco-encoberto');
  expect(registro.problemas, `Altura da prévia em ${cenario.id} ${nome}`).not.toContain('preview:altura-insuficiente');
  expect(registro.problemas).not.toContain('preview:altura-sem-limite');
  expect(acessibilidade.violations, `Axe em ${cenario.id} ${nome}`).toEqual([]);
  expect(medidas.fontesPequenas, `Fontes de interface em ${cenario.id} ${nome}`).toEqual([]);
  expect(registro.problemas).not.toContain('layout:overflow-horizontal');
  expect(registro.problemas).not.toContain('contraste:botao-desabilitado');
  expect(medidas.primarios, `Ações primárias em ${cenario.id} ${nome}`).toBeLessThanOrEqual(1);
  expect(medidas.acoesVermelhas, `Vermelho fora de erro/exclusão em ${cenario.id} ${nome}`).toEqual([]);
  expect(medidas.datasIso, `Datas apresentadas em ${cenario.id} ${nome}`).toEqual([]);
}

/** Nome da captura (perfil, resolução, estado e zoom) e o registro dela, ainda sem problemas. */
function novoRegistro(cenario: Cenario, config: ConfiguracaoVisual): { nome: string; registro: Registro } {
  const viewport = `${config.viewport.width}x${config.viewport.height}`;
  const nome = `${config.perfil}-${viewport}-${config.estado}${config.zoom === 100 ? '' : `-zoom${config.zoom}`}`;
  const registro: Registro = {
    tela: cenario.id,
    perfil: config.perfil,
    estado: config.estado,
    viewport,
    zoom: config.zoom,
    captura: `screenshots/${cenario.id}/${nome}.png`,
    axe: `resultados/${cenario.id}-${nome}.json`,
    problemas: [],
  };
  return { nome, registro };
}

/** Contexto e página na resolução da configuração, com os erros da página anotados em `erros`. */
async function abrirPagina(navegador: Browser, config: ConfiguracaoVisual) {
  // Emulação de zoom de desktop: mesma resolução física, viewport CSS menor.
  const escalaZoom = config.zoom / 100;
  const context = await navegador.newContext({
    viewport: {
      width: Math.round(config.viewport.width / escalaZoom),
      height: Math.round(config.viewport.height / escalaZoom),
    },
    deviceScaleFactor: escalaZoom,
    serviceWorkers: 'block',
  });
  const page = await context.newPage();
  page.setDefaultTimeout(6000);
  const erros: string[] = [];
  page.on('pageerror', (erro) => erros.push(erro.message));
  return { context, page, erros };
}

/** Abre a rota do cenário, prepara a tela e, fora de carregando e erro, espera sumir todo indicador de carga. */
async function abrirEPrepararTela(page: Page, endereco: string, cenario: Cenario, config: ConfiguracaoVisual) {
  await page.goto(`${endereco}${cenario.rota}`);
  await cenario.preparar(page, config);
  if (config.estado !== 'carregando' && config.estado !== 'erro')
    await page.waitForFunction(
      () =>
        ![...document.querySelectorAll('[role="status"]')].some(
          (el) => el.getClientRects().length && /^(Carregando|Buscando|Verificando sessão)/.test(el.textContent ?? ''),
        ),
    );
}

/** Axe (WCAG 2.1 A e AA), medidas da página e focos encobertos da tela capturada. */
async function avaliarTela(page: Page, config: ConfiguracaoVisual) {
  await page.evaluate(axe.source);
  const acessibilidade = await page.evaluate(async () =>
    window.axe.run(document, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
    }),
  );
  const medidas = await medirPagina(page);
  const focos = await focosEncobertos(page, config);
  return { acessibilidade, medidas, focos };
}

/** Falha da captura: grava as evidências obtidas até ali e captura a tela como ficou, se a página seguir aberta. */
async function gravarEvidenciasDaFalha(
  page: Page,
  destino: { raiz: string; registro: Registro; pasta: string; nome: string },
  evidencias: Record<string, unknown>,
) {
  const { raiz, registro, pasta, nome } = destino;
  await fs.writeFile(path.join(raiz, registro.axe), JSON.stringify(evidencias, null, 2));
  if (!page.isClosed()) await page.screenshot({ path: path.join(pasta, `${nome}.png`), animations: 'disabled' });
}

export async function capturarConfiguracao(
  ambiente: AmbienteAuditoria,
  cenario: Cenario,
  config: ConfiguracaoVisual,
  falhas: string[],
) {
  const { navegador, endereco, raiz, fase, baseline, registros } = ambiente;
  const { nome, registro } = novoRegistro(cenario, config);
  const pasta = path.join(raiz, 'screenshots', cenario.id);
  await fs.mkdir(pasta, { recursive: true });
  const { context, page, erros } = await abrirPagina(navegador, config);
  // Toda rede de API é interceptada; nenhuma rota ausente pode cair na instalação real.
  const mock = await simular(page, config, cenario);
  let evidencias: Record<string, unknown> = {};
  try {
    await abrirEPrepararTela(page, endereco, cenario, config);
    await verificarMatrizDePerfis(page, config, cenario, nome, fase);
    await page.screenshot({ path: path.join(pasta, `${nome}.png`), animations: 'disabled' });
    const { acessibilidade, medidas, focos } = await avaliarTela(page, config);
    registro.problemas = problemasDoRegistro(acessibilidade, medidas, focos);
    evidencias = {
      config,
      tela: cenario.id,
      axe: acessibilidade.violations,
      incompletos: acessibilidade.incomplete,
      medidas,
      focosEncobertos: focos,
      erros,
      rotasInesperadas: mock.inesperadas,
    };
    await fs.writeFile(path.join(raiz, registro.axe), JSON.stringify(evidencias, null, 2));
    if (fase !== 'baseline') verificarContraBaseline(registro, baseline, acessibilidade, medidas, cenario, nome);
    expect(mock.inesperadas).toEqual([]);
    expect(erros).toEqual([]);
  } catch (erro) {
    registro.erro = erro instanceof Error ? erro.message : String(erro);
    falhas.push(`${nome}: ${registro.erro}`);
    const evidenciasDaFalha = { ...evidencias, config, erro: registro.erro, erros, rotasInesperadas: mock.inesperadas };
    await gravarEvidenciasDaFalha(page, { raiz, registro, pasta, nome }, evidenciasDaFalha);
  } finally {
    await context.close();
    mock.liberar();
    registros.push(registro);
  }
}
