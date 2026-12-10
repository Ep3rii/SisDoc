// Medidas tiradas da página capturada (contraste, fontes, datas, ações primárias, foco encoberto) e os problemas
// que elas apontam. Os callbacks de page.evaluate rodam no navegador: ficam autocontidos, sem nada deste módulo.
import type { AxeResults } from 'axe-core';
import type { Page } from 'playwright';
import type { ConfiguracaoVisual } from './tipos';

export async function medirPagina(page: Page) {
  return page.evaluate(() => {
    const contexto = document.querySelector('dialog[open]') ?? document.querySelector('.area-principal');
    const luminancia = (cor: string) => {
      const rgb = cor
        .match(/[\d.]+/g)
        ?.slice(0, 3)
        .map(Number);
      if (!rgb || rgb.length !== 3) throw new Error(`Cor inesperada: ${cor}`);
      const canais = rgb.map((valor) => {
        const s = valor / 255;
        return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
      });
      return canais[0] * 0.2126 + canais[1] * 0.7152 + canais[2] * 0.0722;
    };
    const contrasteDesabilitados = [...document.querySelectorAll<HTMLButtonElement>('button:disabled')]
      .filter((el) => el.getClientRects().length)
      .map((el) => {
        const estilo = getComputedStyle(el);
        let fundo = estilo.backgroundColor;
        let ancestral = el.parentElement;
        while (fundo === 'rgba(0, 0, 0, 0)' && ancestral) {
          fundo = getComputedStyle(ancestral).backgroundColor;
          ancestral = ancestral.parentElement;
        }
        const frente = luminancia(estilo.color),
          tras = luminancia(fundo);
        return {
          texto: el.textContent?.trim(),
          razao: (Math.max(frente, tras) + 0.05) / (Math.min(frente, tras) + 0.05),
        };
      });
    const pequenos = new Set<string>();
    for (const el of document.querySelectorAll<HTMLElement>('body *')) {
      if (
        !el.getClientRects().length ||
        el.closest('iframe,.sr-only') ||
        !Array.from(el.childNodes).some((n) => n.nodeType === Node.TEXT_NODE && n.textContent?.trim())
      )
        continue;
      const style = getComputedStyle(el);
      if (Number.parseFloat(style.fontSize) < 13)
        pequenos.add(`${el.tagName.toLowerCase()}.${el.className}:${style.fontSize}`);
    }
    return {
      largura: innerWidth,
      scrollWidth: document.documentElement.scrollWidth,
      fontesPequenas: [...pequenos].sort(),
      foco: document.activeElement?.tagName,
      alturaPrevia: document.querySelector('.janela-previa')?.getBoundingClientRect().height ?? null,
      limiteAlturaPrevia: document.querySelector('dialog[open]')
        ? innerHeight
        : Math.max(240, Math.floor(innerHeight * 0.65)),
      contrasteDesabilitados,
      datasIso: [...document.querySelectorAll('.tabela td,.dados-servidor dd,summary,.bloco dd,.editor-dof > p')]
        .filter((el) => el.getClientRects().length && /\b\d{4}-\d{2}-\d{2}\b/.test(el.textContent ?? ''))
        .map((el) => el.textContent?.trim()),
      acoesVermelhas: [...document.querySelectorAll('button.perigo,.zona-perigo > summary')]
        .filter((el) => el.getClientRects().length && !/exclu|remo/i.test(el.textContent ?? ''))
        .map((el) => el.textContent?.trim()),
      primarios: [...(contexto?.querySelectorAll<HTMLButtonElement>('button') ?? [])].filter(
        (el) =>
          el.getClientRects().length &&
          !el.disabled &&
          !el.closest('[role="tablist"],nav') &&
          getComputedStyle(el).backgroundColor === 'rgb(13, 75, 106)',
      ).length,
    };
  });
}
export type Medidas = Awaited<ReturnType<typeof medirPagina>>;

/** Foco por Tab escondido sob a barra de totais; só em dados, 1366 de largura e sem zoom. */
export async function focosEncobertos(page: Page, config: ConfiguracaoVisual): Promise<string[]> {
  const focos: string[] = [];
  if (config.estado !== 'dados' || config.viewport.width !== 1366 || config.zoom !== 100) return focos;
  for (let i = 0; i < 60; i++) {
    await page.keyboard.press('Tab');
    await page.evaluate(
      () => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
    );
    const problema = await page.evaluate(() => {
      const el = document.activeElement;
      const barra = document.querySelector('.barra-totais');
      if (!(el instanceof HTMLElement) || !barra || barra.contains(el) || !el.closest('main')) return null;
      const rect = el.getBoundingClientRect();
      const limite = barra.getBoundingClientRect().top;
      return rect.bottom > limite && rect.top < innerHeight
        ? `${el.tagName}:${el.getAttribute('name') ?? el.textContent?.slice(0, 50)} · top=${rect.top} bottom=${rect.bottom} limite=${limite}`
        : null;
    });
    if (problema && !focos.includes(problema)) focos.push(problema);
  }
  return focos;
}

export function problemasDoRegistro(acessibilidade: AxeResults, medidas: Medidas, focos: string[]): string[] {
  return [
    ...acessibilidade.violations.map((v) => `axe:${v.id}`),
    ...(medidas.scrollWidth > medidas.largura + 1 ? ['layout:overflow-horizontal'] : []),
    ...(medidas.fontesPequenas.length ? ['conteudo:fonte-menor-13px'] : []),
    ...(medidas.alturaPrevia !== null && medidas.alturaPrevia < 240 ? ['preview:altura-insuficiente'] : []),
    ...(medidas.alturaPrevia !== null && medidas.alturaPrevia > medidas.limiteAlturaPrevia + 1
      ? ['preview:altura-sem-limite']
      : []),
    ...(medidas.contrasteDesabilitados.some((item) => item.razao < 4.5) ? ['contraste:botao-desabilitado'] : []),
    ...(focos.length ? ['teclado:foco-encoberto'] : []),
  ];
}
