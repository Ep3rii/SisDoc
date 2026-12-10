// Fatia 9 (T141; US6 cenas 1 a 4; FR-025, FR-026; contracts/emitidos-busca.md; contracts/rotas-web.md §4): tela
// "Documentos emitidos" com busca no servidor, paginação, "Baixar PDF" e "Mais ações" pelas flags, diálogos de cancelar
// e excluir, cópia que abre o rascunho e filtros pessoais só em memória. API inteiramente fictícia.
import type { Browser } from 'playwright';
import { beforeAll, describe, expect, it } from 'vitest';
import { abrirEmitidos, fechar, linhas, NOME } from './apoio/emitidos-simulados.js';
import { usarPreviaWeb } from './apoio/previa-web.js';
import { documentoId, uuid } from './visual/fixtures';
import type { PerfilVisual } from './visual/tipos';

describe('Documentos emitidos com busca no servidor (fatia 9)', () => {
  const previa = usarPreviaWeb();
  let navegador: Browser;
  let endereco: string;
  beforeAll(() => ({ navegador, endereco } = previa));
  const abrir = (perfil: PerfilVisual, hash?: string) => abrirEmitidos(navegador, endereco, perfil, hash);

  it('o admin cancela no diálogo com resumo e motivo; a linha mostra "Cancelada" sem perder filtro nem página (US6 cena 4)', async () => {
    const aberta = await abrir('admin', '#/emitidos?grupo=DOF&de=2026-01-01');
    const { pagina, pedidos, escritas } = aberta;
    await expect.poll(() => linhas(pagina).count(), { timeout: 10000 }).toBe(25);
    expect(pedidos[0]).toEqual({ escopo: 'todos', grupo: 'DOF', de: '2026-01-01' });
    await pagina
      .getByRole('navigation', { name: 'Páginas de documentos emitidos', exact: true })
      .getByRole('button', { name: 'Próxima' })
      .click();
    await expect.poll(() => pagina.locator('.faixa-paginacao').innerText(), { timeout: 10000 }).toBe('26–30');
    const lidas = pedidos.length;
    await pagina.getByRole('button', { name: 'Mais ações da emissão N° 52P/2026', exact: true }).click();
    await pagina
      .getByRole('group', { name: 'Ações da emissão N° 52P/2026' })
      .getByRole('button', { name: 'Cancelar emissão…', exact: true })
      .click();
    const dialogo = pagina.getByRole('dialog', { name: 'Cancelar emissão', exact: true });
    await dialogo.waitFor();
    const texto = await dialogo.innerText();
    for (const trecho of ['N° 52P/2026', NOME, 'M52', 'O cancelamento é definitivo']) expect(texto).toContain(trecho);
    const confirmar = dialogo.getByRole('button', { name: 'Cancelar emissão N° 52P/2026', exact: true });
    expect(await confirmar.isDisabled()).toBe(true);
    await dialogo.getByLabel('Motivo do cancelamento').fill('Motivo fictício do cancelamento');
    await confirmar.click();
    await expect.poll(() => escritas.length, { timeout: 10000 }).toBe(1);
    expect(escritas[0]).toEqual({
      rota: `/api/v1/documentos/${uuid(452)}/cancelar`,
      corpo: { motivo: 'Motivo fictício do cancelamento', confirmar: true },
    });
    const linha = linhas(pagina).filter({ hasText: 'N° 52P/2026' });
    await expect.poll(() => linha.innerText(), { timeout: 10000 }).toContain('Cancelada');
    expect(pedidos.length).toBe(lidas);
    expect(await pagina.locator('.faixa-paginacao').innerText()).toBe('26–30');
    expect(new URL(pagina.url()).hash).toBe('#/emitidos?grupo=DOF&de=2026-01-01');
    await pagina.getByText('Emissão N° 52P/2026 cancelada. O número não é reutilizado.').waitFor();
    await pagina.getByRole('button', { name: 'Mais ações da emissão N° 52P/2026', exact: true }).click();
    expect(
      await pagina.getByRole('group', { name: 'Ações da emissão N° 52P/2026' }).getByRole('button').allInnerTexts(),
    ).toEqual(['Excluir…']);
    await fechar(aberta);
  });

  it('excluir exige digitar o número; a linha passa a "Exclusão em andamento"', async () => {
    const aberta = await abrir('admin', '#/emitidos?de=2026-01-01');
    const { pagina, escritas } = aberta;
    await pagina.getByRole('button', { name: 'Mais ações da emissão N° 2P/2026', exact: true }).click();
    await pagina
      .getByRole('group', { name: 'Ações da emissão N° 2P/2026' })
      .getByRole('button', { name: 'Excluir…', exact: true })
      .click();
    const dialogo = pagina.getByRole('dialog', { name: 'Excluir documento', exact: true });
    await dialogo.waitFor();
    const excluir = dialogo.getByRole('button', { name: 'Confirmar exclusão física', exact: true });
    await dialogo.getByLabel('Motivo da exclusão').fill('Motivo fictício da exclusão física');
    const campo = dialogo.getByLabel('Digite o número N° 2P/2026 para confirmar', { exact: true });
    // Ano, sufixo P ou número diferentes, ou sem o ano: o botão continua desligado.
    for (const errado of ['N° 2P/2025', 'N° 2/2026', 'N° 3P/2026', 'N° 2P', '2P']) {
      await campo.fill(errado);
      expect(await excluir.isDisabled(), errado).toBe(true);
    }
    // Como na busca: "Nº" (ordinal, AltGr no ABNT2), sem prefixo e em minúsculas valem.
    for (const certo of ['Nº 2P/2026', '2P/2026', 'n° 2p/2026']) {
      await campo.fill(certo);
      expect(await excluir.isDisabled(), certo).toBe(false);
    }
    await campo.fill('Nº 2P/2026');
    await excluir.click();
    await expect.poll(() => escritas.length, { timeout: 10000 }).toBe(1);
    expect(escritas[0]).toEqual({
      rota: `/api/v1/admin/documentos/${uuid(402)}/excluir`,
      corpo: {
        revisao: 2,
        motivo: 'Motivo fictício da exclusão física',
        confirmacao: `EXCLUIR DOCUMENTO ${uuid(402)}`,
      },
    });
    await expect
      .poll(() => linhas(pagina).filter({ hasText: 'N° 2P/2026' }).innerText(), { timeout: 10000 })
      .toContain('Exclusão em andamento');
    expect(await pagina.getByRole('button', { name: 'Mais ações da emissão N° 2P/2026', exact: true }).count()).toBe(0);
    // "Mais ações" sumiu: o foco vai à mensagem de sucesso, não ao começo da página (WCAG 2.4.3).
    const sucesso = pagina.getByRole('status').filter({ hasText: 'Exclusão de N° 2P/2026 solicitada' });
    await sucesso.waitFor();
    await expect
      .poll(() => sucesso.evaluate((elemento) => elemento === document.activeElement), { timeout: 10000 })
      .toBe(true);
    await fechar(aberta);
  });

  it('falha da exclusão (409) aparece dentro do diálogo, que continua aberto', async () => {
    const aberta = await abrir('admin', '#/emitidos?de=2026-01-01');
    const { pagina } = aberta;
    const tentativas: string[] = [];
    await pagina.route(
      (url) => /^\/api\/v1\/admin\/documentos\/[^/]+\/excluir$/.test(url.pathname),
      async (rota) => {
        tentativas.push(new URL(rota.request().url()).pathname);
        await rota.fulfill({
          status: 409,
          contentType: 'application/problem+json',
          body: JSON.stringify({
            title: 'Conflito',
            status: 409,
            detail: 'O documento mudou desde que foi aberto. Recarregue e tente de novo.',
          }),
        });
      },
    );
    const mais = pagina.getByRole('button', { name: 'Mais ações da emissão N° 2P/2026', exact: true });
    await mais.click();
    await pagina
      .getByRole('group', { name: 'Ações da emissão N° 2P/2026' })
      .getByRole('button', { name: 'Excluir…', exact: true })
      .click();
    const dialogo = pagina.getByRole('dialog', { name: 'Excluir documento', exact: true });
    await dialogo.waitFor();
    await dialogo.getByLabel('Motivo da exclusão').fill('Motivo fictício da exclusão física');
    await dialogo.getByLabel('Digite o número N° 2P/2026 para confirmar', { exact: true }).fill('N° 2P/2026');
    await dialogo.getByRole('button', { name: 'Confirmar exclusão física', exact: true }).click();
    await expect.poll(() => tentativas.length, { timeout: 10000 }).toBe(1);
    const alerta = dialogo.getByRole('alert');
    await alerta.waitFor();
    expect(await alerta.innerText()).toContain('O documento mudou desde que foi aberto.');
    expect(await dialogo.getByRole('button', { name: 'Confirmar exclusão física', exact: true }).isEnabled()).toBe(
      true,
    );
    // Fora do diálogo (atrás do fundo do modal) não sobra aviso de erro.
    expect(await pagina.locator('.conteudo > p[role="alert"]').count()).toBe(0);
    expect(await linhas(pagina).filter({ hasText: 'N° 2P/2026' }).innerText()).not.toContain('Exclusão em andamento');
    await fechar(aberta);
  });

  it('"Copiar como rascunho" abre o rascunho novo com a faixa "Cópia de" e o número oficial (US6 cena 2)', async () => {
    const aberta = await abrir('analista');
    const { pagina, escritas, pedidos } = aberta;
    expect(await pagina.getByLabel('Escopo', { exact: true }).count()).toBe(0);
    await pagina.getByRole('button', { name: 'Mais ações da emissão N° 2P/2026', exact: true }).click();
    await pagina
      .getByRole('group', { name: 'Ações da emissão N° 2P/2026' })
      .getByRole('button', { name: 'Copiar como rascunho', exact: true })
      .click();
    const dialogo = pagina.getByRole('dialog', { name: 'Copiar como rascunho', exact: true });
    expect(await dialogo.innerText()).toContain('A emissão original não é alterada');
    await dialogo.getByRole('button', { name: 'Criar rascunho', exact: true }).click();
    await pagina.getByRole('heading', { name: /^DOF —/ }).waitFor();
    expect(new URL(pagina.url()).hash).toBe(`#/dofs/${documentoId}`);
    expect(escritas.map((escrita) => escrita.rota)).toEqual([`/api/v1/documentos/${uuid(402)}/copia`]);
    await pagina
      .getByText('Cópia de N° 2P/2026: rascunho novo criado a partir da emissão. A emissão original não foi alterada.')
      .waitFor();
    // Voltar leva de novo a Documentos emitidos, sem a busca do analista virar escopo geral.
    await pagina.goBack();
    await pagina.getByRole('heading', { name: 'Documentos emitidos', exact: true }).waitFor();
    expect(pedidos.every((pedido) => pedido.escopo === 'proprio')).toBe(true);
    await fechar(aberta);
  });
});
