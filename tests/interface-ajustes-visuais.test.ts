import path from 'node:path';
import { chromium, type Browser, type Locator, type Page } from 'playwright';
import { preview, type PreviewServer } from 'vite';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { CSP_APLICACAO } from '../apps/api/dist/aplicacao.js';
import { pessoaId as pessoaIdVisual, simular, vinculoId as vinculoIdVisual } from './visual/fixtures';

/** Sem termo o Início não lista pessoas (FR-005): busca um nome fictício antes de abrir a ficha. */
async function buscarNoInicio(pagina: Page) {
  const campo = pagina.getByRole('textbox', { name: 'Buscar servidor no Início', exact: true });
  await campo.fill('Servidor fictício');
  await campo.press('Enter');
  await pagina.getByRole('heading', { name: 'Resultados', exact: true }).waitFor();
}

let navegador: Browser;
let servidor: PreviewServer;
let endereco: string;
beforeAll(async () => {
  servidor = await preview({
    configFile: false,
    root: path.join(process.cwd(), 'apps', 'web'),
    logLevel: 'silent',
    preview: { host: '127.0.0.1', port: 0, strictPort: true, headers: { 'Content-Security-Policy': CSP_APLICACAO } },
  });
  const porta = servidor.httpServer.address();
  if (!porta || typeof porta === 'string') throw new Error('Preview fictício indisponível');
  endereco = `http://127.0.0.1:${porta.port}/`;
  navegador = await chromium.launch({ headless: true });
});
afterAll(async () => {
  await navegador?.close();
  if (servidor)
    await new Promise<void>((resolve, reject) =>
      servidor.httpServer.close((erro) => (erro ? reject(erro) : resolve())),
    );
});

it('centraliza o olho no campo, permite colar a senha sem permitir copiá-la e mantém mensagem abaixo do cabeçalho', async () => {
  const pagina = await navegador.newPage({ viewport: { width: 1366, height: 768 } });
  const mock = await simular(pagina, {
    perfil: 'sem-login',
    estado: 'dados',
    viewport: { width: 1366, height: 768 },
    zoom: 100,
  });
  try {
    await pagina.goto(endereco);
    await pagina.getByLabel('Senha', { exact: true }).fill('SenhaFicticia!123');
    await pagina.getByRole('button', { name: 'Mostrar senha', exact: true }).click();
    expect(await pagina.getByLabel('Senha', { exact: true }).getAttribute('type')).toBe('text');
    await pagina.getByLabel('Matrícula', { exact: true }).fill('FICTICIO');
    await pagina.getByRole('button', { name: 'Entrar', exact: true }).click();
    await pagina.getByRole('alert').waitFor();
    await pagina.screenshot({ path: path.join(process.env.SISDOC_TEST_TEMP!, 'sisdoc-login-ajustes.png') });
    for (const largura of [1366, 768, 390]) {
      await pagina.setViewportSize({ width: largura, height: 768 });
      const medidas = await pagina.evaluate(() => {
        const campo = document.querySelector<HTMLInputElement>('.campo-senha input');
        const olho = document.querySelector('.campo-senha-botao');
        const aviso = document.querySelector('[role="alert"]');
        const cabecalho = document.querySelector('header');
        const login = document.querySelector('.login');
        if (!campo || !olho || !aviso || !cabecalho || !login) throw new Error('Login incompleto');
        const c = campo.getBoundingClientRect(),
          o = olho.getBoundingClientRect();
        return {
          centro: Math.abs(c.y + c.height / 2 - o.y - o.height / 2),
          avisoAbaixo: aviso.getBoundingClientRect().top - cabecalho.getBoundingClientRect().bottom,
          centralizado: Math.abs(
            login.getBoundingClientRect().x + login.getBoundingClientRect().width / 2 - innerWidth / 2,
          ),
          clipboard: ['copy', 'paste', 'cut', 'drop'].map((tipo) => {
            const evento = new Event(tipo, { bubbles: true, cancelable: true });
            campo.dispatchEvent(evento);
            return evento.defaultPrevented;
          }),
          overflow: document.documentElement.scrollWidth - innerWidth,
        };
      });
      expect(medidas.centro).toBeLessThanOrEqual(1);
      expect(medidas.avisoAbaixo).toBeLessThanOrEqual(32);
      expect(medidas.avisoAbaixo).toBeGreaterThanOrEqual(0);
      expect(medidas.centralizado).toBeLessThanOrEqual(1);
      // Copiar e recortar continuam bloqueados; colar e soltar ficam livres (gerenciador de senhas).
      expect(medidas.clipboard).toEqual([true, false, true, false]);
      expect(medidas.overflow).toBeLessThanOrEqual(0);
    }
    expect(mock.inesperadas).toEqual([]);
  } finally {
    await pagina.close();
    mock.liberar();
  }
});

it('mostra salvar rascunho desde a abertura do cálculo sem conceder criação ao admin', async () => {
  for (const perfil of ['analista', 'admin'] as const) {
    const pagina = await navegador.newPage({ viewport: { width: 1366, height: 768 } });
    const mock = await simular(pagina, { perfil, estado: 'dados', viewport: { width: 1366, height: 768 }, zoom: 100 });
    try {
      await pagina.goto(`${endereco}#/inicio`);
      await buscarNoInicio(pagina);
      await pagina
        .getByRole('button', { name: /^Abrir ficha de / })
        .first()
        .click();
      await pagina.getByRole('heading', { name: 'Ficha do servidor', exact: true }).waitFor();
      // Fatia 7 (auditoria R3): as ações de criação da faixa ficam ocultas para o admin, que só consulta.
      if (perfil === 'admin') {
        await pagina.locator('.faixa-perfil').waitFor();
        for (const nome of ['Nova DOF', 'Nova DTC', 'Nova DOF a partir da última emitida']) {
          expect(await pagina.getByRole('button', { name: nome, exact: true }).count(), nome).toBe(0);
        }
        expect(mock.inesperadas).toEqual([]);
        continue;
      }
      await pagina.locator('.faixa-ficha').getByRole('button', { name: 'Nova DOF', exact: true }).click();
      await pagina.getByRole('heading', { name: /^DOF —/ }).waitFor();
      await pagina.screenshot({ path: path.join(process.env.SISDOC_TEST_TEMP!, `sisdoc-salvar-${perfil}.png`) });
      const salvar = pagina.getByRole('button', { name: 'Salvar rascunho', exact: true });
      if (perfil === 'analista') {
        expect(await salvar.isVisible()).toBe(true);
        expect(await salvar.isDisabled()).toBe(true);
        // Sem title: o motivo vem só do texto ao lado, sem contradição (L9).
        expect(await salvar.getAttribute('title')).toBeNull();
        // O motivo do bloqueio aparece em texto ao lado do botão, ligado a ele (FR-032).
        const descricao = await salvar.getAttribute('aria-describedby');
        expect(descricao).toBeTruthy();
        const motivo = pagina.locator(`[id="${descricao}"]`);
        expect(await motivo.isVisible()).toBe(true);
        // Fatia 10: sem "Calcular"; o motivo diz o que falta na DOF nova (o fim do período).
        expect(await motivo.innerText()).toContain('Informe o início e o fim do período');
        expect(await pagina.getByRole('button', { name: /^Emitir (PDF|DOF|DTC)/ }).count()).toBe(0);
      } else expect(await salvar.count()).toBe(0);
      expect(mock.inesperadas).toEqual([]);
    } finally {
      await pagina.close();
      mock.liberar();
    }
  }
});

it('posiciona o aviso de sessão encerrada abaixo do cabeçalho após sair', async () => {
  const pagina = await navegador.newPage({ viewport: { width: 1366, height: 768 } });
  const mock = await simular(pagina, {
    perfil: 'analista',
    estado: 'dados',
    viewport: { width: 1366, height: 768 },
    zoom: 100,
  });
  await pagina.route('**/api/v1/auth/logout', (rota) =>
    rota.fulfill({
      status: 200,
      contentType: 'application/json',
      body: '{"encerrada":true}',
    }),
  );
  try {
    await pagina.goto(endereco);
    await pagina.getByRole('button', { name: 'Sair', exact: true }).click();
    const aviso = pagina.getByRole('status').filter({ hasText: 'Sessão encerrada.' });
    await aviso.waitFor();
    const header = await pagina.locator('header').boundingBox();
    const caixa = await aviso.boundingBox();
    if (!header || !caixa) throw new Error('Aviso ou cabeçalho indisponível');
    expect(caixa.y - header.y - header.height).toBeGreaterThanOrEqual(0);
    expect(caixa.y - header.y - header.height).toBeLessThanOrEqual(32);
    expect(await pagina.locator('.conteudo [role="status"]').count()).toBe(0);
    expect(mock.inesperadas).toEqual([]);
  } finally {
    await pagina.close();
    mock.liberar();
  }
});

// Fatia 10: a tabela anual da DOF ocupa a largura toda; a prévia fica ao lado só a partir de 1600 px (3/5 e 2/5) e
// abaixo nas demais larguras, sempre recolhível.
it('mantém a prévia ao lado só em tela larga e abaixo do editor nas demais, sem controles manuais retirados', async () => {
  const pagina = await navegador.newPage();
  const mock = await simular(pagina, {
    perfil: 'analista',
    estado: 'dados',
    viewport: { width: 1366, height: 768 },
    zoom: 100,
  });
  try {
    await pagina.goto(`${endereco}#/dofs/rascunhos`);
    await pagina.locator('.linha-documento').first().click();
    await pagina.locator('.painel-previa iframe').waitFor();
    await pagina.screenshot({ path: path.join(process.env.SISDOC_TEST_TEMP!, 'sisdoc-editor-metades.png') });
    for (const largura of [1920, 1366, 1024, 768, 390]) {
      await pagina.setViewportSize({ width: largura, height: 900 });
      const editor = await pagina.locator('.editor-dof').boundingBox();
      const previa = await pagina.locator('.painel-previa').boundingBox();
      if (!editor || !previa) throw new Error('Editor ou prévia indisponível');
      if (largura >= 1600) {
        expect(editor.width).toBeGreaterThan(previa.width);
        expect(previa.x).toBeGreaterThan(editor.x);
      } else expect(previa.y).toBeGreaterThanOrEqual(editor.y + editor.height);
      expect(await pagina.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    }
    expect(await pagina.getByRole('button', { name: /Atualizar prévia|Ampliar prévia/ }).count()).toBe(0);
    expect(await pagina.getByLabel(/Largura do editor/).count()).toBe(0);
    expect(mock.inesperadas).toEqual([]);
  } finally {
    await pagina.close();
    mock.liberar();
  }
});

it('mostra botões desabilitados como desabilitados, sem quebra em identificadores e com a marca SisDoc', async () => {
  const pagina = await navegador.newPage({ viewport: { width: 1366, height: 768 } });
  const mock = await simular(pagina, {
    perfil: 'coordenador',
    estado: 'dados',
    viewport: { width: 1366, height: 768 },
    zoom: 100,
  });
  try {
    await pagina.goto(`${endereco}#/inicio`);
    await pagina.getByRole('textbox', { name: 'Buscar servidor no Início', exact: true }).waitFor();
    expect(await pagina.locator('.marca').innerText()).toBe('SisDoc');
    expect(await pagina.getByText(/SisDOC/).count()).toBe(0);
    // Mesmos botões, habilitados e desabilitados, com a folha de estilos real da aplicação (FR-032).
    const aparencias = await pagina.evaluate(() => {
      const area = document.createElement('div');
      area.innerHTML = `<button class="secundario">A</button><button class="secundario" disabled>A</button>
        <button class="perigo">B</button><button class="perigo" disabled>B</button>
        <section class="ficha-servidor"><form aria-label="Outro formulário"></form><article class="ficha-vinculo">
          <button>C</button><button disabled>C</button></article></section>`;
      document.querySelector('main')?.append(area);
      const botoes = [...area.querySelectorAll('button')].map((botao) => {
        const estilo = getComputedStyle(botao);
        return { cor: estilo.color, fundo: estilo.backgroundColor, cursor: estilo.cursor };
      });
      area.remove();
      return [
        [botoes[0], botoes[1]],
        [botoes[2], botoes[3]],
        [botoes[4], botoes[5]],
      ];
    });
    for (const [habilitado, desabilitado] of aparencias) {
      expect(desabilitado.cursor).toBe('not-allowed');
      expect(habilitado.cursor).not.toBe('not-allowed');
      expect(desabilitado.cor).not.toBe(habilitado.cor);
      expect(desabilitado.fundo).not.toBe(habilitado.fundo);
    }
    // Datas, CPF, matrícula e número de documento não quebram linha.
    await buscarNoInicio(pagina);
    const linha = pagina.locator('.tabela tbody tr').first();
    expect(
      await linha
        .locator('td')
        .nth(1)
        .evaluate((celula) => getComputedStyle(celula).whiteSpace),
    ).toBe('nowrap');
    // Fatia 7: a matrícula e o número do vínculo ficam na etiqueta do vínculo, sem quebra.
    expect(
      await linha
        .locator('td')
        .nth(2)
        .locator('.etiqueta-vinculo .nowrap')
        .first()
        .evaluate((trecho) => getComputedStyle(trecho).whiteSpace),
    ).toBe('nowrap');
    await pagina.getByRole('button', { name: 'Documentos emitidos', exact: true }).click();
    await pagina.locator('#emitidos-titulo').waitFor();
    const emissao = pagina.locator('.tabela tbody tr').first();
    for (const coluna of [1, 3, 4]) {
      expect(
        await emissao
          .locator('td')
          .nth(coluna)
          .evaluate((celula) => getComputedStyle(celula).whiteSpace),
      ).toBe('nowrap');
    }
    expect(mock.inesperadas).toEqual([]);
  } finally {
    await pagina.close();
    mock.liberar();
  }
});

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
      for (const titulo of titulos) {
        // O nome acessível é só o título; o subtítulo é a descrição do botão.
        const botao = menu.getByRole('button', { name: titulo, exact: true });
        const descricao = await botao.getAttribute('aria-describedby');
        expect(descricao, titulo).toBeTruthy();
        const subtitulo = (await pagina.locator(`[id="${descricao}"]`).innerText()).trim();
        expect(subtitulo.length, titulo).toBeGreaterThan(5);
        if (titulo === 'DOFs') expect(subtitulo).toBe('Declaração de Ocorrências Funcionais');
      }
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

/** Texto do motivo ligado ao botão por aria-describedby (FR-032), ou null se o botão não tem motivo. */
async function motivoDe(botao: Locator) {
  const descricao = await botao.getAttribute('aria-describedby');
  if (!descricao) return null;
  const motivo = botao.page().locator(`[id="${descricao}"]`);
  if (!(await motivo.isVisible())) return null;
  return motivo.innerText();
}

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
