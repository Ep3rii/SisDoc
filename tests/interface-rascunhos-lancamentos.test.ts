// Interface de rascunhos com API sintética: tabela anual: 45 anos, conflito, admissão, remoção de anos e início ajustado.

import type { Page } from 'playwright';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {} from '@sisdoc/calculo';
import { abrirRascunho, calcularTabela, iniciarCalculo, menu, selecionarAba } from './apoio/rascunhos-navegacao.js';
import { usarPreviaWeb } from './apoio/previa-web.js';
import type { Simulacao } from './apoio/rascunhos-dados.js';
import { prepararRascunhos } from './apoio/rascunhos-simulacao.js';

describe('interface de rascunhos com API sintética', () => {
  const previa = usarPreviaWeb();
  const tela = prepararRascunhos(previa);
  let endereco: string;
  let pagina: Page;
  let estado: Simulacao;
  beforeAll(() => ({ endereco } = previa));
  beforeEach(() => ({ pagina, estado } = tela));

  it('mantém a tabela na largura toda, navega as etapas por teclado com foco no título e protege a edição na busca global', async () => {
    await pagina.goto(endereco);
    await iniciarCalculo(pagina);
    // Fatia 10 (D4): a DOF nova não mostra campo de motivo; a tabela nasce das datas, com a legenda.
    expect(await pagina.getByLabel('Motivo da alteração').count()).toBe(0);
    await pagina.getByLabel('Faltas em 1980').fill('2');
    await pagina.getByLabel('PB em 1980').fill('10');
    await calcularTabela(pagina);
    expect(await pagina.getByRole('button', { name: 'Salvar rascunho' }).isDisabled()).toBe(false);
    expect(await pagina.locator('.barra-totais dd').allTextContents()).toEqual(['16.437', '2', '16.435', '16.445']);
    await pagina.getByRole('button', { name: 'Salvar rascunho' }).click();
    await pagina.getByText('Rascunho salvo na revisão 1.', { exact: false }).waitFor();
    await pagina
      .frameLocator('iframe[title="Prévia provisória da DOF"]')
      .getByText(/PRÉVIA PROVISÓRIA/)
      .waitFor();
    expect(
      await pagina
        .frameLocator('iframe[title="Prévia provisória da DOF"]')
        .locator('body')
        .evaluate((elemento) => getComputedStyle(elemento).color),
    ).toBe('rgb(0, 0, 0)');
    await pagina.locator('summary').filter({ hasText: 'Dados do servidor · Ajustar nesta declaração' }).click();
    expect(await pagina.getByLabel('Nome da mãe', { exact: true }).inputValue()).toBe('Mãe fictícia <img src=x>');
    expect(await pagina.locator('.dados-servidor img').count()).toBe(0);
    expect(await pagina.getByRole('tabpanel').count()).toBe(1);
    // Tabela anual na largura toda do editor a 1366x768 (a prévia fica abaixo, recolhível), sem rolagem da página.
    const editor = await pagina.locator('.editor-dof').boundingBox();
    const tabela = await pagina.getByRole('region', { name: 'Tabela anual da DOF' }).boundingBox();
    if (!editor || !tabela) throw new Error('Editor ou tabela anual não está visível.');
    expect(tabela.width).toBeGreaterThan(editor.width * 0.95);
    expect(await pagina.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    expect(await pagina.getByRole('button', { name: /^Emitir (PDF|DOF|DTC)/ }).count()).toBe(0);
    // Etapas por teclado (padrão de abas, roving tabindex): setas, Home e End trocam a etapa e o foco fica na aba
    // ativada, então a segunda seta seguida continua andando, sem refocar (achado 10 da revisão da fatia 10).
    const lancamentos = pagina.getByRole('tab', { name: '1. Lançamentos', exact: true });
    const abaFocada = () =>
      pagina.evaluate(() =>
        document.activeElement?.getAttribute('role') === 'tab'
          ? (document.activeElement.textContent ?? '')
          : `fora do tablist: ${document.activeElement?.tagName ?? ''}`,
      );
    await lancamentos.focus();
    await pagina.keyboard.press('ArrowRight');
    await expect
      .poll(() => pagina.getByRole('tab', { name: '2. Texto e processo', exact: true }).getAttribute('aria-selected'), {
        timeout: 10000,
      })
      .toBe('true');
    await expect.poll(abaFocada, { timeout: 10000 }).toBe('2. Texto e processo');
    await pagina.keyboard.press('ArrowRight');
    await expect
      .poll(() => pagina.getByRole('tab', { name: '3. Concluir', exact: true }).getAttribute('aria-selected'), {
        timeout: 10000,
      })
      .toBe('true');
    await expect.poll(abaFocada, { timeout: 10000 }).toBe('3. Concluir');
    await pagina.keyboard.press('Home');
    await expect.poll(() => lancamentos.getAttribute('aria-selected'), { timeout: 10000 }).toBe('true');
    await expect.poll(abaFocada, { timeout: 10000 }).toBe('1. Lançamentos');
    await pagina.keyboard.press('End');
    await expect
      .poll(() => pagina.getByRole('tab', { name: '3. Concluir', exact: true }).getAttribute('aria-selected'), {
        timeout: 10000,
      })
      .toBe('true');
    await expect.poll(abaFocada, { timeout: 10000 }).toBe('3. Concluir');
    // O clique (e "Próximo"/"Anterior"/"Corrigir") continua levando o foco ao título da etapa.
    await lancamentos.click();
    await expect
      .poll(() => pagina.evaluate(() => document.activeElement?.tagName ?? ''), { timeout: 10000 })
      .toBe('H3');
    await pagina.getByLabel('Faltas em 1980').fill('1');
    expect(await pagina.getByText('Alterações não salvas', { exact: true }).isVisible()).toBe(true);
    const celula = await pagina.getByLabel('Faltas em 1980').boundingBox();
    if (!celula) throw new Error('Campo anual indisponível.');
    expect(celula.height).toBeLessThanOrEqual(36);
    await pagina.getByLabel('Termo de busca').fill('Outra pessoa');
    pagina.once('dialog', (dialogo) => void dialogo.dismiss());
    await pagina.locator('.cabecalho').getByRole('button', { name: 'Buscar', exact: true }).click();
    expect(await pagina.getByLabel('Faltas em 1980').inputValue()).toBe('1');
    expect(await pagina.getByText('Há alterações não salvas.', { exact: true }).isVisible()).toBe(true);
    await pagina.setViewportSize({ width: 375, height: 812 });
    await pagina.getByRole('button', { name: 'Menu', exact: true }).click();
    expect(await menu(pagina, 'DOFs').isVisible()).toBe(true);
    expect(await pagina.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  });

  it('salva, reabre e revisa 45 anos; preserva edições diante de conflito e falha de comunicação', async () => {
    await pagina.goto(endereco);
    await iniciarCalculo(pagina);
    await pagina.getByLabel('Faltas em 1980').fill('1');
    await pagina.getByLabel('PV em 2024').fill('4');
    await calcularTabela(pagina);
    expect(await pagina.getByRole('region', { name: 'Tabela anual da DOF' }).locator('tbody tr').count()).toBe(45);
    await pagina.getByRole('button', { name: 'Salvar rascunho' }).click();
    await pagina.getByText('Rascunho salvo na revisão 1.', { exact: false }).waitFor();
    expect(await pagina.getByLabel('Motivo da alteração').count()).toBe(0);
    expect(estado.escritas).toBe(1);

    await abrirRascunho(pagina);
    expect(await pagina.getByLabel('Faltas em 1980').inputValue()).toBe('1');
    expect(await pagina.getByLabel('PV em 2024').inputValue()).toBe('4');
    expect(await pagina.getByText('Tudo salvo', { exact: true }).isVisible()).toBe(true);
    await pagina.getByLabel('Faltas em 1980').fill('2');
    await pagina.getByLabel('Motivo da alteração').fill('Correção fictícia');
    await pagina.getByRole('button', { name: 'Salvar alterações' }).click();
    await pagina.getByText('Rascunho salvo na revisão 2.', { exact: false }).waitFor();
    expect(estado.escritas).toBe(2);
    expect(estado.gravacoes.at(-1)).toMatchObject({ revisao: 1, motivo: 'Correção fictícia' });
    expect(await pagina.getByText('Há alterações não salvas.').count()).toBe(0);

    await pagina.getByLabel('Faltas em 1980').fill('3');
    await pagina.getByLabel('Motivo da alteração').fill('Tentativa fictícia');
    estado.conflito = true;
    await pagina.getByRole('button', { name: 'Salvar alterações' }).click();
    await pagina
      .getByRole('alert')
      .getByText(/O rascunho foi alterado/)
      .waitFor();
    expect(await pagina.getByLabel('Faltas em 1980').inputValue()).toBe('3');
    expect(await pagina.getByLabel('Motivo da alteração').inputValue()).toBe('Tentativa fictícia');
    pagina.once('dialog', (dialogo) => void dialogo.dismiss());
    await menu(pagina, 'DOFs').click();
    expect(await pagina.getByLabel('Faltas em 1980').inputValue()).toBe('3');
    pagina.once('dialog', (dialogo) => void dialogo.accept());
    await menu(pagina, 'DOFs').click();
    await pagina.getByRole('button', { name: /Abrir DOF de Pessoa Ficticia/ }).click();
    await pagina.getByRole('tablist', { name: 'Etapas da DOF', exact: true }).waitFor();
    expect(await pagina.getByLabel('Faltas em 1980').inputValue()).toBe('2');

    estado.conflito = false;
    estado.falhaRede = true;
    await pagina.getByLabel('Faltas em 1980').fill('4');
    await pagina.getByLabel('Motivo da alteração').fill('Falha fictícia');
    await pagina.getByRole('button', { name: 'Salvar alterações' }).click();
    await pagina
      .getByRole('alert')
      .getByText(/Não foi possível confirmar a gravação/)
      .waitFor();
    expect(await pagina.getByLabel('Faltas em 1980').inputValue()).toBe('4');
    expect(estado.escritas).toBe(2);
    expect(
      await pagina.evaluate(() => {
        const evento = new Event('beforeunload', { cancelable: true });
        window.dispatchEvent(evento);
        return evento.defaultPrevented;
      }),
    ).toBe(true);

    await pagina.setViewportSize({ width: 375, height: 812 });
    const medidas = await pagina.evaluate(() => ({
      tela: document.documentElement.clientWidth,
      conteudo: document.documentElement.scrollWidth,
      // Fatia 8: só "Continuar de onde parei" fica no localStorage, e só com identificadores.
      local: Object.keys(localStorage).filter((chave) => !chave.startsWith('sisdoc:recentes:')).length,
      sessao: sessionStorage.length,
      recentes: Object.keys(localStorage)
        .filter((chave) => chave.startsWith('sisdoc:recentes:'))
        .map((chave) => localStorage.getItem(chave) ?? ''),
    }));
    expect(medidas.conteudo).toBeLessThanOrEqual(medidas.tela);
    expect(medidas.local).toBe(0);
    for (const valor of medidas.recentes) {
      for (const item of JSON.parse(valor) as Array<Record<string, unknown>>)
        expect(Object.keys(item).every((campo) => ['t', 'id', 'v', 'em'].includes(campo))).toBe(true);
    }
    expect(medidas.sessao).toBe(0);
  });

  it('mostra divergência de admissão e mantém o rascunho legível se a fonte ficar sem data', async () => {
    await pagina.goto(endereco);
    await iniciarCalculo(pagina);
    await calcularTabela(pagina);
    await pagina.getByRole('button', { name: 'Salvar rascunho' }).click();
    await pagina.getByText('Rascunho salvo na revisão 1.', { exact: false }).waitFor();

    estado.admissao = '1981-01-01';
    await abrirRascunho(pagina);
    await pagina
      .getByRole('alert')
      .getByText(/admissão considerada no resultado salvo/)
      .waitFor();
    // A tabela acompanha a admissão nova (sem "Preparar"); salvar exigiria confirmar a remoção de 1980.
    await pagina.getByText('44 ano(s) no intervalo efetivo.', { exact: false }).waitFor();
    estado.admissao = null;
    pagina.once('dialog', (dialogo) => void dialogo.accept());
    await menu(pagina, 'DOFs').click();
    await pagina.getByRole('button', { name: /Abrir DOF de Pessoa Ficticia/ }).click();
    await pagina.getByText('A edição está indisponível até a correção na fonte.', { exact: false }).waitFor();
    expect(await pagina.getByLabel('Início do período').isDisabled()).toBe(true);
    expect(
      await pagina.getByText('Admissão não informada na fonte: corrija o cadastro para calcular.').first().isVisible(),
    ).toBe(true);
  });

  it('exige confirmação específica antes de remover anos de um rascunho', async () => {
    await pagina.goto(endereco);
    await iniciarCalculo(pagina);
    await calcularTabela(pagina);
    await pagina.getByRole('button', { name: 'Salvar rascunho' }).click();
    await pagina.getByText('Rascunho salvo na revisão 1.', { exact: false }).waitFor();
    await abrirRascunho(pagina);
    await pagina.getByLabel('Fim do período').fill('2023-12-31');
    await pagina.getByText('Salvar removerá 1 ano(s) do rascunho anterior:', { exact: false }).waitFor();
    await pagina.getByLabel('Motivo da alteração').fill('Período reduzido');
    await pagina.getByRole('button', { name: 'Salvar alterações' }).click();
    await pagina
      .getByRole('alert')
      .getByText('Confirme a remoção dos anos fora do novo período antes de salvar.')
      .waitFor();
    expect(estado.escritas).toBe(1);
    // O foco vai para a confirmação que falta.
    await expect
      .poll(() => pagina.evaluate(() => (document.activeElement as HTMLInputElement | null)?.type ?? ''))
      .toBe('checkbox');
    await pagina.getByRole('checkbox', { name: 'Confirmo a remoção desses anos do rascunho.' }).check();
    await pagina.getByRole('button', { name: 'Salvar alterações' }).click();
    await pagina.getByText('Rascunho salvo na revisão 2.', { exact: false }).waitFor();
    expect(estado.anosConfirmados).toEqual([2024]);
    expect(estado.rascunho?.entrada.anos).toHaveLength(44);
  });

  it('exige confirmação explícita do início ajustado sem conferir o rascunho', async () => {
    await pagina.goto(endereco);
    await iniciarCalculo(pagina);
    await pagina.getByLabel('Início do período').fill('1979-01-01');
    await pagina.getByText('O início será ajustado à admissão', { exact: false }).waitFor();
    await calcularTabela(pagina);
    await selecionarAba(pagina, 'Texto e processo');
    await pagina.getByLabel('Número do processo').fill('1234/5678');
    await pagina.getByRole('button', { name: 'Salvar rascunho' }).click();
    await pagina.getByText('Rascunho salvo na revisão 1.', { exact: false }).waitFor();
    await selecionarAba(pagina, 'Concluir');
    await pagina.locator('.pendencias-dof').getByText('Concluir: Confirme o ajuste do início.').waitFor();
    const botao = pagina.getByRole('button', { name: 'Confirmar ajuste do início' });
    expect(await botao.isDisabled()).toBe(true);
    await pagina
      .getByRole('checkbox', { name: 'Confirmei que o início efetivo deve ser ajustado à admissão informada.' })
      .check();
    await botao.click();
    await pagina.getByText('O autor confirmou o ajuste para este cálculo.', { exact: false }).waitFor();
    expect(estado.rascunho).toMatchObject({ revisao: 2, inicioAjustadoConfirmado: true, status: 'rascunho' });
    await expect
      .poll(() => pagina.locator('.pendencias-dof').getByText('Confirme o ajuste do início.').count(), {
        timeout: 10000,
      })
      .toBe(0);
    expect(estado.conferido).toBeNull();
  });
});
