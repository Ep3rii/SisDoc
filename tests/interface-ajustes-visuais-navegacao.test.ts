// Ajustes visuais da navegação (menu por objetivo, motivo do bloqueio, seletor de DTC, foco ao voltar, "Dados de" e
// faixa global) com a API fictícia da auditoria visual.
import type { Browser, Locator, Page } from 'playwright';
import { beforeAll, expect, it } from 'vitest';
import { motivoDe } from './apoio/acessibilidade.js';
import { buscarNoInicio } from './apoio/busca-inicio.js';
import { usarPreviaWeb } from './apoio/previa-web.js';
import { pessoaId as pessoaIdVisual, simular, vinculoId as vinculoIdVisual } from './visual/fixtures';

const previa = usarPreviaWeb();
let navegador: Browser;
let endereco: string;
beforeAll(() => ({ navegador, endereco } = previa));

/** O nome acessível de cada item do menu é só o título; o subtítulo é a descrição do botão. */
async function conferirSubtitulos(pagina: Page, menu: Locator, titulos: string[]) {
  for (const titulo of titulos) {
    const botao = menu.getByRole('button', { name: titulo, exact: true });
    const descricao = await botao.getAttribute('aria-describedby');
    expect(descricao, titulo).toBeTruthy();
    const subtitulo = (await pagina.locator(`[id="${descricao}"]`).innerText()).trim();
    expect(subtitulo.length, titulo).toBeGreaterThan(5);
    if (titulo === 'DOFs') expect(subtitulo).toBe('Declaração de Ocorrências Funcionais');
  }
}

// Fatia 6 (T112; FR-003, FR-004; US5): menu por objetivo com subtítulos, Dados e Administração só ao admin, busca do
// cabeçalho com o atalho "/" (que só busca com Enter) e lateral recolhível abaixo de 1280 px.
it('organiza o menu por objetivo com subtítulos, a busca "/" do cabeçalho e a lateral recolhível abaixo de 1280 px', async () => {
  for (const perfil of ['analista', 'admin'] as const) {
    const pagina = await navegador.newPage({ viewport: { width: 1366, height: 768 } });
    const mock = await simular(pagina, { perfil, estado: 'dados', viewport: { width: 1366, height: 768 }, zoom: 100 });
    const buscas: string[] = [];
    pagina.on('request', (pedido) => {
      if (new URL(pedido.url()).pathname === '/api/v1/servidores') buscas.push(pedido.url());
    });
    try {
      await pagina.goto(`${endereco}#/inicio`);
      const menu = pagina.getByRole('navigation', { name: 'Navegação', exact: true });
      await menu.waitFor();
      const titulos = [
        'Início',
        'Servidores',
        'DOFs',
        'DTCs',
        'Documentos emitidos',
        ...(perfil === 'admin' ? ['Dados', 'Administração'] : []),
      ];
      expect(await menu.locator('.titulo-menu').allTextContents()).toEqual(titulos);
      await conferirSubtitulos(pagina, menu, titulos);
      expect(await menu.getByRole('button', { name: 'Início', exact: true }).getAttribute('aria-current')).toBe('page');
      await menu.getByRole('button', { name: 'DOFs', exact: true }).click();
      await pagina.getByRole('heading', { name: 'DOFs', exact: true }).waitFor();
      expect(await menu.getByRole('button', { name: 'DOFs', exact: true }).getAttribute('aria-current')).toBe('page');
      expect(await menu.getByRole('button', { name: 'Início', exact: true }).getAttribute('aria-current')).toBeNull();
      // Foco no título da tela nova (glossário da auditoria, §6 "Foco").
      await expect.poll(() => pagina.evaluate(() => document.activeElement?.textContent ?? '')).toBe('DOFs');

      // "/" fora de campo de texto leva à busca do cabeçalho; digitar não busca, só o Enter.
      await pagina.keyboard.press('/');
      const topo = pagina.getByRole('textbox', { name: 'Termo de busca', exact: true });
      expect(await topo.evaluate((campo) => campo === document.activeElement)).toBe(true);
      await pagina.keyboard.type('Servidor fictício');
      await pagina.waitForTimeout(300);
      expect(buscas).toEqual([]);
      expect(await topo.inputValue()).toBe('Servidor fictício');
      await pagina.keyboard.press('Enter');
      await pagina.getByRole('heading', { name: 'Resultados', exact: true }).waitFor();
      expect(buscas).toHaveLength(1);
      expect(new URL(pagina.url()).hash).toBe('#/servidores');
      expect(await menu.getByRole('button', { name: 'Servidores', exact: true }).getAttribute('aria-current')).toBe(
        'page',
      );
      // Num campo de texto, "/" é só um caractere.
      await topo.fill('a');
      await topo.press('/');
      expect(await topo.inputValue()).toBe('a/');

      // Lateral recolhível abaixo de 1280 px; a partir de 1280 px, sempre visível.
      const alternar = pagina.getByRole('button', { name: 'Menu', exact: true });
      await pagina.setViewportSize({ width: 1279, height: 768 });
      expect(await alternar.isVisible()).toBe(true);
      expect(await menu.isVisible()).toBe(false);
      await alternar.click();
      expect(await alternar.getAttribute('aria-expanded')).toBe('true');
      expect(await menu.isVisible()).toBe(true);
      expect(await pagina.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(1279);
      await pagina.setViewportSize({ width: 1280, height: 768 });
      expect(await alternar.isVisible()).toBe(false);
      expect(await menu.isVisible()).toBe(true);
      expect(mock.inesperadas).toEqual([]);
    } finally {
      await pagina.close();
      mock.liberar();
    }
  }
});

it('mostra o motivo do bloqueio ao lado dos botões desabilitados por regra de negócio (FR-032)', async () => {
  const pagina = await navegador.newPage({ viewport: { width: 1366, height: 768 } });
  const mock = await simular(pagina, {
    perfil: 'coordenador',
    estado: 'dados',
    viewport: { width: 1366, height: 768 },
    zoom: 100,
  });
  try {
    // Ficha com dois vínculos e nenhum escolhido: as ações da faixa dizem por que estão desabilitadas (fatia 7).
    await pagina.goto(`${endereco}#/inicio`);
    await buscarNoInicio(pagina);
    await pagina
      .getByRole('button', { name: /^Abrir ficha de / })
      .first()
      .click();
    const faixa = pagina.locator('.faixa-ficha');
    await faixa.getByRole('combobox', { name: 'Vínculo', exact: true }).selectOption('');
    for (const nome of ['Nova DOF', 'Nova DTC', 'Nova DOF a partir da última emitida']) {
      const botao = faixa.getByRole('button', { name: nome, exact: true });
      expect(await botao.isDisabled()).toBe(true);
      expect(await motivoDe(botao)).toBe('Escolha o vínculo.');
    }
    await faixa.getByRole('combobox', { name: 'Vínculo', exact: true }).selectOption({ index: 1 });
    expect(await motivoDe(faixa.getByRole('button', { name: 'Nova DTC', exact: true }))).toBeNull();
    // Glossário (fatia 4): "Nova DTC IPAM, Comissionado ou INSS", no seletor de tipo da faixa ("Nova DTC ▾").
    await faixa.getByRole('button', { name: 'Nova DTC', exact: true }).click();
    for (const nome of ['Nova DTC IPAM', 'Nova DTC Comissionado', 'Nova DTC INSS']) {
      expect(await faixa.getByRole('button', { name: nome, exact: true }).isEnabled(), nome).toBe(true);
    }
    expect(await pagina.locator('.motivo-bloqueio').count()).toBe(0);

    // DOF conferida na revisão (fatia 11): emitir pede "Revisei a prévia"; devolver pede o motivo, no diálogo.
    await pagina.getByRole('button', { name: 'DOFs', exact: true }).click();
    await pagina.getByRole('button', { name: /^Conferidas/ }).click();
    await pagina.locator('.linha-documento').first().click();
    const emitir = pagina.getByRole('button', { name: 'Emitir DOF', exact: true });
    await pagina.locator('.painel-previa iframe').first().waitFor();
    await expect.poll(() => motivoDe(emitir), { timeout: 10000 }).toBe('Marque "Revisei a prévia" para emitir.');
    expect(await emitir.isDisabled()).toBe(true);
    await pagina.getByRole('checkbox', { name: 'Revisei a prévia', exact: true }).check();
    expect(await emitir.isEnabled()).toBe(true);
    expect(await motivoDe(emitir)).toBeNull();
    await pagina.getByRole('button', { name: 'Devolver ao autor', exact: true }).click();
    const dialogo = pagina.getByRole('dialog', { name: 'Devolver ao autor' });
    const devolver = dialogo.getByRole('button', { name: 'Devolver ao autor', exact: true });
    expect(await devolver.isDisabled()).toBe(true);
    expect(await motivoDe(devolver)).toBe('Informe: motivo da devolução.');
    await dialogo.getByLabel('Motivo da devolução').fill('Motivo fictício');
    expect(await motivoDe(devolver)).toBeNull();
    await dialogo.getByRole('button', { name: 'Cancelar', exact: true }).click();
    expect(mock.inesperadas).toEqual([]);
  } finally {
    await pagina.close({ runBeforeUnload: false });
    mock.liberar();
  }
});

// Fatia 12: o tipo da nova DTC é escolhido na ficha ("Nova DTC ▾"); a lista de DTCs leva direto à busca de servidor.
it('fecha o seletor de tipo da nova DTC da ficha com Esc e devolve o foco ao botão', async () => {
  const pagina = await navegador.newPage({ viewport: { width: 1366, height: 768 } });
  const mock = await simular(pagina, {
    perfil: 'analista',
    estado: 'dados',
    viewport: { width: 1366, height: 768 },
    zoom: 100,
  });
  try {
    await pagina.goto(`${endereco}#/servidor/${pessoaIdVisual}?vinculo=${vinculoIdVisual}`);
    const nova = pagina.locator('.faixa-ficha').getByRole('button', { name: 'Nova DTC', exact: true });
    await nova.click();
    const tipos = pagina.getByRole('group', { name: 'Tipo da nova DTC' });
    await tipos.waitFor();
    // Esc com o foco dentro do grupo.
    await tipos.getByRole('button', { name: 'Nova DTC INSS', exact: true }).focus();
    await pagina.keyboard.press('Escape');
    await tipos.waitFor({ state: 'detached' });
    expect(await nova.getAttribute('aria-expanded')).toBe('false');
    expect(await nova.evaluate((botao) => document.activeElement === botao)).toBe(true);
    // Esc com o foco no próprio botão que abriu o grupo.
    await nova.press('Enter');
    await tipos.waitFor();
    await pagina.keyboard.press('Escape');
    await tipos.waitFor({ state: 'detached' });
    expect(await nova.evaluate((botao) => document.activeElement === botao)).toBe(true);
    expect(mock.inesperadas).toEqual([]);
  } finally {
    await pagina.close();
    mock.liberar();
  }
});

it('volta aos resultados com o foco no botão da linha de origem e alinha as ações da ficha à direita', async () => {
  const pagina = await navegador.newPage({ viewport: { width: 1920, height: 1080 } });
  const mock = await simular(pagina, {
    perfil: 'analista',
    estado: 'dados',
    viewport: { width: 1920, height: 1080 },
    zoom: 100,
  });
  try {
    await pagina.goto(`${endereco}#/inicio`);
    await buscarNoInicio(pagina);
    await pagina
      .getByRole('button', { name: /^Abrir ficha de / })
      .nth(1)
      .click();
    await pagina.getByRole('heading', { name: 'Ficha do servidor', exact: true }).waitFor();
    // As ações do cabeçalho ficam na borda direita, não no meio, em tela larga.
    const cabecalho = await pagina.locator('.faixa-ficha > .ficha-cabecalho').boundingBox();
    const trocar = await pagina.getByRole('button', { name: 'Trocar servidor', exact: true }).boundingBox();
    const voltar = await pagina.getByRole('button', { name: 'Voltar aos resultados', exact: true }).boundingBox();
    if (!cabecalho || !trocar || !voltar) throw new Error('Cabeçalho da ficha indisponível');
    expect(Math.abs(cabecalho.x + cabecalho.width - trocar.x - trocar.width)).toBeLessThanOrEqual(1);
    expect(voltar.x).toBeGreaterThan(cabecalho.x + cabecalho.width / 2);
    await pagina.getByRole('button', { name: 'Voltar aos resultados', exact: true }).click();
    await pagina.getByRole('heading', { name: 'Resultados', exact: true }).waitFor();
    const focado = await pagina.evaluate(() => {
      const ativo = document.activeElement;
      const botoes = [...document.querySelectorAll('.tabela tbody button')];
      return { indice: ativo ? botoes.indexOf(ativo) : -1, texto: ativo?.textContent ?? '' };
    });
    expect(focado.texto).toMatch(/^Abrir ficha de /);
    expect(focado.indice).toBe(1);
    expect(mock.inesperadas).toEqual([]);
  } finally {
    await pagina.close();
    mock.liberar();
  }
});

// Fatia 4 (T081; FR-030): "Dados de dd/mm hh:mm" nas telas com dados do cadastro e faixa global só para
// sessão expirada ou sistema fora do ar; os demais erros ficam na própria tela.
it('mostra "Dados de dd/mm hh:mm" nos resultados e na ficha do servidor', async () => {
  const pagina = await navegador.newPage({ viewport: { width: 1366, height: 768 } });
  const mock = await simular(pagina, {
    perfil: 'analista',
    estado: 'dados',
    viewport: { width: 1366, height: 768 },
    zoom: 100,
  });
  try {
    await pagina.goto(`${endereco}#/inicio`);
    await buscarNoInicio(pagina);
    const formato = /^Dados de \d{2}\/\d{2} \d{2}:\d{2}$/;
    expect(await pagina.locator('.dados-de').innerText()).toMatch(formato);
    await pagina
      .getByRole('button', { name: /^Abrir ficha de / })
      .first()
      .click();
    await pagina.getByRole('heading', { name: 'Ficha do servidor', exact: true }).waitFor();
    await pagina.locator('.ficha-servidor .dados-de').waitFor();
    expect(await pagina.locator('.ficha-servidor .dados-de').innerText()).toMatch(formato);
    expect(mock.inesperadas).toEqual([]);
  } finally {
    await pagina.close();
    mock.liberar();
  }
});

it('usa a faixa global só para sistema fora do ar e sessão expirada; os demais erros ficam na tela', async () => {
  const pagina = await navegador.newPage({ viewport: { width: 1366, height: 768 } });
  const mock = await simular(pagina, {
    perfil: 'analista',
    estado: 'dados',
    viewport: { width: 1366, height: 768 },
    zoom: 100,
  });
  let modo: 'conflito' | 'rede' | 'sessao' = 'conflito';
  await pagina.route('**/api/v1/emissoes/**', (rota) => {
    if (modo === 'rede') return rota.abort('failed');
    return rota.fulfill({
      status: modo === 'sessao' ? 401 : 409,
      contentType: 'application/json',
      body: JSON.stringify({
        detail: modo === 'sessao' ? 'Sessão expirada.' : 'PDF fictício indisponível no momento.',
      }),
    });
  });
  try {
    await pagina.goto(`${endereco}#/historico`);
    const baixar = pagina.getByRole('button', { name: /^Baixar PDF/ }).first();
    await baixar.click();
    await pagina.getByRole('alert').filter({ hasText: 'PDF fictício indisponível no momento.' }).waitFor();
    expect(await pagina.locator('.faixa-global').count()).toBe(0);
    modo = 'rede';
    await baixar.click();
    const faixa = pagina.locator('.faixa-global');
    await faixa.waitFor();
    expect(await faixa.getAttribute('role')).toBe('alert');
    expect(await faixa.innerText()).toMatch(/sem conexão|fora do ar/i);
    expect(await pagina.getByText('PDF fictício indisponível no momento.').count()).toBe(0);
    modo = 'sessao';
    await baixar.click();
    await pagina.getByRole('button', { name: 'Entrar', exact: true }).waitFor();
    await expect.poll(() => faixa.innerText()).toMatch(/sessão/i);
    expect(await faixa.count()).toBe(1);
    expect(mock.inesperadas).toEqual([]);
  } finally {
    await pagina.close();
    mock.liberar();
  }
});
