// Interface de rascunhos com API sintética: lista, abertura do documento e endereço (F5, Voltar e Avançar).
import os from 'node:os';
import path from 'node:path';
import type { Page } from 'playwright';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { abrirRascunho, calcularTabela, iniciarCalculo, menu, selecionarAba } from './apoio/rascunhos-navegacao.js';
import { usarPreviaWeb } from './apoio/previa-web.js';
import { documentoId, responder, semearRascunho, type Simulacao, usuarioId } from './apoio/rascunhos-dados.js';
import { prepararRascunhos } from './apoio/rascunhos-simulacao.js';

describe('interface de rascunhos com API sintética', () => {
  const previa = usarPreviaWeb();
  const tela = prepararRascunhos(previa);
  let endereco: string;
  let pagina: Page;
  let estado: Simulacao;
  beforeAll(() => ({ endereco } = previa));
  beforeEach(() => ({ pagina, estado } = tela));

  it('organiza menu, abas, ordenação global, paginação e exclusão no menu de ações', async () => {
    estado.papel = 'admin';
    estado.extras = 52;
    await pagina.goto(endereco);
    const menu = pagina.getByRole('navigation', { name: 'Navegação', exact: true });
    await menu.waitFor();
    // Fatia 6 (FR-003): menu por objetivo; Dados e Administração só ao admin.
    expect(await menu.locator('.titulo-menu').allTextContents()).toEqual([
      'Início',
      'Servidores',
      'DOFs',
      'DTCs',
      'Documentos emitidos',
      'Dados',
      'Administração',
    ]);
    await menu.getByRole('button', { name: 'DOFs', exact: true }).click();
    await pagina.getByRole('button', { name: /Rascunhos 52/ }).waitFor();
    expect(await pagina.locator('thead th').allTextContents()).toEqual([
      'Servidor',
      'Matrícula',
      'Autor',
      'Atualizado ↓',
      'Ações',
    ]);
    expect(await pagina.locator('tbody tr').count()).toBe(50);
    expect(await pagina.locator('tbody tr').first().textContent()).toContain('Pessoa fictícia 52');
    await pagina.getByRole('button', { name: 'Servidor', exact: true }).click();
    await pagina.locator('th[aria-sort="ascending"]').getByRole('button', { name: 'Servidor', exact: true }).waitFor();
    await expect.poll(() => pagina.locator('tbody tr').first().textContent()).toContain('Pessoa fictícia 01');
    await pagina.getByRole('button', { name: 'Próxima', exact: true }).click();
    await expect
      .poll(async () => (await pagina.locator('.paginacao').textContent())?.replace(/\s+/g, ' ').trim())
      .toBe('‹ Anterior · 51–52 de 52 · Próxima ›');
    expect(await pagina.locator('tbody tr').count()).toBe(2);
    expect(await pagina.locator('tbody tr').first().textContent()).toContain('Pessoa fictícia 51');
    expect(await pagina.getByRole('button', { name: /Rascunhos 52/ }).count()).toBe(1);
    expect(await pagina.getByRole('button', { name: 'Excluir', exact: true }).count()).toBe(0);
    await pagina.getByRole('button', { name: 'Ações de Pessoa fictícia 51', exact: true }).click();
    await pagina.getByRole('button', { name: 'Excluir', exact: true }).click();
    const confirmar = pagina.getByRole('button', { name: 'Confirmar exclusão física' });
    expect(await confirmar.isDisabled()).toBe(true);
    const id = 'aaaaaaaa-aaaa-4aaa-8aaa-000000000051';
    await pagina.getByLabel('Motivo da exclusão').fill('Exclusão fictícia para testar confirmação');
    await pagina.getByLabel(/Digite exatamente/).fill(`EXCLUIR DOCUMENTO ${id}`);
    expect(await confirmar.isDisabled()).toBe(false);
    let pedido: unknown;
    await pagina.route(`**/api/v1/admin/documentos/${id}/excluir`, async (rota) => {
      pedido = rota.request().postDataJSON();
      return responder(rota, 200, { solicitacaoId: documentoId, estado: 'pendente', numero: null });
    });
    await confirmar.click();
    await pagina.getByText(/Solicitação registrada e pendente de remoção segura/).waitFor();
    expect(pedido).toMatchObject({ revisao: 1, confirmacao: `EXCLUIR DOCUMENTO ${id}` });
    for (const largura of [1366, 768, 390]) {
      await pagina.setViewportSize({ width: largura, height: 900 });
      expect(await pagina.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(largura);
      await pagina.screenshot({ path: path.join(os.tmpdir(), `sisdoc-listas-${largura}.png`), fullPage: true });
    }
    await pagina.setViewportSize({ width: 1366, height: 768 });
    await menu.getByRole('button', { name: 'DTCs', exact: true }).click();
    await pagina.getByLabel('Tipo de DTC').selectOption('DTC_INSS');
    await pagina.getByRole('button', { name: /Conferidas 0/ }).click();
    expect(new URL(pagina.url()).hash).toBe('#/dtcs/conferidas?tipo=DTC_INSS');
    await pagina.goBack();
    await pagina.getByRole('button', { name: /Rascunhos 0/ }).waitFor();
    expect(new URL(pagina.url()).hash).toBe('#/dtcs/rascunhos?tipo=DTC_INSS');
    for (const [antiga, nova] of [
      ['rascunhos', 'rascunhos'],
      ['dofs-conferidas', 'conferidas'],
      ['todos-os-encaminhados', 'encaminhadas'],
      ['retornos-para-ajustes', 'devolvidas'],
    ]) {
      await pagina.goto(`${endereco}#/${antiga}`);
      await pagina.getByRole('heading', { name: 'DOFs', exact: true }).waitFor();
      expect(new URL(pagina.url()).hash).toBe(`#/dofs/${nova}`);
    }
    await pagina.goto(`${endereco}rascunhos`);
    await pagina.getByRole('heading', { name: 'DOFs', exact: true }).waitFor();
    expect(new URL(pagina.url()).pathname).toBe('/');
    expect(new URL(pagina.url()).hash).toBe('#/dofs/rascunhos');
  });

  it('abre o rascunho pela linha e pelo teclado e protege a saída por URL durante edição', async () => {
    await pagina.goto(endereco);
    await iniciarCalculo(pagina);
    await calcularTabela(pagina);
    await pagina.getByRole('button', { name: 'Salvar rascunho' }).click();
    await pagina.getByText('Rascunho salvo na revisão 1.', { exact: false }).waitFor();
    await menu(pagina, 'DOFs').click();
    await pagina.locator('tbody tr').first().locator('td').nth(1).click();
    await pagina.getByRole('tablist', { name: 'Etapas da DOF', exact: true }).waitFor();
    await menu(pagina, 'DOFs').click();
    const abrir = pagina.getByRole('button', { name: /Abrir DOF de Pessoa Ficticia/ });
    await abrir.focus();
    await abrir.press('Enter');
    await pagina.getByRole('tablist', { name: 'Etapas da DOF', exact: true }).waitFor();
    await pagina.getByLabel('Faltas em 1980').fill('2');
    pagina.once('dialog', (dialogo) => void dialogo.dismiss());
    await pagina.evaluate(() => {
      window.location.hash = '#/dtcs/rascunhos';
    });
    // Fatia 6: o documento tem endereço próprio; recusada a saída, o endereço volta ao do documento.
    await pagina.waitForFunction((id) => window.location.hash === `#/dofs/${id}`, documentoId);
    expect(await pagina.getByLabel('Faltas em 1980').inputValue()).toBe('2');
    expect(
      await pagina
        .getByRole('navigation', { name: 'Navegação', exact: true })
        .locator('.titulo-menu')
        .allTextContents(),
    ).toEqual(['Início', 'Servidores', 'DOFs', 'DTCs', 'Documentos emitidos']);
  });

  // Fatia 6 (T110; US1 cenas 4 e 5; FR-001; contracts/rotas-web.md §1): documento e etapa com endereço próprio.
  // Revisão da fatia 8: depois do F5 no documento, a abertura ainda pendente não pode reabrir o documento por cima da
  // lista quando o operador já foi para DOFs (o endereço mudava e a tela continuava no documento).
  it('não reabre o documento do F5 depois que o operador já voltou à lista', async () => {
    estado.papel = 'analista';
    semearRascunho(estado, usuarioId);
    let liberar: (() => void) | null = null;
    const caminhoDocumento = `**/api/v1/documentos/${documentoId}`;
    await pagina.route(caminhoDocumento, async (rota) => {
      if (rota.request().method() !== 'GET') return rota.fallback();
      await new Promise<void>((resolve) => {
        liberar = resolve;
      });
      return rota.fallback();
    });
    try {
      await pagina.goto(`${endereco}#/dofs/${documentoId}`);
      await expect.poll(() => liberar !== null, { timeout: 10000 }).toBe(true);
      await menu(pagina, 'DOFs').click();
      await pagina.getByRole('button', { name: /Abrir DOF de Pessoa Ficticia/ }).waitFor();
      const resposta = pagina.waitForResponse(
        (r) => r.url().endsWith(`/api/v1/documentos/${documentoId}`) && r.request().method() === 'GET',
      );
      (liberar as (() => void) | null)?.();
      await resposta;
      // A resposta atrasada já chegou: a tela fica na lista (sem esperar por tempo; o React aplica no mesmo ciclo).
      await pagina.evaluate(
        () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
      );
      expect(new URL(pagina.url()).hash).toBe('#/dofs/rascunhos');
      expect(await pagina.getByRole('heading', { name: 'DOF — Pessoa Ficticia' }).count()).toBe(0);
      expect(await pagina.getByRole('button', { name: /Abrir DOF de Pessoa Ficticia/ }).count()).toBe(1);
    } finally {
      await pagina.unroute(caminhoDocumento);
    }
  });

  it('mantém documento e etapa no F5, no Voltar e no Avançar; a etapa troca por replaceState sem remontar nem confirmar', async () => {
    estado.papel = 'analista';
    semearRascunho(estado, usuarioId);
    const dialogos: string[] = [];
    let aceitarSaida = false;
    pagina.on('dialog', (dialogo) => {
      dialogos.push(dialogo.message());
      void (aceitarSaida ? dialogo.accept() : dialogo.dismiss());
    });
    await pagina.goto(endereco);
    await abrirRascunho(pagina);
    expect(new URL(pagina.url()).hash).toBe(`#/dofs/${documentoId}`);
    expect(await pagina.title()).toBe('DOF em rascunho · SisDoc');
    // Aberto pela linha: o foco vai para o título do documento (revisão da fatia 6; glossário da auditoria, §6 "Foco").
    await expect.poll(() => pagina.evaluate(() => document.activeElement?.id ?? '')).toBe('calculo-dof-titulo');
    // Voltar com alteração não salva e saída recusada: o documento continua, e a entrada da lista não é sobrescrita.
    const entradasAntes = await pagina.evaluate(() => history.length);
    await pagina.getByLabel('Faltas em 1980').fill('2');
    // A proteção só vale depois que a tela registra a alteração pendente (aviso no cabeçalho).
    await pagina.getByText('Há alterações não salvas.', { exact: true }).waitFor();
    // A prévia recalculada não cria entrada no histórico (iframe novo por conteúdo); senão o Voltar só voltaria a prévia.
    await new Promise((resolver) => setTimeout(resolver, 1500));
    expect(await pagina.evaluate(() => history.length)).toBe(entradasAntes);
    // Sem esperar o goBack: o app desfaz o movimento recusado (history.go) dentro do diálogo, e o Playwright no Windows
    // fica esperando uma navegação que não conclui (nem "load" nem "commit"). O efeito é conferido logo abaixo.
    void pagina.goBack({ timeout: 10000 }).catch(() => undefined);
    await expect.poll(() => dialogos.length, { timeout: 10000 }).toBe(1);
    await expect.poll(() => new URL(pagina.url()).hash, { timeout: 10000 }).toBe(`#/dofs/${documentoId}`);
    expect(await pagina.getByLabel('Faltas em 1980').inputValue()).toBe('2');
    expect(dialogos).toHaveLength(1);
    // Voltar de novo, agora aceito: chega à lista (não pula para a entrada anterior a ela).
    aceitarSaida = true;
    await pagina.goBack();
    await pagina.getByRole('button', { name: /Abrir DOF de Pessoa Ficticia/ }).waitFor();
    expect(new URL(pagina.url()).hash).toBe('#/dofs/rascunhos');
    aceitarSaida = false;
    dialogos.length = 0;
    // Avançar reabre o documento (a entrada dele também ficou intacta).
    await pagina.goForward();
    await pagina.getByRole('tablist', { name: 'Etapas da DOF', exact: true }).waitFor();
    expect(new URL(pagina.url()).hash).toBe(`#/dofs/${documentoId}`);
    const entradas = await pagina.evaluate(() => history.length);
    await selecionarAba(pagina, 'Texto e processo');
    await expect.poll(() => new URL(pagina.url()).hash).toBe(`#/dofs/${documentoId}?etapa=texto`);
    expect(await pagina.evaluate(() => history.length)).toBe(entradas);
    // F5: o mesmo documento, na mesma etapa.
    await pagina.reload();
    await pagina.getByRole('tab', { name: '2. Texto e processo', exact: true, selected: true }).waitFor();
    expect(new URL(pagina.url()).hash).toBe(`#/dofs/${documentoId}?etapa=texto`);
    // Voltar leva à lista; Avançar reabre o documento na etapa.
    await pagina.goBack();
    try {
      await pagina.getByRole('button', { name: /Abrir DOF de Pessoa Ficticia/ }).waitFor();
    } catch (erro) {
      const diag = await pagina.evaluate(() => ({
        hash: location.hash,
        titulo: document.title,
        estado: JSON.stringify(history.state),
        tamanho: history.length,
        h2: [...document.querySelectorAll('h1,h2,[role=status],[role=alert]')].map((e) => e.textContent?.slice(0, 80)),
      }));
      throw new Error(`DIAG ${JSON.stringify({ ...diag, dialogos })}`, { cause: erro });
    }
    expect(new URL(pagina.url()).hash).toBe('#/dofs/rascunhos');
    expect(await pagina.title()).toBe('DOFs · Rascunhos · SisDoc');
    await pagina.goForward();
    await pagina.getByRole('tab', { name: '2. Texto e processo', exact: true, selected: true }).waitFor();
    // Sem remontar: a alteração não salva continua depois de trocar de etapa e voltar, sem pedir confirmação.
    await selecionarAba(pagina, 'Lançamentos');
    await pagina.getByLabel('Faltas em 1980').fill('3');
    await selecionarAba(pagina, 'Concluir');
    await expect.poll(() => new URL(pagina.url()).hash).toBe(`#/dofs/${documentoId}?etapa=concluir`);
    await selecionarAba(pagina, 'Lançamentos');
    await expect.poll(() => new URL(pagina.url()).hash).toBe(`#/dofs/${documentoId}?etapa=lancamentos`);
    expect(await pagina.getByLabel('Faltas em 1980').inputValue()).toBe('3');
    expect(dialogos).toEqual([]);
    // Trocar de tela com alteração não salva pede confirmação; recusada, nada muda.
    await pagina
      .getByRole('navigation', { name: 'Navegação', exact: true })
      .getByRole('button', { name: 'DTCs', exact: true })
      .click();
    expect(dialogos).toHaveLength(1);
    expect(new URL(pagina.url()).hash).toBe(`#/dofs/${documentoId}?etapa=lancamentos`);
    expect(await pagina.getByLabel('Faltas em 1980').inputValue()).toBe('3');
  });
});
