// Fatia 12 (T172; US4 cena 2; FR-020): a nova DTC começa pela ficha, com o tipo escolhido em "Nova DTC ▾" e sem
// filtro escondido; a ficha abre em três interações e só lê os documentos quando a aba abre. Toda a massa é fictícia.
import type { Browser } from 'playwright';
import { beforeAll, describe, expect, it } from 'vitest';
import { anosDoPeriodo } from '../apps/web/src/dtc/anos-dtc.js';
import { simularApiFichaDoisVinculos, type OpcoesFicha } from './apoio/api-dtc-ficha-fila';
import { etapa, hash, novoEstado, simularApiDtc } from './apoio/api-dtc-simulada';
import { cpfSintetico } from './apoio/dados-sinteticos.js';
import { conteudoSintetico, nome, pessoaId, vinculoFicha, vinculoId } from './apoio/dtc-sintetica';
import { conferirNovaDtcNaLargura } from './apoio/etapas-dtc-tela';
import { usarPreviaWeb } from './apoio/previa-web';

describe('DTC em tela única por etapas (fatia 12)', () => {
  const previa = usarPreviaWeb();
  let navegador: Browser;
  let endereco: string;
  beforeAll(() => {
    ({ navegador, endereco } = previa);
  });

  it('regenera anos sem zerar lançamentos e conserva anos parciais', () => {
    const anteriores = conteudoSintetico('DTC_IPAM').periodos[0].anos;
    expect(anosDoPeriodo('2020-02-01', '2022-12-31', anteriores)).toEqual([
      { ...anteriores[0], abrangencia: 'intervalo_declarado' },
      anteriores[1],
      {
        ano: 2022,
        abrangencia: 'ano_civil',
        faltas: 0,
        ts: 0,
        pf: 0,
        ip: 0,
        outros: 0,
        pb: 0,
        pv: 0,
        licencaPremio: 0,
      },
    ]);
  });

  it('a nova DTC começa pela ficha: sem "Selecionar servidor", a lista leva à busca e avisa quando o servidor não tem vínculo', async () => {
    const pagina = await navegador.newPage();
    const estado = novoEstado();
    await simularApiDtc(pagina, estado);
    let semVinculo = false;
    await pagina.route(`**/api/v1/servidores/${pessoaId}/ficha`, (rota) =>
      rota.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          pessoa: { id: pessoaId, nome, cpf: cpfSintetico(920000011) },
          matriculas: [{ matricula: '15-1', matricula2: null, vinculos: semVinculo ? [] : [vinculoFicha] }],
          dependentes: [],
          totalVinculos: semVinculo ? 0 : 1,
          totalHistoricoFuncional: 0,
        }),
      }),
    );
    try {
      await pagina.goto(`${endereco}#/dtcs/rascunhos`);
      const situacoes = pagina.getByRole('navigation', { name: 'Situações de DTCs' });
      await situacoes.getByRole('button', { name: /^Rascunhos/ }).waitFor();
      // Fatia 3: a DTC tem encaminhamento ao coordenador, e a aba Encaminhadas existe.
      expect(await situacoes.getByRole('button', { name: /^Encaminhadas/ }).count()).toBe(1);
      // Fatia 12 (T175): o tipo é escolhido na ficha ("Nova DTC ▾"). Na lista, "Nova DTC" leva direto à busca de servidor,
      // como "Nova DOF", sem pedir um tipo que se perderia no caminho até a ficha.
      await pagina.getByLabel('Tipo de DTC').selectOption('DTC_INSS');
      await pagina.getByRole('button', { name: 'Nova DTC', exact: true }).click();
      const central = pagina.getByRole('textbox', { name: 'Buscar servidor no Início', exact: true });
      await central.waitFor();
      expect(await pagina.getByRole('group', { name: 'Tipo da nova DTC' }).count()).toBe(0);
      expect(hash(pagina)).toBe('#/inicio');
      expect(await central.evaluate((campo) => campo === document.activeElement)).toBe(true);
      // Endereço da DTC nova sem vínculo (colado ou antigo): a tela pede a ficha, sem "Selecionar servidor".
      await pagina.goto(`${endereco}#/dtcs/nova?tipo=DTC_COMISSIONADO`);
      await pagina.getByText('Abra a ficha do servidor para preparar a DTC Comissionado.', { exact: false }).waitFor();
      expect(await pagina.getByRole('heading', { name: 'Selecionar servidor', exact: true }).count()).toBe(0);
      expect(await pagina.locator('main').getByRole('textbox').count()).toBe(0);
      await pagina.getByRole('button', { name: 'Buscar servidor', exact: true }).click();
      await central.waitFor();
      expect(await central.evaluate((campo) => campo === document.activeElement)).toBe(true);
      await central.fill('15-1');
      await central.press('Enter');
      await pagina.getByRole('heading', { name: 'Ficha do servidor', exact: true }).waitFor();
      await pagina.locator('.faixa-ficha').getByRole('button', { name: 'Nova DTC', exact: true }).click();
      await pagina.getByRole('button', { name: 'Nova DTC Comissionado', exact: true }).click();
      await pagina.getByRole('heading', { name: `DTC Comissionado — ${nome}`, exact: true }).waitFor();
      // Servidor sem vínculo: mensagem própria na ficha, sem botões de novo documento.
      semVinculo = true;
      await pagina.getByRole('button', { name: 'Início', exact: true }).click();
      await central.fill('15-1');
      await central.press('Enter');
      await pagina.getByRole('heading', { name: 'Ficha do servidor', exact: true }).waitFor();
      await pagina.getByText('Este servidor não tem vínculo cadastrado', { exact: false }).first().waitFor();
      expect(await pagina.getByText('Este servidor não tem vínculo cadastrado', { exact: false }).count()).toBe(1);
      expect(await pagina.getByRole('button', { name: /^(Nova DTC|DTC Comissionado|DTC INSS)/ }).count()).toBe(0);
      expect(estado.gravacoes).toEqual([]);
      expect(estado.erros).toEqual([]);
    } finally {
      await pagina.close({ runBeforeUnload: false });
    }
  });
  // Restaurado da fatia 7 (a reescrita da fatia 12 o tinha tirado): a busca com próxima página não abre a ficha direto,
  // "Trocar servidor" devolve o foco à busca, a ficha não lê históricos nem documentos antes de a aba abrir e a faixa
  // pré-seleciona o vínculo da busca entre dois vínculos.
  it('abre a ficha em três interações, pré-seleciona o vínculo e só lê os documentos quando a aba abre', async () => {
    const pagina = await navegador.newPage();
    const erros: string[] = [];
    const leituras: string[] = [];
    const opcoes: OpcoesFicha = { papel: 'analista', paginaExtra: false };
    pagina.on('pageerror', (erro) => erros.push(erro.message));
    await simularApiFichaDoisVinculos(pagina, { erros, leituras, opcoes });
    try {
      for (const largura of [1366, 768, 390]) {
        await pagina.setViewportSize({ width: largura, height: 900 });
        await pagina.goto(endereco);
        const busca = pagina.getByRole('textbox', { name: 'Buscar servidor no Início', exact: true });
        await busca.waitFor();
        expect(await busca.evaluate((campo) => campo === document.activeElement)).toBe(true);
        // As únicas três interações após o login: digitar, Enter e "Nova DOF" na faixa da ficha (fatia 7).
        await busca.fill('15-1');
        await busca.press('Enter');
        const calcular = pagina.locator('.faixa-ficha').getByRole('button', { name: 'Nova DOF', exact: true });
        await calcular.waitFor();
        // O vínculo da busca vem escolhido na faixa; o outro vínculo da pessoa continua no seletor.
        const seletor = pagina.locator('.faixa-ficha').getByRole('combobox', { name: 'Vínculo', exact: true });
        expect(await seletor.inputValue()).toBe(vinculoId);
        expect(await seletor.locator('option').allInnerTexts()).toEqual([
          'Escolha o vínculo',
          'Matrícula 15 — vínculo 1 — Cargo fictício',
          'Matrícula 15 — vínculo 2 — Cargo fictício',
        ]);
        await pagina.getByText('73 registro(s) funcional(is)', { exact: false }).waitFor();
        expect(await pagina.locator('body').evaluate((el) => el.scrollWidth <= window.innerWidth)).toBe(true);
        await calcular.click();
        await pagina.getByRole('heading', { name: `DOF — ${nome}`, exact: true }).waitFor();
        expect(await pagina.getByLabel('Início do período', { exact: true }).inputValue()).toBe('2020-01-01');
      }
      await pagina.setViewportSize({ width: 1366, height: 900 });
      await pagina.getByRole('button', { name: 'Início', exact: true }).click();
      const busca = pagina.getByRole('textbox', { name: 'Buscar servidor no Início', exact: true });
      await busca.fill('15-1');
      await busca.press('Enter');
      await pagina.getByText('73 registro(s) funcional(is)', { exact: false }).waitFor();
      // Fatia 7: os documentos ficam na aba Documentos, lida só quando aberta.
      expect(leituras.filter((rota) => rota.endsWith('/documentos'))).toHaveLength(0);
      await pagina.getByRole('tab', { name: 'Documentos', exact: true }).click();
      await pagina.getByRole('cell', { name: 'DOF/2026/1', exact: true }).waitFor();
      expect(leituras.filter((rota) => rota.endsWith('/documentos'))).toHaveLength(1);
      opcoes.paginaExtra = true;
      await pagina.getByRole('button', { name: 'Início', exact: true }).click();
      await busca.fill('15-1');
      // Resultado com mais de uma página: mostra a lista em vez de abrir uma ficha direto.
      await busca.press('Enter');
      await pagina.getByRole('heading', { name: 'Resultados', exact: true }).waitFor();
      expect(await pagina.getByRole('heading', { name: 'Ficha do servidor' }).count()).toBe(0);
      opcoes.paginaExtra = false;
      await pagina.getByRole('button', { name: 'Início', exact: true }).click();
      await busca.fill('15-1');
      await busca.press('Enter');
      await pagina.getByRole('heading', { name: 'Ficha do servidor' }).waitFor();
      await pagina.getByRole('button', { name: 'Trocar servidor', exact: true }).click();
      await busca.waitFor();
      expect(await busca.evaluate((campo) => campo === document.activeElement)).toBe(true);
      opcoes.papel = 'admin';
      await pagina.reload();
      await busca.waitFor();
      await busca.fill('15-1');
      await busca.press('Enter');
      await pagina.getByRole('heading', { name: 'Ficha do servidor' }).waitFor();
      expect(await pagina.getByRole('button', { name: /^Nova DTC/ }).count()).toBe(0);
      expect(erros).toEqual([]);
    } finally {
      await pagina.close({ runBeforeUnload: false });
    }
  });

  it('a DTC nova aberta pela ficha não relê a ficha; o F5 em #/dtcs/nova lê a ficha e reabre a etapa Dados', async () => {
    const pagina = await navegador.newPage({ viewport: { width: 1366, height: 768 } });
    const estado = novoEstado();
    await simularApiDtc(pagina, estado);
    try {
      await pagina.goto(`${endereco}#/servidor/${pessoaId}?vinculo=${vinculoId}`);
      await pagina.getByRole('heading', { name: 'Ficha do servidor', exact: true }).waitFor();
      await expect.poll(() => estado.leiturasFicha).toBe(1);
      await pagina.locator('.faixa-ficha').getByRole('button', { name: 'Nova DTC', exact: true }).click();
      await pagina.getByRole('button', { name: 'Nova DTC INSS', exact: true }).click();
      await pagina.getByRole('heading', { name: `DTC INSS — ${nome}`, exact: true }).waitFor();
      await pagina.getByLabel('Nome completo', { exact: true }).waitFor();
      // O servidor vem da memória da ficha: nenhuma leitura a mais.
      expect(estado.leiturasFicha).toBe(1);
      expect(hash(pagina)).toBe(`#/dtcs/nova?vinculo=${vinculoId}&tipo=DTC_INSS`);
      // F5: só o UUID da pessoa fica no history.state; a ficha é lida uma vez para achar o vínculo.
      await pagina.reload();
      await pagina.getByRole('heading', { name: `DTC INSS — ${nome}`, exact: true }).waitFor();
      expect(await etapa(pagina, '1. Dados').getAttribute('aria-selected')).toBe('true');
      expect(await pagina.getByText('Abra a ficha do servidor', { exact: false }).count()).toBe(0);
      expect(await pagina.locator('main').innerText()).toContain('vínculo 1');
      expect(estado.leiturasFicha).toBe(2);
      expect(estado.gravacoes).toEqual([]);
      expect(estado.erros).toEqual([]);
    } finally {
      await pagina.close({ runBeforeUnload: false });
    }
  });

  it('"Nova DTC ▾ › tipo" na ficha abre a etapa Dados com o tipo e o vínculo definidos, sem filtro escondido (US4 cena 2)', async () => {
    const pagina = await navegador.newPage();
    const estado = novoEstado();
    await simularApiDtc(pagina, estado);
    try {
      for (const largura of [1366, 768, 390]) await conferirNovaDtcNaLargura(pagina, endereco, largura);
      // Nada é gravado só por abrir a DTC nova.
      expect(estado.gravacoes).toEqual([]);
      // O admin não cria DTC: a ficha não mostra "Nova DTC".
      estado.papel = 'admin';
      await pagina.goto(`${endereco}#/servidor/${pessoaId}?vinculo=${vinculoId}`);
      await pagina.reload();
      await pagina.getByRole('heading', { name: 'Ficha do servidor', exact: true }).waitFor();
      expect(await pagina.getByRole('button', { name: /^Nova DTC/ }).count()).toBe(0);
      expect(estado.erros).toEqual([]);
    } finally {
      await pagina.close({ runBeforeUnload: false });
    }
  });
});
