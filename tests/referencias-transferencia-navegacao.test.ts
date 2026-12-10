import { randomUUID } from 'node:crypto';
import { expect, it } from 'vitest';
import {
  abrirAdministracao,
  prepararNavegadorWebEstatica,
  simular,
  vinculoId,
} from './apoio/navegador-web-estatica.js';

const web = prepararNavegadorWebEstatica();

// Fatia 9: Auditoria e Documentos emitidos passaram a filtrar no servidor (tests/interface-usuarios-auditoria.test.ts e
// tests/interface-emitidos-busca.test.ts); o filtro da lista carregada continua em Usuários.
it('padroniza filtro e atualização em Usuários sem gravar dados', async () => {
  const page = await web.navegador.newPage();
  let leituras = 0;
  let escritas = 0;
  let marcador = '';
  try {
    await simular(page, 'admin');
    await page.route('**/api/v1/admin/usuarios**', async (rota) => {
      if (rota.request().method() !== 'GET') escritas += 1;
      leituras += 1;
      const itens = ['ALVO', 'OUTRO'].map((nome) => {
        const exibido = `${nome} (${leituras})`;
        if (nome === 'ALVO') marcador = exibido;
        return {
          id: randomUUID(),
          matricula: nome,
          nome: exibido,
          papel: 'analista',
          trocaSenhaObrigatoria: false,
          email: null,
          ativo: true,
        };
      });
      await rota.fulfill({ contentType: 'application/json', body: JSON.stringify({ itens, proximoCursor: null }) });
    });
    await page.goto(web.origem);
    await abrirAdministracao(page, 'Usuários');
    await page.locator('tbody tr').first().waitFor();
    expect(await page.locator('tbody tr').count()).toBe(2);
    await page.getByRole('searchbox', { name: 'Filtrar lista carregada' }).fill('alvo');
    expect(await page.locator('tbody tr').count()).toBe(1);
    const anteriores = leituras;
    const respostaAtualizada = page.waitForResponse((resposta) => resposta.url().includes('/api/v1/admin/usuarios'));
    await page.getByRole('button', { name: 'Atualizar lista', exact: true }).click();
    await respostaAtualizada;
    await page.getByRole('cell', { name: marcador, exact: true }).waitFor();
    expect(leituras).toBeGreaterThan(anteriores);
    expect(await page.getByRole('searchbox', { name: 'Filtrar lista carregada' }).inputValue()).toBe('alvo');
    await page.getByRole('button', { name: 'Limpar filtro', exact: true }).click();
    expect(await page.locator('tbody tr').count()).toBe(2);
    expect(escritas).toBe(0);
  } finally {
    await page.close();
  }
});

it('separa sincronização da importação, sem exportação nem Legado', async () => {
  const page = await web.navegador.newPage();
  try {
    await simular(page, 'admin');
    await page.goto(web.origem);
    await page.locator('aside nav button').first().waitFor();
    expect(await page.locator('aside nav .titulo-menu').allTextContents()).toEqual([
      'Início',
      'Servidores',
      'DOFs',
      'DTCs',
      'Documentos emitidos',
      'Dados',
      'Administração',
    ]);
    await page.getByRole('button', { name: 'Administração', exact: true }).click();
    const secoes = page.getByRole('navigation', { name: 'Seções da Administração' }).getByRole('button');
    await secoes.first().waitFor();
    expect(await secoes.allTextContents()).toEqual(['Usuários', 'Auditoria']);
    await page.getByRole('button', { name: 'Dados', exact: true }).click();
    const dados = page.getByRole('navigation', { name: 'Seções de Dados' }).getByRole('button');
    await dados.first().waitFor();
    expect(await dados.allTextContents()).toEqual(['Importar planilhas', 'Atualização automática']);
    await abrirAdministracao(page, 'Importar planilhas');
    await page.getByRole('heading', { name: 'Importar planilhas', exact: true }).waitFor();
    expect(await page.getByRole('tab').allTextContents()).toEqual(['Importar', 'Importações realizadas']);
    expect(await page.getByText(/Legado|Exportação/).count()).toBe(0);
  } finally {
    await page.close();
  }
});

it('permite ao Cadastro consultar os dados completos e alternar as referências', async () => {
  const page = await web.navegador.newPage();
  try {
    await simular(page, 'analista');
    await page.goto(web.origem);
    await page.getByRole('textbox', { name: 'Termo de busca' }).fill('Pessoa');
    await page.locator('.cabecalho').getByRole('button', { name: 'Buscar', exact: true }).click();
    await page.getByRole('button', { name: /^Abrir ficha de / }).click();
    // Fatia 7: um só vínculo já vem escolhido na faixa; o cadastro completo fica no Resumo, recolhido, e só é lido aberto.
    expect(
      await page.locator('.faixa-ficha').getByRole('combobox', { name: 'Vínculo', exact: true }).inputValue(),
    ).toBe(vinculoId);
    expect(await page.getByText('CPF fictício completo', { exact: true }).count()).toBe(0);
    await page.locator('summary').filter({ hasText: 'Cadastro completo' }).click();
    await page.getByText('CPF fictício completo', { exact: true }).waitFor();
    // Os históricos são abas da ficha (antes, um select "Consultar").
    await page.getByRole('tab', { name: 'Histórico financeiro', exact: true }).click();
    await page
      .getByRole('region', { name: 'Salário', exact: true })
      .getByText('Referência fictícia', { exact: true })
      .waitFor();
    expect(await page.getByRole('button', { name: /Editar cadastro|Corrigir cadastro/ }).count()).toBe(0);
    expect(await page.getByRole('button', { name: /^Sincronização/ }).count()).toBe(0);
  } finally {
    await page.close();
  }
});

it('não lista vínculos sem termo e pagina os resultados da busca de 50 em 50 com CPF mascarado', async () => {
  const page = await web.navegador.newPage();
  const consultas: URLSearchParams[] = [];
  const mascara = (indice: number) => `***.${String(indice).padStart(3, '0')}.000-**`;
  // Uma pessoa por linha (fatia 7: os resultados são agrupados por pessoa).
  const itens = Array.from({ length: 52 }, (_, indice) => ({
    pessoaId: randomUUID(),
    vinculoId: randomUUID(),
    nome: `Pessoa fictícia ${indice}`,
    cpfMascarado: mascara(indice),
    matricula: indice === 2 ? '002' : String(indice),
    numeroVinculo: 1,
    situacao: 'ATIVO',
    cargo: 'Cargo fictício',
    orgao: null,
  }));
  try {
    await simular(page, 'analista');
    await page.route('**/api/v1/servidores?**', async (rota) => {
      const query = new URL(rota.request().url()).searchParams;
      consultas.push(query);
      // A API recusa consulta sem termo (FR-005): 400 sem itens.
      if (!query.has('q')) {
        await rota.fulfill({
          status: 400,
          contentType: 'application/json',
          body: JSON.stringify({ detail: 'Informe o termo de busca.' }),
        });
        return;
      }
      expect(query.get('limite')).toBe('50');
      expect(query.get('q')).toBe('Pessoa');
      expect(query.get('tipo')).toBe('nome');
      const segunda = query.has('cursor');
      if (segunda) expect(query.get('cursor')).toBe(itens[49].vinculoId);
      await rota.fulfill({
        contentType: 'application/json',
        body: JSON.stringify({
          itens: segunda ? itens.slice(50) : itens.slice(0, 50),
          proximoCursor: segunda ? null : itens[49].vinculoId,
        }),
      });
    });
    await page.goto(web.origem);
    const central = page.getByRole('textbox', { name: 'Buscar servidor no Início', exact: true });
    await central.waitFor();
    await page.getByText('Busque por nome, CPF ou matrícula', { exact: false }).first().waitFor();
    expect(consultas).toHaveLength(0);
    expect(await page.getByRole('button', { name: /^Abrir ficha de / }).count()).toBe(0);
    await central.fill('Pessoa');
    await central.press('Enter');
    await page
      .getByRole('button', { name: /^Abrir ficha de / })
      .first()
      .waitFor();
    expect(await page.getByRole('button', { name: /^Abrir ficha de / }).count()).toBe(50);
    expect(await page.getByRole('searchbox', { name: 'Filtrar lista carregada' }).count()).toBe(0);
    expect(await page.locator('tbody tr').nth(2).locator('td').nth(2).innerText()).toContain('002 · vínculo 1');
    expect(await page.locator('tbody tr').first().locator('td').nth(1).innerText()).toBe(itens[0].cpfMascarado);
    await page.locator('.paginacao').getByRole('button', { name: 'Próxima', exact: true }).click();
    await page.getByText('Pessoa fictícia 50', { exact: true }).waitFor();
    expect(await page.getByRole('button', { name: /^Abrir ficha de / }).count()).toBe(2);
    expect(await page.locator('.paginacao').getByRole('button', { name: 'Próxima', exact: true }).isDisabled()).toBe(
      true,
    );
    await page.locator('.paginacao').getByRole('button', { name: 'Anterior', exact: true }).click();
    await page.getByText('Pessoa fictícia 0', { exact: true }).waitFor();
    expect(await page.getByRole('button', { name: /^Abrir ficha de / }).count()).toBe(50);
    expect(consultas.every((query) => query.has('q'))).toBe(true);
  } finally {
    await page.close();
  }
});
