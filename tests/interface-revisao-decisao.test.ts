// Fatia 11 (T164, T165; US3 cenas 1 a 5 e 7; FR-015 a FR-019, FR-031; contracts/listas-documentos.md §3): tela de revisão
// (`#/dofs/{id}/revisao`, `#/dtcs/{id}/revisao`) com prévia e painel de decisão pela matriz e pelas flags da API, e fila de
// emissão (`#/dofs/lote`, `#/dtcs/lote`) com uma autorização por documento. API inteiramente fictícia.
import type { Page } from 'playwright';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { usarPreviaWeb } from './apoio/previa-web.js';
import { coordenadorId, docId, documento } from './apoio/revisao-simulada';
import { prepararTelaRevisao } from './apoio/revisao-tela.js';

const previa = usarPreviaWeb();
const { tela, abrir, painel, botao, titulo, motivoDe } = prepararTelaRevisao(previa);
let pagina: Page;
let nativos: string[];
let endereco: string;
beforeAll(() => ({ endereco } = previa));
beforeEach(() => ({ pagina, nativos } = tela));

describe('tela de revisão (T164)', () => {
  it('coordenador: revisão da DOF encaminhada com prévia, autor, data do encaminhamento e alertas; confere em 2 cliques', async () => {
    const s = await abrir(
      'coordenador',
      [documento(1, { situacao: 'encaminhadas', destinatarioId: coordenadorId, conferidoPorNome: null })],
      `#/dofs/${docId(1)}/revisao`,
    );
    const h2 = titulo('DOF — Servidora Fictícia 01');
    await h2.waitFor();
    // Foco no título da revisão (glossário, "Foco"); endereço e título só com identificadores (FR-002).
    await expect.poll(() => h2.evaluate((el) => el === document.activeElement), { timeout: 10000 }).toBe(true);
    expect(await pagina.title()).toBe('Revisão de DOF · SisDoc');
    expect(pagina.url()).toContain(`#/dofs/${docId(1)}/revisao`);
    await pagina
      .frameLocator('iframe[title="Prévia da DOF"]')
      .getByText(/PRÉVIA PROVISÓRIA/)
      .waitFor();
    const decisao = painel();
    const texto = await decisao.innerText();
    for (const trecho of [
      'Analista Fictícia',
      'Encaminhada a Coordenadora Fictícia em 01/12/2026',
      'A regra de cálculo ainda é provisória.',
    ]) {
      expect(texto).toContain(trecho);
    }
    // Ações pela matriz e pelas flags: o destinatário confere, devolve e emite.
    for (const nome of ['Conferir', 'Emitir DOF', 'Devolver ao autor'])
      expect(await decisao.getByRole('button', { name: nome, exact: true }).count(), nome).toBe(1);
    expect(await botao('Conferir').isDisabled()).toBe(true);
    expect(await motivoDe('Conferir')).toBe('Marque "Revisei a prévia" para conferir ou emitir.');
    await pagina.getByRole('checkbox', { name: 'Revisei a prévia', exact: true }).check();
    // Pelo teclado (Enter no botão): o resultado é anunciado pela região de aviso da revisão, sempre montada.
    await botao('Conferir').press('Enter');
    await pagina
      .getByRole('status')
      .filter({ hasText: 'DOF conferida. Ela segue para emissão em Conferidas.' })
      .waitFor();
    expect(s.conferencias).toHaveLength(1);
    expect(s.conferencias[0].corpo).toMatchObject({ revisao: 3, confirmar: true });
    // Conferida, o painel recarrega as ações: "Conferir" sai, "Emitir DOF" fica.
    await expect
      .poll(() => decisao.getByRole('button', { name: 'Conferir', exact: true }).count(), { timeout: 10000 })
      .toBe(0);
    await decisao.getByRole('button', { name: 'Emitir DOF', exact: true }).waitFor();
    // O painel remontado tirou o botão acionado da tela: o foco volta ao título da revisão, nunca fica no body.
    await expect.poll(() => h2.evaluate((el) => el === document.activeElement), { timeout: 10000 }).toBe(true);
    expect(await pagina.evaluate(() => document.activeElement === document.body)).toBe(false);
    expect(nativos).toEqual([]);
  });

  it('coordenador: "Devolver ao autor" da DTC encaminhada pede o motivo num diálogo e volta à lista (US3 cena 2)', async () => {
    const s = await abrir(
      'coordenador',
      [
        documento(2, {
          tipo: 'DTC_IPAM',
          situacao: 'encaminhadas',
          destinatarioId: coordenadorId,
          conferidoPorNome: null,
        }),
      ],
      `#/dtcs/${docId(2)}/revisao`,
    );
    await titulo('DTC IPAM — Servidora Fictícia 02').waitFor();
    expect(await pagina.title()).toBe('Revisão de DTC · SisDoc');
    await pagina.locator('.painel-previa iframe').waitFor();
    await botao('Devolver ao autor').click();
    const dialogo = pagina.getByRole('dialog', { name: 'Devolver ao autor' });
    await dialogo.waitFor();
    expect(await dialogo.innerText()).toContain('Servidora Fictícia 02');
    expect(await dialogo.getByRole('button', { name: 'Devolver ao autor', exact: true }).isDisabled()).toBe(true);
    await dialogo.getByLabel('Motivo da devolução').fill('Conferir o período de 2021.');
    await dialogo.getByRole('button', { name: 'Devolver ao autor', exact: true }).click();
    await pagina.getByText('DTC IPAM devolvida ao autor para ajustes.', { exact: false }).waitFor();
    expect(s.devolucoes).toEqual([
      { id: docId(2), rota: 'devolver-encaminhamento', motivo: 'Conferir o período de 2021.' },
    ]);
    await pagina.locator('#lista-documentos-titulo').waitFor();
    expect(nativos).toEqual([]);
  });

  it('analista: no próprio documento confere e emite; sem Devolver; o de outro autor não abre (FR-015; US3 cena 7)', async () => {
    await abrir(
      'analista',
      [
        documento(3, { situacao: 'rascunhos', conferidoPorNome: null }),
        documento(4, { autorId: coordenadorId }),
        documento(5),
      ],
      `#/dofs/${docId(3)}/revisao`,
    );
    await titulo('DOF — Servidora Fictícia 03').waitFor();
    const decisao = painel();
    await decisao.getByRole('button', { name: 'Conferir', exact: true }).waitFor();
    expect(await decisao.getByRole('button', { name: 'Emitir DOF', exact: true }).count()).toBe(1);
    expect(await decisao.getByRole('button', { name: 'Devolver ao autor', exact: true }).count()).toBe(0);
    // Conferida, a própria: só emitir.
    await pagina.goto(`${endereco}#/dofs/${docId(5)}/revisao`);
    await titulo('DOF — Servidora Fictícia 05').waitFor();
    await decisao.getByRole('button', { name: 'Emitir DOF', exact: true }).waitFor();
    for (const nome of ['Conferir', 'Devolver ao autor'])
      expect(await decisao.getByRole('button', { name: nome, exact: true }).count(), nome).toBe(0);
    // De outro autor: a lista do analista não a traz; nenhuma ação aparece.
    await pagina.goto(`${endereco}#/dofs/${docId(4)}/revisao`);
    await pagina.getByText('O documento pedido não está na primeira página', { exact: false }).waitFor();
    expect(await pagina.getByRole('button', { name: /^(Conferir|Emitir|Devolver)/ }).count()).toBe(0);
  });

  it('admin: abre a revisão só para leitura, sem Conferir, Emitir nem Devolver (US3 cena 7; FR-015a)', async () => {
    const s = await abrir(
      'admin',
      [documento(6), documento(7, { situacao: 'encaminhadas', destinatarioId: coordenadorId, conferidoPorNome: null })],
      `#/dofs/${docId(6)}/revisao`,
    );
    await titulo('DOF — Servidora Fictícia 06').waitFor();
    await pagina.locator('.painel-previa iframe').waitFor();
    await painel()
      .getByText('Consulta somente leitura: seu perfil não confere, não emite nem devolve este documento.')
      .waitFor();
    expect(await pagina.getByRole('button', { name: /^(Conferir|Emitir|Devolver)/, includeHidden: true }).count()).toBe(
      0,
    );
    expect(await pagina.getByRole('checkbox', { name: 'Revisei a prévia' }).count()).toBe(0);
    await pagina.goto(`${endereco}#/dofs/${docId(7)}/revisao`);
    await titulo('DOF — Servidora Fictícia 07').waitFor();
    await painel().getByText('Consulta somente leitura', { exact: false }).waitFor();
    expect(await pagina.getByRole('button', { name: /^(Conferir|Emitir|Devolver)/, includeHidden: true }).count()).toBe(
      0,
    );
    expect(s.emissoes).toEqual([]);
  });

  it('analista: conferir a própria DTC no assistente volta à lista com o aviso; em Conferidas ela abre na revisão com Emitir', async () => {
    const s = await abrir(
      'analista',
      [documento(71, { tipo: 'DTC_IPAM', situacao: 'rascunhos', conferidoPorNome: null })],
      `#/dtcs/${docId(71)}`,
    );
    await pagina.getByRole('heading', { name: 'DTC IPAM — Servidora Fictícia 71', exact: true }).waitFor();
    // Fatia 12: a DTC abre no assistente por etapas; a conferência fica na etapa Revisar.
    await pagina.getByRole('tab', { name: '3. Revisar', exact: true }).click();
    await pagina.getByRole('checkbox', { name: /Conferi a prévia/ }).check();
    await botao('Conferir').click();
    await pagina
      .getByRole('status')
      .filter({ hasText: 'DTC IPAM conferida. Ela segue para emissão em Conferidas.' })
      .waitFor();
    expect(s.conferencias.map((c) => c.id)).toEqual([docId(71)]);
    // Nenhum beco sem saída: o editor saiu da tela (sem "Conferida" sem ações sob o endereço do rascunho).
    await pagina.locator('#lista-documentos-titulo').waitFor();
    expect(new URL(pagina.url()).hash).not.toContain(docId(71));
    await pagina.goto(`${endereco}#/dtcs/conferidas`);
    await pagina.getByRole('button', { name: 'Abrir DTC_IPAM de Servidora Fictícia 71', exact: true }).click();
    await titulo('DTC IPAM — Servidora Fictícia 71').waitFor();
    await expect.poll(() => new URL(pagina.url()).hash, { timeout: 10000 }).toBe(`#/dtcs/${docId(71)}/revisao`);
    await painel().getByRole('button', { name: 'Emitir DTC IPAM', exact: true }).waitFor();
  });

  it('resposta atrasada da prévia de um documento não sobrescreve a revisão de outro aberto depois', async () => {
    const s = await abrir('coordenador', [documento(13), documento(14)], '#/dofs/conferidas', {
      segurarPrevia: new Set([docId(13)]),
    });
    await pagina.getByRole('button', { name: 'Abrir DOF de Servidora Fictícia 13', exact: true }).click();
    await expect.poll(() => s.liberarPrevia.has(docId(13)), { timeout: 10000 }).toBe(true);
    await pagina.evaluate((id) => {
      location.hash = `#/dofs/${id}/revisao`;
    }, docId(14));
    await titulo('DOF — Servidora Fictícia 14').waitFor();
    await pagina
      .frameLocator('iframe[title="Prévia da DOF"]')
      .getByText('Servidora Fictícia 14', { exact: false })
      .first()
      .waitFor();
    // Sinal determinístico: a resposta segurada chegou ao navegador (concluída ou descartada) e a página deu uma volta.
    const processada = new Promise<void>((resolve) => {
      const ver = (requisicao: { url(): string }) => {
        if (requisicao.url().includes(docId(13))) resolve();
      };
      pagina.on('requestfinished', ver);
      pagina.on('requestfailed', ver);
    });
    s.liberarPrevia.get(docId(13))?.();
    await expect.poll(() => s.previasEntregues.has(docId(13)), { timeout: 10000 }).toBe(true);
    await processada;
    await pagina.evaluate(
      () =>
        new Promise((resolve) => {
          setTimeout(() => requestAnimationFrame(() => requestAnimationFrame(() => resolve(null))), 0);
        }),
    );
    expect(await titulo('DOF — Servidora Fictícia 14').count()).toBe(1);
    expect(
      await pagina
        .frameLocator('iframe[title="Prévia da DOF"]')
        .getByText('Servidora Fictícia 13', { exact: false })
        .count(),
    ).toBe(0);
  });
});
