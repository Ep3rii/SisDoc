// Fatia 9 (T141; US6 cenas 1 a 4; FR-025, FR-026; contracts/emitidos-busca.md; contracts/rotas-web.md §4): tela
// "Documentos emitidos" com busca no servidor, paginação, "Baixar PDF" e "Mais ações" pelas flags, diálogos de cancelar
// e excluir, cópia que abre o rascunho e filtros pessoais só em memória. API inteiramente fictícia.
import type { Browser } from 'playwright';
import { beforeAll, describe, expect, it } from 'vitest';
import { abrirEmitidos, buscar, cpf, cpfPontuado, fechar, linhas, NOME } from './apoio/emitidos-simulados.js';
import { usarPreviaWeb } from './apoio/previa-web.js';
import type { PerfilVisual } from './visual/tipos';

describe('Documentos emitidos com busca no servidor (fatia 9)', () => {
  const previa = usarPreviaWeb();
  let navegador: Browser;
  let endereco: string;
  beforeAll(() => ({ navegador, endereco } = previa));
  const abrir = (perfil: PerfilVisual, hash?: string) => abrirEmitidos(navegador, endereco, perfil, hash);

  it('abre nas próprias emissões e busca no servidor por número, tipo, situação e período (US6 cena 1)', async () => {
    const aberta = await abrir('coordenador');
    const { pagina, pedidos } = aberta;
    await expect.poll(() => linhas(pagina).count(), { timeout: 10000 }).toBe(25);
    // Sem filtro, a lista mostra só as emissões do próprio operador (a busca geral só roda quando ele pesquisa).
    expect(pedidos[0]).toEqual({ escopo: 'proprio' });
    await pagina
      .getByText('Sem número, nome, CPF, matrícula ou período, a lista mostra só as suas emissões.')
      .waitFor();
    // Linhas de uma altura, com "Baixar PDF" e "Mais ações".
    const alturas = await linhas(pagina).evaluateAll((elementos) =>
      elementos.map((linha) => Math.round(linha.getBoundingClientRect().height)),
    );
    expect(Math.max(...alturas), JSON.stringify(alturas)).toBeLessThanOrEqual(56);
    expect(new Set(alturas).size).toBe(1);
    await pagina.getByRole('button', { name: 'Baixar PDF da emissão N° 2P/2026', exact: true }).waitFor();
    await pagina.getByRole('button', { name: 'Mais ações da emissão N° 2P/2026', exact: true }).waitFor();
    // Nome longo: o nome é cortado com reticências (o título mostra o nome inteiro), mas a matrícula fica inteira na célula.
    const servidor = linhas(pagina).filter({ hasText: 'N° 2P/2026' }).locator('.celula-servidor');
    expect(await servidor.locator('.servidor-nome').getAttribute('title')).toBe(NOME);
    const caixas = await servidor.evaluate((celula) => {
      const nome = celula.querySelector('.servidor-nome')!;
      const matricula = celula.querySelector('.servidor-matricula')!;
      const limite = celula.getBoundingClientRect();
      const caixa = matricula.getBoundingClientRect();
      return {
        texto: matricula.textContent,
        cortado: nome.scrollWidth > nome.clientWidth,
        dentro: caixa.left >= limite.left && caixa.right <= limite.right + 0.5,
        inteira: matricula.scrollWidth <= Math.ceil(caixa.width),
      };
    });
    expect(caixas).toEqual({ texto: ' · M2', cortado: true, dentro: true, inteira: true });
    // PDF que falhou: o texto do estado único.
    expect(await linhas(pagina).filter({ hasText: 'N° 3/2026' }).innerText()).toContain(
      'PDF falhou; nova tentativa automática',
    );
    await pagina.getByLabel('Número', { exact: true }).fill('N° 2P/2026');
    await pagina.getByLabel('Tipo', { exact: true }).selectOption('DOF');
    await pagina.getByLabel('Situação', { exact: true }).selectOption('emitido');
    await pagina.getByLabel('Emitida de', { exact: true }).fill('2026-01-01');
    await pagina.getByLabel('até', { exact: true }).fill('2026-12-31');
    await buscar(pagina).click();
    await expect.poll(() => pedidos.length, { timeout: 10000 }).toBe(2);
    expect(pedidos[1]).toEqual({
      escopo: 'todos',
      grupo: 'DOF',
      situacao: 'emitido',
      numero: 'N° 2P/2026',
      de: '2026-01-01',
      ate: '2026-12-31',
    });
    await expect.poll(() => linhas(pagina).count(), { timeout: 10000 }).toBe(1);
    expect(new URL(pagina.url()).hash).toBe(
      `#/emitidos?grupo=DOF&situacao=emitido&numero=${encodeURIComponent('N° 2P/2026').replace(/%20/g, '+')}&de=2026-01-01&ate=2026-12-31`,
    );
    // F5: os filtros do endereço voltam e a busca se repete.
    await pagina.reload();
    await expect.poll(() => pedidos.length, { timeout: 10000 }).toBe(3);
    expect(pedidos[2]).toEqual(pedidos[1]);
    expect(await pagina.getByLabel('Número', { exact: true }).inputValue()).toBe('N° 2P/2026');
    await fechar(aberta);
  });

  it('o coordenador vê "Copiar como rascunho" em "Mais ações", mas não "Cancelar emissão" nem "Excluir" (US6 cena 3)', async () => {
    const aberta = await abrir('coordenador');
    const { pagina } = aberta;
    const mais = pagina.getByRole('button', { name: 'Mais ações da emissão N° 2P/2026', exact: true });
    await mais.click();
    expect(await mais.getAttribute('aria-expanded')).toBe('true');
    const menu = pagina.getByRole('group', { name: 'Ações da emissão N° 2P/2026', exact: true });
    expect(await menu.getByRole('button').allInnerTexts()).toEqual(['Copiar como rascunho']);
    await pagina.keyboard.press('Escape');
    await expect.poll(() => menu.count(), { timeout: 10000 }).toBe(0);
    expect(await mais.evaluate((botao) => botao === document.activeElement)).toBe(true);
    expect(await pagina.getByRole('button', { name: /Cancelar emissão/ }).count()).toBe(0);
    await fechar(aberta);
  });

  it('resposta atrasada de uma busca anterior não sobrescreve a lista da busca nova (lição 1)', async () => {
    const aberta = await abrir('coordenador');
    const { pagina } = aberta;
    await expect.poll(() => linhas(pagina).count(), { timeout: 10000 }).toBe(25);
    let liberar: (() => void) | null = null;
    await pagina.route(
      (url) => url.pathname === '/api/v1/emissoes' && url.searchParams.get('numero') === 'N° 2P/2026',
      async (rota) => {
        await new Promise<void>((resolve) => {
          liberar = resolve;
        });
        await rota.fallback();
      },
    );
    await pagina.getByLabel('Número', { exact: true }).fill('N° 2P/2026');
    await buscar(pagina).click();
    await expect.poll(() => liberar !== null, { timeout: 10000 }).toBe(true);
    await pagina.getByLabel('Número', { exact: true }).fill('N° 4P/2026');
    await buscar(pagina).click();
    await expect.poll(() => linhas(pagina).count(), { timeout: 10000 }).toBe(1);
    expect(await linhas(pagina).innerText()).toContain('N° 4P/2026');
    const antiga = pagina.waitForResponse(
      (resposta) => new URL(resposta.url()).searchParams.get('numero') === 'N° 2P/2026',
    );
    liberar!();
    await antiga;
    // Dá à tela a chance de aplicar a resposta antiga (o que não pode acontecer).
    await pagina.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0))));
    expect(await linhas(pagina).count()).toBe(1);
    expect(await linhas(pagina).innerText()).toContain('N° 4P/2026');
    expect(await pagina.getByLabel('Número', { exact: true }).inputValue()).toBe('N° 4P/2026');
    await fechar(aberta);
  });

  it('nome, CPF ou matrícula ficam só na memória: nunca no endereço, no título, no armazenamento nem no history.state', async () => {
    const aberta = await abrir('coordenador');
    const { pagina, pedidos } = aberta;
    for (const termo of [cpfPontuado, 'M2', 'Pessoa Emitida']) {
      await pagina.getByLabel('Nome, CPF ou matrícula', { exact: true }).fill(termo);
      await pagina.getByLabel('Número', { exact: true }).fill('');
      await buscar(pagina).click();
      await expect.poll(() => pedidos.at(-1)?.q, { timeout: 10000 }).toBe(termo);
      expect(pedidos.at(-1)?.escopo).toBe('todos');
      await expect.poll(() => linhas(pagina).count(), { timeout: 10000 }).toBe(1);
      const rastro = await pagina.evaluate(() =>
        JSON.stringify({
          href: decodeURIComponent(location.href),
          titulo: document.title,
          local: { ...localStorage },
          sessao: { ...sessionStorage },
          estado: history.state,
        }),
      );
      for (const proibido of [cpf, cpfPontuado, 'M2', 'Pessoa Emitida', cpf.slice(0, 6)])
        expect(rastro, proibido).not.toContain(proibido);
    }
    // Número sem ano também fica só na memória (no endereço, só o número com barra).
    await pagina.getByLabel('Nome, CPF ou matrícula', { exact: true }).fill('');
    await pagina.getByLabel('Número', { exact: true }).fill('12');
    await buscar(pagina).click();
    await expect.poll(() => pedidos.at(-1)?.numero, { timeout: 10000 }).toBe('12');
    expect(new URL(pagina.url()).hash).toBe('#/emitidos');
    // Ida e volta pelo menu: o termo da memória volta com a tela; o F5 o apaga.
    await pagina.getByLabel('Nome, CPF ou matrícula', { exact: true }).fill('M2');
    await pagina.getByLabel('Número', { exact: true }).fill('');
    await buscar(pagina).click();
    await expect.poll(() => linhas(pagina).count(), { timeout: 10000 }).toBe(1);
    await pagina
      .getByRole('navigation', { name: 'Navegação', exact: true })
      .getByRole('button', { name: 'DOFs', exact: true })
      .click();
    await pagina.getByRole('heading', { name: 'DOFs', exact: true }).waitFor();
    await pagina.goBack();
    await pagina.getByRole('heading', { name: 'Documentos emitidos', exact: true }).waitFor();
    await expect
      .poll(() => pagina.getByLabel('Nome, CPF ou matrícula', { exact: true }).inputValue(), { timeout: 10000 })
      .toBe('M2');
    await pagina.reload();
    await pagina.getByRole('heading', { name: 'Documentos emitidos', exact: true }).waitFor();
    expect(await pagina.getByLabel('Nome, CPF ou matrícula', { exact: true }).inputValue()).toBe('');
    await fechar(aberta);
  });

  it('o endereço antigo #/historico continua levando a Documentos emitidos', async () => {
    const aberta = await abrir('analista', '#/historico');
    await expect.poll(() => new URL(aberta.pagina.url()).hash, { timeout: 10000 }).toBe('#/emitidos');
    await expect.poll(() => linhas(aberta.pagina).count(), { timeout: 10000 }).toBe(25);
    await fechar(aberta);
  });
});
