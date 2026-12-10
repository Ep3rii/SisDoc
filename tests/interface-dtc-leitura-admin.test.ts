// Fatia 12 (FR-015a, FR-022): o admin abre a DTC só para leitura e o analista percorre as etapas com rota, grade
// agrupada e uma gravação com motivo; a aba Devolvidas mostra quem devolveu e quando. Toda a massa é fictícia.
import { ROTULOS_DTC } from '@sisdoc/contratos';
import type { Browser, Locator, Page } from 'playwright';
import { beforeAll, describe, expect, it } from 'vitest';
import { etapa, gravacoesDe, hash, novoEstado, simularApiDtc } from './apoio/api-dtc-simulada';
import { conteudoSintetico, documentoId, documentoSintetico, nome, TIPOS } from './apoio/dtc-sintetica';
import { conferirAvisosDoTipo, conferirEtapaPropriaSalva } from './apoio/etapas-dtc-tela';
import { usarPreviaWeb } from './apoio/previa-web';

describe('DTC em tela única por etapas (fatia 12)', () => {
  const previa = usarPreviaWeb();
  let navegador: Browser;
  let endereco: string;
  beforeAll(() => {
    ({ navegador, endereco } = previa);
  });

  it.each(TIPOS)(
    'admin abre a %s só para leitura; o analista percorre as etapas com rota, grade agrupada e uma gravação com motivo',
    async (tipo) => {
      const pagina: Page = await navegador.newPage({ viewport: { width: 1366, height: 768 } });
      const estado = novoEstado([documentoSintetico(tipo, conteudoSintetico(tipo))], 'admin');
      await simularApiDtc(pagina, estado);
      try {
        await pagina.goto(endereco);
        await pagina.getByRole('button', { name: 'DTCs', exact: true }).click();
        await pagina.getByLabel('Tipo de DTC').selectOption(tipo);
        await pagina.getByRole('button', { name: `Abrir ${tipo} de ${nome}` }).click();
        const quadro = pagina.frameLocator(`iframe[title="Prévia da ${ROTULOS_DTC[tipo]}"]`);
        await quadro.locator('body').waitFor();
        expect(await quadro.locator('body').evaluate((elemento) => getComputedStyle(elemento).fontFamily)).toBe(
          'Arial, sans-serif',
        );
        expect(
          await quadro.locator('body').evaluate((elemento) => {
            const estilo = document.createElement('style');
            estilo.textContent = 'body{font-family:monospace!important}';
            document.head.append(estilo);
            const script = document.createElement('script');
            script.textContent = 'document.body.dataset.executou = "sim"';
            document.body.append(script);
            return { fonte: getComputedStyle(elemento).fontFamily, executou: elemento.dataset.executou ?? null };
          }),
        ).toEqual({ fonte: 'Arial, sans-serif', executou: null });
        await pagina.getByRole('heading', { name: `${ROTULOS_DTC[tipo]} — ${nome}`, exact: true }).waitFor();
        // Fatia 2 (D1, FR-015a, SC-007): o admin consulta a DTC, sem gravar, conferir, emitir, enviar nem devolver.
        await etapa(pagina, /Revisar$/).click();
        await pagina.getByText('Consulta somente leitura', { exact: false }).waitFor();
        for (const acao of [
          'Salvar alterações',
          'Salvar rascunho',
          'Conferir',
          'Emitir agora',
          'Enviar para conferência',
          'Devolver ao autor',
        ]) {
          expect(await pagina.getByRole('button', { name: acao, exact: true }).count(), acao).toBe(0);
        }
        expect(await pagina.getByRole('checkbox', { name: /Conferi a prévia/ }).count()).toBe(0);
        // Quem só consulta vê os dados da prévia, sem campos e sem ler o cadastro de referência.
        await etapa(pagina, '1. Dados').click();
        expect(await pagina.getByLabel('Nome completo', { exact: true }).count()).toBe(0);
        expect(await pagina.getByLabel('Número do processo').isDisabled()).toBe(true);
        expect(await pagina.locator('main').innerText()).toContain(nome);
        expect(estado.gravacoes).toEqual([]);

        estado.papel = 'analista';
        await pagina.goto(`${endereco}#/dtcs/rascunhos?tipo=${tipo}`);
        await pagina.reload();
        await pagina.getByRole('button', { name: `Abrir ${tipo} de ${nome}` }).click();
        await pagina.getByRole('heading', { name: `${ROTULOS_DTC[tipo]} — ${nome}`, exact: true }).waitFor();
        expect(hash(pagina)).toBe(`#/dtcs/${documentoId}`);
        expect(await etapa(pagina, '1. Dados').getAttribute('aria-selected')).toBe('true');
        // Aviso do tipo uma vez (FR-022).
        const textoTela = await pagina.locator('main').innerText();
        conferirAvisosDoTipo(textoTela, tipo);
        // Rascunho salvo sem alteração: "Tudo salvo", sem motivo; alterar mostra o motivo único no rodapé.
        expect(await pagina.getByLabel('Motivo da alteração').count()).toBe(0);
        await quadro.locator('body').waitFor();
        await pagina.getByLabel('Nome completo', { exact: true }).fill('Nome ajustado na DTC fictícia');
        await quadro.getByText('Nome ajustado na DTC fictícia', { exact: true }).waitFor();
        await pagina.getByLabel('Motivo da alteração').waitFor();
        await pagina.getByText('Alterações não salvas', { exact: true }).waitFor();
        // Etapa no endereço (replaceState): Períodos.
        await pagina.getByRole('button', { name: 'Próximo: Períodos', exact: true }).click();
        await expect.poll(() => hash(pagina)).toBe(`#/dtcs/${documentoId}?etapa=periodos`);
        expect(await etapa(pagina, '2. Períodos').getAttribute('aria-selected')).toBe('true');
        // Grade: cabeçalho agrupado (Deduções, Incorporações), legenda e coluna Ano fixa.
        const grade = pagina.getByRole('region', { name: 'Grade do 1º período', exact: true });
        const linhasCabecalho = grade.locator('thead tr');
        expect(await linhasCabecalho.count()).toBe(2);
        expect(await linhasCabecalho.nth(0).locator('th').allInnerTexts()).toEqual([
          'Ano',
          'Deduções',
          'Incorporações',
        ]);
        expect(await linhasCabecalho.nth(1).locator('th').allInnerTexts()).toEqual([
          'Faltas',
          'T/S',
          'P/F',
          'I/P',
          'Outros',
          'PB',
          'PV',
          'Licença-prêmio',
        ]);
        expect(await linhasCabecalho.nth(0).locator('th[scope="colgroup"]').count()).toBe(2);
        expect(
          await grade
            .locator('tbody th')
            .first()
            .evaluate((celula) => getComputedStyle(celula).position),
        ).toBe('sticky');
        expect(
          await grade
            .locator('thead th')
            .first()
            .evaluate((celula) => getComputedStyle(celula).position),
        ).toBe('sticky');
        // A coluna Ano fixa segue as cores da tabela: o cabeçalho "Ano" como os demais e a célula do ano no zebrado da linha.
        const fundo = (celula: Locator) => celula.evaluate((elemento) => getComputedStyle(elemento).backgroundColor);
        expect(await fundo(grade.locator('thead th.coluna-ano'))).toBe(
          await fundo(grade.locator('thead th[scope="colgroup"]').first()),
        );
        const linhaPar = grade.locator('tbody tr').nth(1);
        expect(await fundo(linhaPar.locator('th.coluna-ano'))).toBe(await fundo(linhaPar));
        await pagina.getByRole('region', { name: 'Legenda das siglas' }).filter({ visible: true }).first().waitFor();
        await pagina.getByLabel('PB em 2020', { exact: true }).fill('40');
        await pagina.getByLabel('PV em 2020', { exact: true }).fill('50');
        await pagina.getByLabel('Licença-prêmio em 2020', { exact: true }).fill('60');
        await pagina.getByLabel('Fim do 1º período', { exact: true }).fill('2022-12-31');
        expect(await pagina.getByLabel('PB em 2020', { exact: true }).inputValue()).toBe('40');
        expect(await pagina.getByLabel('PV em 2020', { exact: true }).inputValue()).toBe('50');
        expect(await pagina.getByLabel('Licença-prêmio em 2020', { exact: true }).inputValue()).toBe('60');
        expect(await pagina.getByLabel('PB em 2021', { exact: true }).inputValue()).toBe('10');
        expect(await pagina.getByLabel('PB em 2022', { exact: true }).inputValue()).toBe('0');
        await conferirEtapaPropriaSalva(pagina, tipo, documentoId);
        await pagina.getByRole('button', { name: 'Próximo: Revisar', exact: true }).click();
        await expect.poll(() => hash(pagina)).toBe(`#/dtcs/${documentoId}?etapa=revisar`);
        // Trocar de etapa não grava nada.
        expect(estado.gravacoes).toEqual([]);
        // Segunda gravação: exige o motivo, uma vez, no rodapé; Ctrl+S grava.
        const salvar = pagina.getByRole('button', { name: 'Salvar alterações', exact: true });
        expect(await salvar.isDisabled()).toBe(true);
        await pagina.getByLabel('Motivo da alteração').fill('Conferência fictícia das incorporações');
        await pagina.keyboard.press('Control+s');
        await pagina.getByText('Tudo salvo', { exact: true }).waitFor();
        expect(gravacoesDe(estado)).toEqual([`PATCH dtc/${documentoId}`]);
        expect(estado.gravacoes[0].corpo).toMatchObject({
          revisao: 1,
          motivo: 'Conferência fictícia das incorporações',
          ajustesCadastro: { nome: 'Nome ajustado na DTC fictícia' },
          periodos: [
            {
              fim: '2022-12-31',
              anos: [
                { ano: 2020, faltas: 1, ts: 2, pf: 3, ip: 4, outros: 5, pb: 40, pv: 50, licencaPremio: 60 },
                { ano: 2021, pb: 10, pv: 20, licencaPremio: 30 },
                { ano: 2022, pb: 0, pv: 0, licencaPremio: 0 },
              ],
            },
          ],
        });
        expect(estado.documentos[0].resultado.totais).toMatchObject({ pb: 50, pv: 70, licencaPremio: 90 });
        expect(await pagina.getByLabel('Motivo da alteração').count()).toBe(0);
        // Alterar e desfazer não pede motivo.
        await etapa(pagina, '1. Dados').click();
        await pagina.getByLabel('Nome completo', { exact: true }).fill('Nome temporário na DTC fictícia');
        await pagina.getByLabel('Motivo da alteração').waitFor();
        await pagina.getByLabel('Nome completo', { exact: true }).fill('Nome ajustado na DTC fictícia');
        await expect.poll(() => pagina.getByLabel('Motivo da alteração').count()).toBe(0);
        // F5 com a etapa no endereço reabre a mesma etapa.
        await pagina.goto(`${endereco}#/dtcs/${documentoId}?etapa=periodos`);
        await pagina.reload();
        await etapa(pagina, '2. Períodos').waitFor();
        await expect.poll(() => etapa(pagina, '2. Períodos').getAttribute('aria-selected')).toBe('true');
        expect(await pagina.getByLabel('PB em 2020', { exact: true }).inputValue()).toBe('40');
        expect(estado.erros).toEqual([]);
      } finally {
        await pagina.close({ runBeforeUnload: false });
      }
    },
  );
  // Fatia 5 (T096; US4 cena 1; FR-021): a aba Devolvidas mostra quem devolveu e quando; a DTC abre com a faixa
  // da devolução e "Ir para a etapa". O motivo só é lido ao abrir o documento, pela rota auditada.
  it('mostra "Devolvida por · em" na aba Devolvidas e abre a DTC com o motivo visível e "Ir para a etapa"', async () => {
    const pagina = await navegador.newPage({ viewport: { width: 1366, height: 768 } });
    const estado = novoEstado([documentoSintetico('DTC_IPAM', conteudoSintetico('DTC_IPAM'), 3)]);
    estado.devolucoes.set(documentoId, {
      devolvidoPorNome: 'Coordenador fictício',
      devolvidoEm: '2026-10-30T15:00:00.000Z',
    });
    await simularApiDtc(pagina, estado);
    const titulo = pagina.getByRole('heading', { name: `${ROTULOS_DTC.DTC_IPAM} — ${nome}`, exact: true });
    try {
      await pagina.goto(`${endereco}#/dtcs/devolvidas`);
      const abrir = pagina.getByRole('button', { name: `Abrir DTC_IPAM de ${nome}` });
      await abrir.waitFor();
      expect(await pagina.locator('thead th').allTextContents()).toContain('Devolvida por · em');
      const linha = pagina.locator('tbody tr').first();
      expect(await linha.innerText()).toContain('Coordenador fictício · 30/10/2026');
      expect(await linha.innerText()).not.toContain('Corrigir o período');
      expect(estado.leiturasMotivo).toEqual([]);
      await abrir.click();
      await titulo.waitFor();
      const faixa = pagina.locator('.faixa-devolucao');
      await faixa.waitFor();
      expect((await faixa.innerText()).replace(/\s+/g, ' ')).toContain(
        `Devolvida por Coordenador fictício em 30/10: ${estado.motivoDevolucao}`,
      );
      expect(await faixa.locator('b').count()).toBe(0);
      expect(estado.leiturasMotivo).toEqual(['analista']);
      await faixa.getByRole('button', { name: 'Ir para a etapa', exact: true }).click();
      await expect.poll(() => etapa(pagina, '2. Períodos').getAttribute('aria-selected')).toBe('true');
      // O motivo continua à vista em todas as etapas, sem nova leitura auditada.
      for (const rotulo of ['3. Revisar', '1. Dados', '2. Períodos']) {
        await etapa(pagina, rotulo).click();
        expect((await faixa.innerText()).replace(/\s+/g, ' ')).toContain(estado.motivoDevolucao);
      }
      expect(estado.leiturasMotivo).toEqual(['analista']);
      await pagina.getByLabel('Faltas em 2021', { exact: true }).fill('7');
      await pagina.getByLabel('Motivo da alteração').fill('Correção fictícia pedida na devolução');
      await pagina.getByRole('button', { name: 'Salvar alterações', exact: true }).click();
      await pagina.getByText('Tudo salvo', { exact: true }).waitFor();
      // Corrigida: a DTC deixa de ser devolvida, a faixa sai e o motivo não é lido de novo.
      await expect.poll(() => pagina.locator('.faixa-devolucao').count()).toBe(0);
      expect(gravacoesDe(estado)).toEqual([`PATCH dtc/${documentoId}`]);
      expect(estado.gravacoes[0].corpo).toMatchObject({ revisao: 3, motivo: 'Correção fictícia pedida na devolução' });
      expect(estado.leiturasMotivo).toEqual(['analista']);

      // Fora da aba Devolvidas (rascunho sem devolução) ou para quem não é o autor, a tela não pede o motivo.
      estado.papel = 'coordenador';
      await pagina.goto(`${endereco}#/dtcs/rascunhos`);
      await pagina.reload();
      await pagina.getByRole('button', { name: `Abrir DTC_IPAM de ${nome}` }).click();
      await titulo.waitFor();
      await pagina.locator('.painel-previa iframe').first().waitFor();
      expect(await pagina.locator('.faixa-devolucao').count()).toBe(0);
      expect(estado.leiturasMotivo).toEqual(['analista']);
      expect(estado.erros).toEqual([]);
    } finally {
      await pagina.close({ runBeforeUnload: false });
    }
  });
});
