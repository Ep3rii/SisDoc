// Fatias 4 e 12 (T079; FR-022, FR-031, FR-033): os rótulos do glossário e a grafia das siglas na DTC, e o mesmo
// limite uma vez na etapa Revisar e na grade. Toda a massa é fictícia.
import { ROTULOS_DTC } from '@sisdoc/contratos';
import type { Browser } from 'playwright';
import { beforeAll, describe, expect, it } from 'vitest';
import { etapa, novoEstado, simularApiDtc } from './apoio/api-dtc-simulada';
import { conteudoSintetico, documentoId, documentoSintetico, TIPOS } from './apoio/dtc-sintetica';
import { usarPreviaWeb } from './apoio/previa-web';
import { simular } from './visual/fixtures';
import type { ConfiguracaoVisual } from './visual/tipos';

describe('DTC em tela única por etapas (fatia 12)', () => {
  const previa = usarPreviaWeb();
  let navegador: Browser;
  let endereco: string;
  beforeAll(() => {
    ({ navegador, endereco } = previa);
  });

  // Fatia 4 (T079; FR-031, FR-033): rótulos de ROTULOS_DTC pelo glossário; emissão no diálogo único.
  it('usa os rótulos do glossário na DTC e a mesma grafia de siglas, com a saída protegida', async () => {
    expect(ROTULOS_DTC).toEqual({ DTC_IPAM: 'DTC IPAM', DTC_COMISSIONADO: 'DTC Comissionado', DTC_INSS: 'DTC INSS' });
    const abrir = async (config: ConfiguracaoVisual, opcoes: Parameters<typeof simular>[2], rota: string) => {
      const pagina = await navegador.newPage({ viewport: config.viewport });
      const nativos: string[] = [];
      const erros: string[] = [];
      pagina.on('dialog', (dialogo) => {
        nativos.push(dialogo.message());
        void dialogo.dismiss();
      });
      pagina.on('pageerror', (erro) => erros.push(erro.message));
      const mock = await simular(pagina, config, opcoes);
      await pagina.goto(`${endereco}${rota}`);
      return { pagina, nativos, erros, mock };
    };
    const base = { estado: 'dados', viewport: { width: 1366, height: 768 }, zoom: 100 } as const;

    // Ficha: "Nova DTC IPAM, Comissionado ou INSS" (glossário, Ações).
    let sessao = await abrir({ ...base, perfil: 'analista' }, {}, '#/inicio');
    try {
      const campo = sessao.pagina.getByRole('textbox', { name: 'Buscar servidor no Início', exact: true });
      await campo.fill('Servidor fictício');
      await campo.press('Enter');
      await sessao.pagina
        .getByRole('button', { name: /^Abrir ficha de / })
        .first()
        .click();
      await sessao.pagina.getByRole('heading', { name: 'Ficha do servidor', exact: true }).waitFor();
      await sessao.pagina.locator('.faixa-ficha').getByRole('button', { name: 'Nova DTC', exact: true }).click();
      await sessao.pagina.getByRole('button', { name: 'Nova DTC IPAM', exact: true }).waitFor();
      for (const tipo of TIPOS) {
        expect(
          await sessao.pagina.getByRole('button', { name: `Nova ${ROTULOS_DTC[tipo]}`, exact: true }).count(),
          tipo,
        ).toBe(1);
      }
      expect(sessao.mock.inesperadas).toEqual([]);
    } finally {
      await sessao.pagina.close({ runBeforeUnload: false });
      sessao.mock.liberar();
    }

    // Emissão da DTC conferida, na tela de revisão (fatia 11): diálogo único com o resumo, Esc fecha sem emitir.
    sessao = await abrir(
      { ...base, perfil: 'coordenador' },
      { tipo: 'DTC_IPAM', conferida: true },
      '#/dtcs/conferidas?tipo=DTC_IPAM',
    );
    try {
      await sessao.pagina.locator('.linha-documento').first().click();
      const emitir = sessao.pagina.getByRole('button', { name: 'Emitir DTC IPAM', exact: true });
      await emitir.waitFor();
      const selo = sessao.pagina.locator('.revisao .identificador-documento');
      expect(await selo.innerText()).toMatch(/Conferida — aguardando emissão/i);
      expect(await sessao.pagina.locator('.revisao').innerText()).not.toMatch(/Comissionado|INSS/);
      await sessao.pagina.locator('.painel-previa iframe').waitFor();
      await sessao.pagina.getByRole('checkbox', { name: 'Revisei a prévia', exact: true }).check();
      await emitir.click();
      const dialogo = sessao.pagina.locator('dialog[data-dialogo="confirmacao"]');
      await dialogo.waitFor();
      expect(await sessao.pagina.getByRole('dialog', { name: 'Emitir DTC IPAM', exact: true }).count()).toBe(1);
      await sessao.pagina.keyboard.press('Escape');
      await expect.poll(() => dialogo.count()).toBe(0);
      expect(sessao.nativos).toEqual([]);
      expect(sessao.mock.inesperadas).toEqual([]);
    } finally {
      await sessao.pagina.close({ runBeforeUnload: false });
      sessao.mock.liberar();
    }

    // Assistente: uma grafia de siglas com legenda (T/S, P/F, I/P) e a saída com alteração não salva protegida.
    sessao = await abrir({ ...base, perfil: 'analista' }, { tipo: 'DTC_IPAM' }, '#/dtcs/rascunhos?tipo=DTC_IPAM');
    try {
      await sessao.pagina.locator('.linha-documento').first().click();
      await etapa(sessao.pagina, '2. Períodos').click();
      const cabecalhos = await sessao.pagina.locator('[role="tabpanel"]:not([hidden]) thead th').allTextContents();
      for (const sigla of ['T/S', 'P/F', 'I/P', 'Deduções', 'Incorporações']) expect(cabecalhos).toContain(sigla);
      expect(
        await sessao.pagina
          .locator('label')
          .filter({ hasText: /FALTAS|OUTROS/ })
          .count(),
      ).toBe(0);
      expect(
        await sessao.pagina
          .locator('label')
          .filter({ hasText: /Faltas em \d{4}/ })
          .count(),
      ).toBeGreaterThan(0);
      await sessao.pagina
        .getByRole('region', { name: 'Legenda das siglas' })
        .filter({ visible: true })
        .first()
        .waitFor();
      await etapa(sessao.pagina, '1. Dados').click();
      await sessao.pagina.getByLabel('Nome completo', { exact: true }).fill('Nome alterado e não salvo');
      // Saída com alteração não salva: a confirmação nativa (R12); recusada, a tela e o valor ficam.
      await sessao.pagina.getByRole('button', { name: 'Voltar à lista', exact: true }).click();
      await expect.poll(() => sessao.nativos.length).toBe(1);
      expect(await sessao.pagina.getByLabel('Nome completo', { exact: true }).inputValue()).toBe(
        'Nome alterado e não salvo',
      );
      expect(sessao.mock.inesperadas).toEqual([]);
      expect(sessao.erros).toEqual([]);
    } finally {
      await sessao.pagina.close({ runBeforeUnload: false });
      sessao.mock.liberar();
    }
  });
  it('na etapa Revisar e na grade, o mesmo limite aparece uma vez (FR-022)', async () => {
    const pagina = await navegador.newPage({ viewport: { width: 1366, height: 768 } });
    const conteudo = conteudoSintetico('DTC_COMISSIONADO');
    const segundo = {
      ...conteudo.periodos[0],
      inicio: '2022-01-01',
      fim: '2023-12-31',
      anos: [2022, 2023].map((ano) => ({ ...conteudo.periodos[0].anos[0], ano })),
    };
    const estado = novoEstado([
      documentoSintetico('DTC_COMISSIONADO', { ...conteudo, periodos: [conteudo.periodos[0], segundo] }),
    ]);
    await simularApiDtc(pagina, estado);
    const contar = async (texto: string) => (await pagina.locator('main').innerText()).split(texto).length - 1;
    try {
      await pagina.goto(`${endereco}#/dtcs/${documentoId}?etapa=revisar`);
      await pagina.getByRole('heading', { name: '4. Revisar', exact: true }).waitFor();
      await pagina.locator('.dados-servidor.totais-dtc').waitFor();
      // O cabeçalho já diz "Totais inferidos": a lista do cálculo não repete o perfil inferido.
      expect(await contar('Totais inferidos')).toBe(1);
      expect(await contar('O perfil de cálculo deste documento é inferido')).toBe(0);
      // Quatro anos com incorporação: o aviso das incorporações provisórias aparece uma vez.
      expect(await contar('Incorporações anuais informadas na DTC são provisórias')).toBe(1);
      await etapa(pagina, '2. Períodos').click();
      await pagina.getByRole('region', { name: 'Grade do 2º período', exact: true }).waitFor();
      expect(await contar('Incorporações (PB, PV e Licença-prêmio) provisórias')).toBe(1);
      expect(estado.erros).toEqual([]);
    } finally {
      await pagina.close({ runBeforeUnload: false });
    }
  });
});
