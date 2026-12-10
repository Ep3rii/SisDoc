// Ajustes visuais (login, salvar rascunho, sessão encerrada, prévia ao lado e botões desabilitados) com a API
// fictícia da auditoria visual.
import path from 'node:path';
import type { Browser, Page } from 'playwright';
import { beforeAll, expect, it } from 'vitest';
import { buscarNoInicio } from './apoio/busca-inicio.js';
import { usarPreviaWeb } from './apoio/previa-web.js';
import { simular } from './visual/fixtures';

const previa = usarPreviaWeb();
let navegador: Browser;
let endereco: string;
beforeAll(() => ({ navegador, endereco } = previa));

/** Fatia 7 (auditoria R3): as ações de criação da faixa ficam ocultas para o admin, que só consulta. */
async function conferirSemAcoesDeCriacao(pagina: Page) {
  await pagina.locator('.faixa-perfil').waitFor();
  for (const nome of ['Nova DOF', 'Nova DTC', 'Nova DOF a partir da última emitida']) {
    expect(await pagina.getByRole('button', { name: nome, exact: true }).count(), nome).toBe(0);
  }
}

/** Abre a DOF nova pela ficha e confere "Salvar rascunho" para o perfil; o admin não chega a abrir a DOF. */
async function conferirSalvarRascunho(perfil: 'analista' | 'admin') {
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
      await conferirSemAcoesDeCriacao(pagina);
      expect(mock.inesperadas).toEqual([]);
      return;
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

/** Prévia ao lado do editor a partir de 1600 px, abaixo dele nas demais larguras, sem rolagem horizontal. */
async function conferirLarguraEditor(pagina: Page, largura: number) {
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
  for (const perfil of ['analista', 'admin'] as const) await conferirSalvarRascunho(perfil);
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
    for (const largura of [1920, 1366, 1024, 768, 390]) await conferirLarguraEditor(pagina, largura);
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
